"""Run the simulations against this checkout in a disposable home directory."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

root = Path(__file__).resolve().parent
with tempfile.TemporaryDirectory() as directory:
    home = Path(directory)
    shutil.copytree(root / "workflows", home / ".t3/workflows")
    skills = home / ".agents/skills"
    shutil.copytree(root / "skills", skills)
    env = dict(os.environ, HOME=directory, USERPROFILE=directory,
               T3CODE_HOME=str(home / ".t3"), TEMP=directory, TMP=directory, TMPDIR=directory)
    for skill, script in [("task-delivery", "test-delivery.mjs"),
                          ("design-studio", "test-studio.mjs")]:
        subprocess.run(["node", skills / skill / "scripts" / script], env=env, check=True)
    subprocess.run([sys.executable, root / "tests/studio_budget.py", skills / "studio-core/budget.py"], check=True)
    subprocess.run([sys.executable, root / "tests/commit_catchup.py", skills / "commit-catchup/scripts/audit.py"], check=True)
    subprocess.run([sys.executable, root / "tests/pr_risk_scan.py", skills / "pr-delivery/scripts/risk_scan.py"], check=True)
