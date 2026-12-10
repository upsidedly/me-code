import json
import os
import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

from nightly_update import (
    CONNECT_PUBLIC_BUILD_KEYS, backup_database, connect_build_environment, git, install,
    merge_source, read_release, version_key,
)

VERSION = "0.1.11-nightly.20261117.4851"


class NightlyUpdateTest(unittest.TestCase):
    def test_connect_build_environment_reads_only_the_public_build_keys(self):
        with tempfile.TemporaryDirectory() as scratch:
            source = Path(scratch)
            example = source / ".env.example"
            example.write_text("T3CODE_RELAY_URL=https://relay.example.test\n")
            with self.assertRaisesRegex(RuntimeError, "T3CODE_CLERK_PUBLISHABLE_KEY"):
                connect_build_environment(source)

            expected = {key: f"public-{index}" for index, key in enumerate(CONNECT_PUBLIC_BUILD_KEYS)}
            example.write_text(
                "".join(f"{key}={value}\n" for key, value in expected.items())
                + "CLERK_SECRET_KEY=fixture\n",
            )
            self.assertEqual(connect_build_environment(source), expected)

    def test_read_release(self):
        release = {
            "tag_name": f"v{VERSION}",
            "name": f"T3 Code Nightly {VERSION} (b387e3a179d7)",
            "body": "Notes",
        }
        self.assertEqual(read_release(lambda: json.dumps(release))["sha"], "b387e3a179d7")
        release["tag_name"] = "v0.1.11"
        with self.assertRaises(ValueError):
            read_release(lambda: json.dumps(release))
        self.assertGreater(version_key("0.1.11-nightly.20261117.10"), version_key("0.1.11-nightly.20261117.9"))

    def test_three_way_merge_keeps_fork_and_upstream_and_rejects_overlap(self):
        with tempfile.TemporaryDirectory() as scratch:
            repo = Path(scratch)
            env = {
                **os.environ,
                "GIT_AUTHOR_NAME": "Test",
                "GIT_COMMITTER_NAME": "Test",
                "GIT_AUTHOR_EMAIL": "test@localhost",
                "GIT_COMMITTER_EMAIL": "test@localhost",
            }
            def commit(name, text):
                (repo / name).write_text(text)
                git(repo, "add", name, env=env)
                git(repo, "-c", "commit.gpgsign=false", "commit", "-m", text, env=env)
                return git(repo, "rev-parse", "HEAD", env=env)

            git(repo, "init", env=env)
            base = commit("shared.txt", "base")
            overlay = commit("shared.txt", "me code")
            git(repo, "checkout", "--detach", base, env=env)
            upstream = commit("upstream.txt", "nightly change")
            merged = merge_source(repo, base, overlay, upstream, env=env)
            self.assertEqual(git(repo, "show", f"{merged}:shared.txt"), "me code")
            self.assertEqual(git(repo, "show", f"{merged}:upstream.txt"), "nightly change")
            conflict = commit("shared.txt", "nightly edit")
            with self.assertRaisesRegex(RuntimeError, "shared.txt"):
                merge_source(repo, base, overlay, conflict, env=env)
            self.assertEqual(git(repo, "rev-parse", "HEAD"), conflict)

    def test_database_backup_handles_wal_without_changing_source(self):
        with tempfile.TemporaryDirectory() as scratch:
            root = Path(scratch)
            state = root / "userdata"
            state.mkdir()
            with closing(sqlite3.connect(state / "statev2.sqlite")) as connection:
                connection.execute("PRAGMA journal_mode=WAL")
                connection.execute("CREATE TABLE sample(value TEXT)")
                connection.execute("INSERT INTO sample VALUES ('fixture')")
                connection.commit()
                backup_database(root, root, VERSION)
                with closing(sqlite3.connect(root / f"pre-{VERSION}.sqlite")) as backed_up:
                    self.assertEqual(backed_up.execute("SELECT value FROM sample").fetchone(), ("fixture",))

    def test_failed_validation_never_swaps_bundles(self):
        with patch("nightly_update.bundle_info"), patch(
            "nightly_update.verify_candidate", side_effect=RuntimeError("bad signature")
        ), patch("nightly_update.exchange") as exchange:
            with self.assertRaisesRegex(RuntimeError, "bad signature"):
                install(Path("/fixture"), Path("/fixture/installed.app"), Path("/fixture"), VERSION)
            exchange.assert_not_called()

    def test_mismatched_signer_never_swaps_bundles(self):
        with patch("nightly_update.bundle_info"), patch("nightly_update.verify_candidate"), patch(
            "nightly_update.verify_update_signer", side_effect=RuntimeError("different signer")
        ), patch("nightly_update.exchange") as exchange:
            with self.assertRaisesRegex(RuntimeError, "different signer"):
                install(Path("/fixture"), Path("/fixture/installed.app"), Path("/fixture"), VERSION)
            exchange.assert_not_called()

    @unittest.skipUnless(os.uname().sysname == "Darwin", "macOS bundle exchange")
    def test_install_leaves_the_previous_bundle_in_rollback(self):
        with tempfile.TemporaryDirectory() as scratch:
            root = Path(scratch)
            installed = root / "Me Code.app"
            candidate = root / f"{VERSION}.app"
            installed.mkdir()
            candidate.mkdir()
            (installed / "previous").touch()
            (candidate / "updated").touch()
            with patch("nightly_update.bundle_info"), patch("nightly_update.verify_candidate"), patch(
                "nightly_update.verify_update_signer"
            ):
                self.assertEqual(install(root, installed, root, VERSION)["version"], VERSION)
            self.assertTrue((installed / "updated").exists())
            self.assertTrue((root / f"previous-{VERSION}.app" / "previous").exists())
            self.assertFalse(candidate.exists())


if __name__ == "__main__":
    unittest.main()
