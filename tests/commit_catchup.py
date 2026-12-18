"""Exercise the catchup audit against real, disposable Git history."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

script = Path(sys.argv[1]).resolve()
env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
env.update(GIT_CONFIG_NOSYSTEM="1", GIT_CONFIG_GLOBAL=os.devnull)


def git(*args):
    return subprocess.check_output(["git", *args], cwd=repo, env=env, text=True).strip()


def check(reason="", **overrides):
    manifest.write_text(json.dumps(plan | overrides), encoding="utf8")
    result = subprocess.run([sys.executable, script, manifest], cwd=repo, env=env,
                            text=True, capture_output=True)
    if result.returncode != int(bool(reason)) or reason not in result.stderr:
        raise AssertionError(result.stderr or result.stdout)


with tempfile.TemporaryDirectory() as folder:
    repo = Path(folder) / "repo"
    repo.mkdir()
    manifest = Path(folder) / "plan.json"
    git("init", "-q")
    git("config", "user.name", "Fixture")
    git("config", "user.email", "fixture@example.invalid")
    git("commit", "--allow-empty", "-qm", "base")
    base = git("rev-parse", "HEAD")
    paths = ["shared file", "consumer"]
    for name in paths:
        (repo / name).write_text(name, encoding="utf8")
    git("add", "--", *paths)
    tree = git("write-tree")
    git("restore", "--staged", "--", *paths)
    commits = []
    for hour, name in enumerate(paths, 1):
        date = f"2026-01-01T0{hour}:00:00+03:00"
        env.update(GIT_AUTHOR_DATE=date, GIT_COMMITTER_DATE=date)
        git("add", "--", name)
        git("commit", "-qm", name)
        commits.append(dict(date=date, paths=[name]))
    plan = dict(base=base, tree=tree, commits=commits)
    check()
    check("unexpected or missing paths", commits=[dict(commits[0], paths=paths), commits[1]])
    check("Final tree", tree=git("rev-parse", "HEAD~1^{tree}"))
    check("matching series", commits=commits[:1])
    env["GIT_COMMITTER_DATE"] = commits[0]["date"]
    git("commit", "--amend", "--no-edit", "-q")
    check("date mismatch")
    earlier = "2025-12-31T23:59:59+03:00"
    env.update(GIT_AUTHOR_DATE=earlier, GIT_COMMITTER_DATE=earlier)
    git("commit", "--amend", "--reset-author", "--no-edit", "-q")
    check("chronological order", commits=[commits[0], dict(commits[1], date=earlier)])
    print("Commit Catchup audit checks passed")
