"""Exercise the installed CLI across separate processes and interrupted work."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile


with tempfile.TemporaryDirectory() as folder:
    record = Path(folder) / "studio record.json"

    def run(action, *args, key="hero", reject=False):
        before = record.read_bytes() if record.exists() else None
        result = subprocess.run([sys.executable, sys.argv[1], record, key, action, *args],
                                capture_output=True, text=True)
        if reject:
            assert result.returncode == 2, result
            assert (record.read_bytes() if record.exists() else None) == before
        else:
            result.check_returncode()
            return json.loads(result.stdout)

    run("fix", "missing approval", reject=True)
    for name in ("grotto", "sinkhole", "cleft"):
        run("round", name)
    run("round", "fourth", reject=True)
    run("lock", "sinkhole")
    run("lock", "cleft", reject=True)
    run("fix", "mobile crop")
    run("reopen", "owner changed focal object")
    run("round", "reset attempt", reject=True)
    run("extend-round", "owner approved one new concept")
    run("round", "arch")
    run("lock", "arch")
    run("fix", "occluded relic")
    run("fix", "extra", reject=True)
    run("extend-fix", "", reject=True)
    run("extend-fix", "owner approved one repair")
    run("fix", "repair")
    run("fix", "another", reject=True)
    run("lock", "supplied", key="portrait")
    run("round", "unrequested", key="portrait", reject=True)
    assert run("status", key="portrait")["fix"] == 0
    state = run("status")
    assert (state["lock"], state["round"], state["fix"]) == ("arch", 4, 3)
    print("Studio budget checks passed")
