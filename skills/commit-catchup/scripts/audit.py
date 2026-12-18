"""Compare a reconstructed Git series with an independently prepared plan."""
import argparse
from datetime import datetime
import json
from pathlib import Path
import subprocess


def git(*args):
    return subprocess.check_output(["git", "--no-replace-objects", *args]).decode("utf-8")


def require(condition, message):
    if not condition:
        raise ValueError(message)


def audit(plan):
    base = plan["base"]
    require(isinstance(base, str) and base.isalnum(), "Expected full base hash")
    require(git("rev-parse", "--verify", base + "^{commit}").strip() == base,
            "Use the full original commit hash")
    tip = git("rev-parse", "HEAD").strip()
    records = git("log", "--reverse", "--no-show-signature",
                  "--format=%H %T %aI %cI %P", base + ".." + tip).splitlines()
    expected = plan["commits"]
    require(records and isinstance(expected, list) and len(records) == len(expected),
            f"Expected a nonempty matching series, found {len(records)} commits")
    parent = base
    previous = None
    for row, item in zip(records, expected):
        sha, tree, author, committer, *parents = row.split()
        require(parents == [parent], f"{sha} does not directly follow {parent}")
        require(author == committer == item["date"], f"{sha} date mismatch ({author}, {committer})")
        instant = datetime.fromisoformat(author)
        require(previous is None or instant >= previous, f"{sha} out of chronological order")
        paths = item["paths"]
        require(isinstance(paths, list) and paths and len(set(paths)) == len(paths),
                f"{sha} needs a nonempty list of unique paths")
        changed = git("diff-tree", "--no-commit-id", "-r", "--name-only", "--no-renames",
                      "-z", parent, sha, "--").split("\0")[:-1]
        require(sorted(changed) == sorted(paths),
                f"{sha} unexpected or missing paths {sorted(set(paths) ^ set(changed))!r}")
        previous, parent = instant, sha
    require(tree == plan["tree"], "Final tree differs from the frozen snapshot")
    require(git("rev-parse", "HEAD").strip() == tip, "HEAD moved during audit")
    print(f"Verified {len(records)} commits through {tip}, tree {tree}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("plan", type=Path)
    try:
        audit(json.loads(parser.parse_args().plan.read_text(encoding="utf-8-sig")))
    except (OSError, ValueError, TypeError, KeyError, subprocess.CalledProcessError) as error:
        raise SystemExit(f"Audit failed: {error}") from error
