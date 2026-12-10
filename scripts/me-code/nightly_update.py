#!/usr/bin/env python3
"""Build a private Me Code overlay on top of an official T3 Nightly source tag."""

import ctypes
import fcntl
import json
import os
import platform
import plistlib
import re
import shutil
import signal
import sqlite3
import subprocess
import sys
import tempfile
import time
from contextlib import closing
from pathlib import Path
from urllib.request import Request, urlopen

# Python must never add bytecode files inside the signed Resources directory.
if Path(__file__).name == "me-code-nightly.py":
    sys.dont_write_bytecode = True

from local_signing import installed_fingerprint, sign_application, verify_update_signer

UPSTREAM = "https://github.com/pingdotgg/t3code.git"
FEED = "https://github.com/pingdotgg/t3code/releases/download/update-feed/nightly.json"
VERSION = re.compile(r"(\d+)\.(\d+)\.(\d+)-nightly\.(\d{8})\.(\d+)")
OID = re.compile(r"[0-9a-f]{40}")
BUNDLE_ID = "dev.upsided.me-code"
BUNDLE = Path("/Applications/Me Code.app")
GIB = 1024**3
CONNECT_PUBLIC_BUILD_KEYS = (
    "T3CODE_RELAY_URL",
    "T3CODE_CLERK_PUBLISHABLE_KEY",
    "T3CODE_CLERK_JWT_TEMPLATE",
    "T3CODE_CLERK_CLI_OAUTH_CLIENT_ID",
)


def version_key(version):
    match = VERSION.fullmatch(version)
    if not match:
        raise ValueError("Expected an official T3 Nightly version.")
    return tuple(map(int, match.groups()))


def read_release(get_feed):
    record = json.loads(get_feed())
    version = record["tag_name"].removeprefix("v")
    version_key(version)
    expected_tag = f"v{version}"
    name = record["name"]
    commit = re.fullmatch(
        rf"T3 Code Nightly {re.escape(version)} \(([0-9a-f]{{7,40}})\)", name
    )
    if record["tag_name"] != expected_tag or not commit:
        raise ValueError("The nightly feed did not identify a source commit.")
    return {
        "version": version,
        "sha": commit[1],
        "releaseName": name,
        "releaseNotes": record.get("body", "")[:30000],
    }


def fetch_feed():
    request = Request(FEED, headers={"User-Agent": "Me Code Nightly"})
    with urlopen(request, timeout=12) as response:
        data = response.read(256 * 1024 + 1)
    if len(data) > 256 * 1024:
        raise ValueError("The nightly feed exceeded its size limit.")
    return data


def execute(args, *, cwd=None, env=None, stdout=None, timeout=60, disk_paths=()):
    # Give each command its own process group so cancellation tears down its children too.
    with subprocess.Popen(
        args, cwd=cwd, env=env, stdout=stdout or subprocess.PIPE,
        stderr=subprocess.STDOUT if stdout else subprocess.PIPE, text=True,
        start_new_session=True,
    ) as process:
        try:
            deadline = time.monotonic() + timeout
            while True:
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    raise RuntimeError(f"{Path(args[0]).name} timed out.")
                if any(shutil.disk_usage(path).free < 2 * GIB for path in disk_paths):
                    raise RuntimeError("Free disk space fell below 2 GB. The build stopped.")
                try:
                    output, error = process.communicate(
                        timeout=min(remaining, 2) if disk_paths else remaining
                    )
                    break
                except subprocess.TimeoutExpired:
                    pass
        except BaseException:
            try:
                os.killpg(process.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            process.wait()
            raise
        return process.returncode, output or "", error or ""


def run(args, **options):
    status, output, error = execute(args, **options)
    if status:
        raise RuntimeError((error.strip() or output.strip())[-1200:] or f"{args[0]} exited {status}.")
    return output.strip()


def git(repository, *args, **options):
    return run(["/usr/bin/git", "-c", "core.hooksPath=/dev/null", "-C", str(repository), *args], **options)


def merge_source(repository, base, overlay, upstream, *, env=None):
    status, output, error = execute([
        "/usr/bin/git", "-C", str(repository), "merge-tree", "--write-tree", "--name-only",
        f"--merge-base={base}", upstream, overlay,
    ], env=env, timeout=180)
    if status == 1:
        paths = output.split("\n\n", 1)[0].splitlines()[1:]
        raise RuntimeError("Nightly conflicts with Me Code in " + ", ".join(paths[:8]) + ".")
    if status or not OID.fullmatch(output.strip()):
        raise RuntimeError(error.strip() or "Could not merge the nightly source.")
    return git(repository, "commit-tree", output.strip(), "-p", upstream, "-p", overlay,
               "-m", "Build Me Code on T3 Nightly", env=env)


def build_environment(config):
    node_dir = Path(config["node"]).parent
    return {
        "HOME": str(Path.home()),
        "USER": os.environ.get("USER", ""),
        "TMPDIR": tempfile.gettempdir(),
        "PATH": os.pathsep.join(map(str, (
            node_dir, Path(config["pnpm"]).parent, Path.home() / ".cargo/bin",
            "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin",
        ))),
        "GIT_TERMINAL_PROMPT": "0",
        "GIT_AUTHOR_NAME": "Me Code",
        "GIT_AUTHOR_EMAIL": "me-code@localhost",
        "GIT_COMMITTER_NAME": "Me Code",
        "GIT_COMMITTER_EMAIL": "me-code@localhost",
        "CSC_IDENTITY_AUTO_DISCOVERY": "false",
        "ME_CODE_LOCAL_BUILD": "true",
        "RAYON_NUM_THREADS": "2",
        "UV_THREADPOOL_SIZE": "2",
        "T3CODE_WEB_SOURCEMAP": "0",
    }


def connect_build_environment(source):
    values = {}
    for line in (source / ".env.example").read_text(encoding="utf-8").splitlines():
        key, separator, value = line.strip().partition("=")
        if separator and key in CONNECT_PUBLIC_BUILD_KEYS:
            values[key] = value.strip().strip("\"'")
    missing = [key for key in CONNECT_PUBLIC_BUILD_KEYS if not values.get(key)]
    if missing:
        raise RuntimeError("Missing public T3 Connect build configuration: " + ", ".join(missing))
    return values


def bundle_info(bundle):
    info = plistlib.loads((bundle / "Contents/Info.plist").read_bytes())
    if info["CFBundleIdentifier"] != BUNDLE_ID or info["CFBundleExecutable"] != "Me Code":
        raise RuntimeError("The candidate has the wrong app identity.")
    return info


def verify_candidate(bundle, version):
    info = bundle_info(bundle)
    if (info["CFBundleShortVersionString"] != version
            or not (bundle / "Contents/Resources/app.asar").is_file()):
        raise RuntimeError("The packaged app does not match the requested nightly.")
    run(["/usr/bin/codesign", "--verify", "--deep", "--strict", str(bundle)])


def stage_candidate(candidate, installed, config, version, source, log, env):
    resources = candidate / "Contents/Resources"
    info = bundle_info(candidate)
    icon = source / "assets/me-code/native-icon"
    icon_info = plistlib.loads((icon / "icon-info.plist").read_bytes())
    for name in ("Assets.car", f"{icon_info['CFBundleIconFile']}.icns"):
        shutil.copyfile(icon / name, resources / name)
    info.update(
        CFBundleIconFile=icon_info["CFBundleIconFile"],
        CFBundleIconName=icon_info["CFBundleIconName"],
    )
    (candidate / "Contents/Info.plist").write_bytes(plistlib.dumps(info))
    shutil.copyfile(source / "scripts/me-code/nightly_update.py", resources / "me-code-nightly.py")
    shutil.copyfile(source / "scripts/me-code/local_signing.py", resources / "local_signing.py")
    (resources / "me-code-nightly.json").write_text(json.dumps({**config, "upstreamVersion": version}))
    twig = resources / "bin/git-twig"
    twig.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(source / ".t3/bin/git-twig", twig)
    sign_application(candidate, installed)
    verify_candidate(candidate, version)
    cli = candidate / "Contents/Resources/app.asar/apps/server/dist/bin.mjs"
    output = run(
        [str(candidate / "Contents/MacOS/Me Code"), str(cli), "--version"],
        env={**env, "ELECTRON_RUN_AS_NODE": "1"}, timeout=30,
    )
    if output != f"t3 v{version}":
        raise RuntimeError("The packaged server reported an unexpected version.")
    with tempfile.TemporaryDirectory(prefix="me-code-connect-check-") as base:
        status = run(
            [str(candidate / "Contents/MacOS/Me Code"), str(cli),
             "status", "--json", "--base-dir", base],
            env={**env, "ELECTRON_RUN_AS_NODE": "1"}, timeout=30,
        )
    if json.loads(status).get("connect") is None:
        raise RuntimeError("The packaged server is missing T3 Connect configuration.")


def build(config, runtime, installed, version, sha):
    if installed_fingerprint(installed) is None:
        raise RuntimeError("Me Code needs its stable local signing identity before updating.")
    repository = Path(config["repository"]).resolve(strict=True)
    if version_key(version) <= version_key(config["upstreamVersion"]):
        raise ValueError("Only newer nightly versions can be built.")
    if not re.fullmatch("[0-9a-f]{7,40}", sha) or not all(
        OID.fullmatch(config[key]) for key in ("baseCommit", "overlayCommit")
    ):
        raise ValueError("Invalid source commit.")
    bundle_info(installed)
    ready = runtime / f"{version}.app"
    if ready.exists():
        verify_candidate(ready, version)
        return {"version": version}
    disk_paths = (repository, runtime, Path(tempfile.gettempdir()))
    if any(shutil.disk_usage(path).free < 2 * GIB for path in disk_paths):
        raise RuntimeError("Free at least 2 GB of disk space before building.")
    env = build_environment(config)
    tag = f"refs/tags/v{version}"
    ref = f"refs/me-code/nightly/{version}"
    git(repository, "fetch", "--no-tags", "--depth=1", "--no-write-fetch-head", UPSTREAM,
        f"+{tag}:{ref}", env=env, timeout=180, disk_paths=disk_paths)
    upstream = git(repository, "rev-parse", f"{ref}^{{commit}}", env=env)
    if not upstream.startswith(sha):
        raise RuntimeError("The nightly tag no longer matches the release feed.")
    merged = merge_source(repository, config["baseCommit"], config["overlayCommit"], upstream, env=env)
    with tempfile.TemporaryDirectory(prefix=".me-code-nightly-", dir=repository.parent) as scratch:
        source = Path(scratch) / "source"
        git(repository, "worktree", "add", "--detach", "--no-checkout", str(source), merged, env=env)
        try:
            git(source, "sparse-checkout", "disable", env=env, timeout=180, disk_paths=disk_paths)
            git(source, "checkout", "--detach", merged, env=env, timeout=180, disk_paths=disk_paths)
            with (runtime / "build.log").open("w", encoding="utf-8") as log:
                run([config["pnpm"], "install", "--frozen-lockfile"], cwd=source, env=env,
                    stdout=log, timeout=900, disk_paths=disk_paths)
                run(["/bin/sh", "scripts/me-code/build-twig.sh"], cwd=source, env=env,
                    stdout=log, timeout=600, disk_paths=disk_paths)
                artifact = source / "nightly-artifact"
                run(
                    [config["node"], "scripts/build-desktop-artifact.ts", "--platform", "mac",
                     "--arch", {"arm64": "arm64", "x86_64": "x64"}[platform.machine()],
                     "--target", "dir", "--build-version", version, "--output-dir", str(artifact),
                     "--verbose"],
                    cwd=source, env={
                        **env,
                        **connect_build_environment(source),
                        "PATH": f"{source}/node_modules/.bin:{env['PATH']}",
                    },
                    stdout=log, timeout=1800, disk_paths=disk_paths,
                )
                candidates = list(artifact.glob("mac*/Me Code.app"))
                if len(candidates) != 1:
                    raise RuntimeError("The build did not produce one Me Code bundle.")
                candidate = candidates[0]
                stage_candidate(candidate, installed, config, version, source, log, env)
            candidate.rename(ready)
        finally:
            git(repository, "worktree", "remove", "--force", str(source), env=env, timeout=60)
    return {"version": version}


def exchange(left, right):
    # Darwin exchanges two names in one transaction, so the install path never disappears.
    rename = ctypes.CDLL(None, use_errno=True).renamex_np
    rename.argtypes = [ctypes.c_char_p, ctypes.c_char_p, ctypes.c_uint]
    rename.restype = ctypes.c_int
    if rename(os.fsencode(left), os.fsencode(right), 2) != 0:
        error = ctypes.get_errno()
        raise OSError(error, os.strerror(error))


def backup_database(base, runtime, version):
    source = base / "userdata/statev2.sqlite"
    if source.is_file():
        fd, name = tempfile.mkstemp(prefix="pre-update-", suffix=".sqlite", dir=runtime)
        os.close(fd)
        temporary = Path(name)
        try:
            with closing(sqlite3.connect(source.as_uri() + "?mode=ro", uri=True)) as reader:
                with closing(sqlite3.connect(temporary)) as writer:
                    reader.backup(writer)
            temporary.replace(runtime / f"pre-{version}.sqlite")
        finally:
            temporary.unlink(missing_ok=True)


def install(runtime, installed, base, version):
    version_key(version)
    bundle_info(installed)
    candidate = runtime / f"{version}.app"
    verify_candidate(candidate, version)
    verify_update_signer(candidate, installed)
    rollback = runtime / f"previous-{version}.app"
    if rollback.exists():
        raise RuntimeError("A rollback for this nightly already exists.")
    backup_database(base, runtime, version)
    blocked = signal.pthread_sigmask(signal.SIG_BLOCK, {signal.SIGTERM, signal.SIGINT})
    try:
        exchange(installed, candidate)
        try:
            candidate.rename(rollback)
        except BaseException:
            exchange(installed, candidate)
            raise
    finally:
        signal.pthread_sigmask(signal.SIG_SETMASK, blocked)
    return {"version": version}


def main():
    config_path, runtime_path, bundle_path, base_path, operation, *args = sys.argv[1:]
    config = json.loads(Path(config_path).read_text())
    installed = Path(bundle_path)
    runtime = Path(runtime_path)
    if operation == "check":
        release = read_release(fetch_feed)
        return release if version_key(release["version"]) > version_key(config["upstreamVersion"]) else None
    if installed != BUNDLE or installed.is_symlink():
        raise RuntimeError("Local nightly updates require /Applications/Me Code.app.")
    runtime.mkdir(parents=True, exist_ok=True, mode=0o700)
    with (runtime / "lock").open("w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        if operation == "build":
            return build(config, runtime, installed, *args)
        if operation == "install":
            return install(runtime, installed, Path(base_path), *args)
    raise ValueError("Unexpected updater operation.")


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, lambda _signal, _frame: sys.exit(143))
    try:
        print(json.dumps(main()))
    except Exception as exc:
        sys.exit(str(exc))
