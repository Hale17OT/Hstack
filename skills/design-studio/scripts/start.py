"""Launch Design Studio through the installed Task Delivery CLI adapter."""
import argparse
import json
from pathlib import Path
import subprocess
import sys

shared = Path(__file__).resolve().parents[2] / "task-delivery" / "scripts"
sys.path.insert(0, str(shared))
from start_delivery import cli_command

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--input-file", type=Path, required=True)
parser.add_argument("--key", required=True)
args = parser.parse_args()
payload = json.loads(args.input_file.read_text(encoding="utf-8-sig"))
fields = {"project", "task", "tool", "destination", "writer", "parentProviderInstanceId"}
if not isinstance(payload, dict) or set(payload) - {"allowFable", "targetScore"} != fields or type(payload.get("allowFable", False)) is not bool or not all(
    isinstance(v, str) and v.strip() for k, v in payload.items() if k in fields
):
    parser.error("Expected nonempty strings for " + ", ".join(sorted(fields)))
if "targetScore" in payload and (type(payload["targetScore"]) not in (int, float) or not 1 <= payload["targetScore"] <= 10):
    parser.error("Expected targetScore from 1 to 10")
if payload["tool"] not in ("penpot", "figma") or payload["writer"] not in ("astra", "opus", "fable"):
    parser.error("Expected penpot or figma and astra, opus or fable")
if payload["writer"] == "fable" and not payload.get("allowFable"):
    parser.error("Fable requires explicit paid credit opt-in")
parent = payload["parentProviderInstanceId"]
if parent == "unknown":
    parser.error("Resolve the supervising provider first")
check = subprocess.check_output(["node", str(shared / "accounts.mjs"), parent, "gpt-6.3-astra", "high"], text=True)
if not json.loads(check)["eligible"]:
    parser.error("No separate eligible GPT account")
command, env = cli_command()
sys.exit(subprocess.run([*command, "workflow", "start", "design-studio", "--input",
                         json.dumps(payload, ensure_ascii=False), "--key", args.key, "--json"],
                        env=env).returncode)
