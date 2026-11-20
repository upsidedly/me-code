#!/usr/bin/env python3
"""Keep the same macOS code-signing identity across local Me Code builds."""

import argparse
import json
import plistlib
import re
import secrets
import shlex
import subprocess
import tempfile
from pathlib import Path

BUNDLE_ID = "dev.upsided.me-code"
IDENTITY_NAME = "Me Code Local Signing"
CODESIGN = "/usr/bin/codesign"
SECURITY = "/usr/bin/security"
OPENSSL = "/usr/bin/openssl"
REQUIREMENT_PATTERN = re.compile(
    rf'^designated => identifier "{re.escape(BUNDLE_ID)}" and certificate leaf = H"([a-fA-F0-9]{{40}})"$',
    re.MULTILINE,
)


def run(args, *, input=None, timeout=30):
    result = subprocess.run(args, input=input, capture_output=True, text=True, timeout=timeout)
    if result.returncode:
        raise RuntimeError(result.stderr.strip() or f"{Path(args[0]).name} failed.")
    return result


def check_bundle(bundle):
    info = plistlib.loads((bundle / "Contents/Info.plist").read_bytes())
    if info["CFBundleIdentifier"] != BUNDLE_ID or info["CFBundleExecutable"] != "Me Code":
        raise RuntimeError("Expected a Me Code app bundle.")


def designated_requirement(fingerprint):
    return f'identifier "{BUNDLE_ID}" and certificate leaf = H"{fingerprint}"'


def installed_fingerprint(installed):
    check_bundle(installed)
    result = run([CODESIGN, "-d", "-r-", str(installed)])
    requirements = result.stdout + result.stderr
    match = REQUIREMENT_PATTERN.search(requirements)
    if match:
        return match[1].upper()
    if re.search(r'^# designated => cdhash H"[a-fA-F0-9]+"$', requirements, re.MULTILINE):
        return None
    raise RuntimeError("Me Code has a different signing identity. Preserve it when updating.")


def verify_update_signer(candidate, installed):
    fingerprint = installed_fingerprint(installed)
    if fingerprint is None or installed_fingerprint(candidate) != fingerprint:
        raise RuntimeError("The update must keep the installed Me Code signing identity.")
    run([CODESIGN, "--verify", "--strict", "-R=" + designated_requirement(fingerprint),
         str(candidate)])


def login_keychain():
    paths = shlex.split(run([SECURITY, "login-keychain"]).stdout)
    if len(paths) != 1:
        raise RuntimeError("The macOS login keychain could not be located.")
    return paths[0]


def local_identities(keychain):
    result = run([SECURITY, "find-identity", "-p", "codesigning", keychain])
    return re.findall(rf'([A-F0-9]{{40}}) "{IDENTITY_NAME}"', result.stdout)


def initialize_identity(keychain):
    existing = local_identities(keychain)
    if len(existing) == 1:
        return existing[0]
    if existing:
        raise RuntimeError("More than one Me Code local signing identity exists.")

    with tempfile.TemporaryDirectory(prefix="me-code-signing-") as directory:
        private_key = str(Path(directory) / "key.pem")
        certificate = str(Path(directory) / "certificate.pem")
        identity = str(Path(directory) / "identity.p12")
        passphrase = secrets.token_hex(24)
        run(
            [OPENSSL, "req", "-x509", "-newkey", "rsa:2048", "-sha256", "-nodes",
             "-days", "3650", "-keyout", private_key, "-out", certificate,
             "-subj", f"/CN={IDENTITY_NAME}", "-config", "/dev/stdin", "-extensions", "signing"],
            input="[req]\ndistinguished_name=dn\n[dn]\n[signing]\n"
                  "keyUsage=critical,digitalSignature\n"
                  "extendedKeyUsage=critical,codeSigning\n"
                  "basicConstraints=critical,CA:FALSE\n",
        )
        run(
            [OPENSSL, "pkcs12", "-export", "-inkey", private_key, "-in", certificate,
             "-out", identity, "-passout", "stdin"],
            input=passphrase + "\n",
        )
        # Keep the wrapping passphrase off the process argument list and out of build logs.
        subprocess.run(
            [SECURITY, "-i"], input=(
                f"import {json.dumps(identity)} -k {json.dumps(keychain)}"
                f" -f pkcs12 -P {passphrase} -x -T {CODESIGN}\n"
            ), text=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=30,
        )
    installed = local_identities(keychain)
    if len(installed) != 1:
        raise RuntimeError("Could not install the local signing identity in the macOS login keychain.")
    return installed[0]


def sign_application(candidate, installed, *, initialize=False):
    check_bundle(candidate)
    fingerprint = installed_fingerprint(installed)
    keychain = login_keychain()
    if fingerprint is None:
        if not initialize:
            raise RuntimeError("The installed Me Code must have a stable local signing identity.")
        fingerprint = initialize_identity(keychain)
    if fingerprint not in local_identities(keychain):
        raise RuntimeError("The installed Me Code signing identity is missing from the login keychain.")

    entitlements = run([CODESIGN, "-d", "--xml", "--entitlements", "-", str(installed)]).stdout
    requirement = designated_requirement(fingerprint)
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8") as signing:
        signing.write(entitlements)
        signing.flush()
        run([CODESIGN, "--force", "--timestamp=none", "--keychain", keychain, "--sign",
             fingerprint, "--entitlements", signing.name, "--requirements",
             "=designated => " + requirement, str(candidate)], timeout=120 if initialize else 30)
    run([CODESIGN, "--verify", "--deep", "--strict", "-R=" + requirement, str(candidate)])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("candidate", type=Path)
    parser.add_argument("installed", type=Path)
    parser.add_argument("--initialize", action="store_true")
    args = parser.parse_args()
    sign_application(args.candidate, args.installed, initialize=args.initialize)
