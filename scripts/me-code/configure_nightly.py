#!/usr/bin/env python3
"""Pin the current Me Code source overlay and write the updater to a staged app."""

import argparse
import json
import os
import shutil
import sys
import tempfile
from pathlib import Path

from nightly_update import OID, git, version_key

# Untracked files only enter the overlay from the fork's source and asset paths.
FORK_PATHS = (
    "apps/desktop/src/updates/MeCodeNightlyUpdater.ts",
    "apps/server/src/bots/",
    "apps/server/src/mcp/toolkits/bots/",
    "apps/web/public/me-code/",
    "apps/web/src/components/AvatarImage.tsx",
    "apps/web/src/components/BotAvatar.tsx",
    "apps/web/src/components/IconPickerFields.tsx",
    "apps/web/src/components/NewBotAgentDialog.tsx",
    "apps/web/src/components/ProjectBotsDialog.tsx",
    "apps/web/src/components/RobotAvatar.css",
    "apps/web/src/components/RobotAvatar.tsx",
    "apps/web/src/components/chat/DraftNavigationGuard.tsx",
    "apps/web/src/components/sidebar/SidebarBotHeader.tsx",
    "apps/web/src/components/sidebar/SidebarPriority.tsx",
    "apps/web/src/components/sidebar/SidebarStatusIcon.tsx",
    "apps/web/src/components/sidebar/SidebarThreadIcon.tsx",
    "apps/web/src/components/sidebar/ThreadIconPickerDialog.tsx",
    "apps/web/src/state/bots.ts",
    "assets/me-code/",
    "evals/mcp-tool-use/cases/project-bots.ndjson",
    "infra/task-cache/src/writeAuthorization.test.ts",
    "infra/task-cache/src/writeAuthorization.ts",
    "native/git-twig/",
    "packages/client-runtime/src/state/bots.ts",
    "packages/contracts/src/meCodeCopy.ts",
    "packages/contracts/src/meCodeWorktreeCopy.ts",
    "packages/contracts/src/projectBot.ts",
    "packages/shared/src/pikminions.ts",
    "scripts/me-code/",
)


def configure(repository, base, version, node, pnpm, resources):
    version_key(version)
    if not OID.fullmatch(base):
        raise ValueError("Provide the full upstream base commit.")
    if repository == resources or not (resources / "app.asar").is_file():
        raise ValueError("Provide the Resources directory of a staged Me Code bundle.")
    if Path("/Applications") in resources.parents:
        raise ValueError("Configure and sign a staged bundle before replacing the installed app.")
    with tempfile.TemporaryDirectory(prefix="me-code-overlay-") as scratch:
        env = {
            **os.environ,
            "GIT_INDEX_FILE": str(Path(scratch) / "index"),
            "GIT_AUTHOR_NAME": "Me Code",
            "GIT_AUTHOR_EMAIL": "me-code@localhost",
            "GIT_COMMITTER_NAME": "Me Code",
            "GIT_COMMITTER_EMAIL": "me-code@localhost",
        }
        tracked = git(repository, "diff", "--name-only", "-z", "HEAD", "--").split("\0")
        git(repository, "read-tree", "HEAD", env=env)
        untracked = git(repository, "ls-files", "--others", "--exclude-standard", "-z", env=env)
        paths = [
            name for name in untracked.split("\0")
            if any(name.startswith(path) if path.endswith("/") else name == path for path in FORK_PATHS)
            and "__pycache__" not in name.split("/")
        ]
        changed = [name for name in [*tracked, *paths] if name]
        if changed:
            git(repository, "add", "--sparse", "-A", "--", *changed, env=env)
        tree = git(repository, "write-tree", "--missing-ok", env=env)
        overlay = git(repository, "commit-tree", tree, "-p", base, "-m", "Pin Me Code fork for nightly builds", env=env)
        git(repository, "update-ref", f"refs/me-code/overlays/{overlay}", overlay, env=env)

    config = {
        "repository": str(repository),
        "baseCommit": base,
        "overlayCommit": overlay,
        "upstreamVersion": version,
        "node": str(node),
        # Volta's pnpm shim relies on its invocation name.
        "pnpm": str(pnpm),
    }
    shutil.copyfile(Path(__file__).with_name("nightly_update.py"), resources / "me-code-nightly.py")
    shutil.copyfile(Path(__file__).with_name("local_signing.py"), resources / "local_signing.py")
    (resources / "me-code-nightly.json").write_text(json.dumps(config, indent=2) + "\n")
    return overlay


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", required=True, type=Path)
    parser.add_argument("--base", required=True)
    parser.add_argument("--current", required=True)
    parser.add_argument("--node", required=True, type=Path)
    parser.add_argument("--pnpm", required=True, type=Path)
    parser.add_argument("--resources", required=True, type=Path)
    args = parser.parse_args()
    try:
        print(configure(args.repo.resolve(strict=True), args.base, args.current,
                        args.node.absolute(), args.pnpm.absolute(), args.resources.resolve(strict=True)))
    except (ValueError, RuntimeError, OSError) as exc:
        sys.exit(str(exc))
