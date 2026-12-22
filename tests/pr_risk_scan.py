"""Exercise the PR risk scan against throwaway repositories."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

SCAN = Path(sys.argv.pop(1)).resolve()
TOKEN = "ghp_" + "a1B2" * 9


class RiskScan(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.repo = Path(directory.name)
        self.git("init", "-q", "-b", "main")
        self.commit({"src/app.py": "def keep():\n    pass\n\ndef gone(a):\n    pass\n\ndef moved():\n    pass\n",
                     "old.txt": "retired\n"})
        self.git("switch", "-qc", "feature")

    def git(self, *args):
        return subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@example.invalid",
                               "-c", "core.autocrlf=false", *args],
                              cwd=self.repo, check=True, capture_output=True, text=True).stdout

    def commit(self, files):
        for name, text in files.items():
            path = self.repo / name
            if text is None:
                path.unlink()
            else:
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(text.encode())
        self.git("add", "-A")
        self.git("commit", "-qm", "change")

    def run_scan(self, *args):
        return subprocess.run([sys.executable, SCAN, *args, "--repo", self.repo], capture_output=True, text=True,
                              encoding="utf-8")

    def findings(self):
        result = self.run_scan("main", "feature", "--json")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertNotIn(TOKEN, result.stdout)
        return {(item["category"], item["path"], item["line"]) for item in json.loads(result.stdout)["findings"]}

    def test_ordinary_change_is_quiet(self):
        self.commit({"src/app.py": "def keep():\n    return 1\n\ndef gone(a):\n    pass\n\ndef moved():\n    pass\n",
                     "src/author.py": "password = os.environ['PASSWORD']\n",
                     "src/Row.vue": '<p class="truncate text-sm">a</p>\n',
                     "db/a.sql.txt": "x\n", "docs/notes.md": "Never run DROP TABLE users.\n", ".env.example": "API_KEY=\n"})
        self.assertEqual(self.findings(), set())

    def test_sensitive_paths_and_deletions(self):
        self.commit({".github/workflows/ci.yml": "on: push\n", "api/package.json": "{}\n", "Dockerfile": "FROM x\n",
                     "src/stripeWebhook.ts": "x\n", ".env.production": "A=1\n", "AGENTS.md": "x\n", "old.txt": None})
        self.assertEqual(self.findings(), {
            ("CI and automation", ".github/workflows/ci.yml", None), ("Dependencies", "api/package.json", None),
            ("Containers and deployment", "Dockerfile", None), ("Sign-in or payments code", "src/stripeWebhook.ts", None),
            ("Environment file", ".env.production", None), ("Agent instructions", "AGENTS.md", None),
            ("Deleted file", "old.txt", None)})

    def test_destructive_sql_and_removed_function(self):
        self.commit({"src/app.py": "def keep():\n    pass\n", "src/other.py": "def moved():\n    pass\n",
                     "db/migrations/2.sql": "SELECT 1;\nALTER TABLE a DROP COLUMN b;\nDELETE FROM jobs;\n"
                                            "DELETE FROM jobs WHERE id = 1;\n"})
        self.assertEqual(self.findings(), {
            ("Removed or renamed function", "src/app.py", 4), ("Database migrations", "db/migrations/2.sql", None),
            ("Destructive database change", "db/migrations/2.sql", 2),
            ("Destructive database change", "db/migrations/2.sql", 3)})

    def test_secret_deleted_later_in_the_pr_is_reported_without_its_value(self):
        self.commit({"src/config.py": f"x = 1\nkey = '{TOKEN}'\n"})
        self.commit({"src/config.py": "x = 1\n"})
        self.assertEqual(self.findings(), {("Possible secret", "src/config.py", 2)})
        report = self.run_scan("main", "feature").stdout
        self.assertIn("only in commit", report)
        self.assertNotIn(TOKEN, report)

    def test_present_secret_is_reported_once(self):
        self.commit({"src/config.py": f"key = '{TOKEN}'\n"})
        self.assertEqual(self.run_scan("main", "feature", "--json").stdout.count("Possible secret"), 1)

    def test_real_files_are_listed_before_tests(self):
        self.commit({"a/tests/login.py": "password = 'hunter2hunter2'\n", "z/app.py": "password = 'hunter2hunter2'\n"})
        report = self.run_scan("main", "feature").stdout
        self.assertLess(report.index("z/app.py:1"), report.index("a/tests/login.py:1"))
        self.assertIn("hardcoded credential, test file", report)
        self.assertNotIn("hunter2", report)

    def test_content_that_looks_like_a_header_keeps_its_file(self):
        self.commit({"src/a.sql": "++ b/fake.sql\nDROP TABLE users;\n"})
        self.assertIn(("Destructive database change", "src/a.sql", 2), self.findings())

    def test_changes_only_on_base_are_ignored(self):
        self.commit({"src/new.py": "x = 1\n"})
        self.git("switch", "-q", "main")
        self.commit({"Dockerfile": "FROM x\n"})
        self.assertEqual(self.findings(), set())

    def test_failure_is_not_a_clean_result(self):
        for ref in ("missing", "--output=owned"):
            result = self.run_scan("main", ref) if ref == "missing" else self.run_scan("--", "main", ref)
            self.assertEqual(result.returncode, 2)
            self.assertEqual(result.stdout, "")
        self.assertFalse((self.repo / "owned").exists())


unittest.main()
