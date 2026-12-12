"""Start a delivery workflow with its brief passed as one literal CLI argument."""

import argparse
import json
import os
from pathlib import Path
import re
import shutil
import subprocess


def cli_command():
    env = os.environ.copy()
    if os.name != "nt":
        return ["t3"], env

    executable = shutil.which("t3.exe")
    if executable:
        return [executable], env

    default_launcher = Path.home() / ".t3" / "bin" / "t3.cmd"
    launcher = Path(env.get("T3CODE_CLI_PATH") or default_launcher)
    # The installed batch launcher delegates to Electron in Node mode. Run the
    # same command directly so cmd.exe cannot expand or split the JSON brief.
    for line in launcher.read_text(encoding="utf-8-sig").splitlines():
        assignment = re.fullmatch(r'if not defined T3CODE_HOME set "T3CODE_HOME=([^"]+)"', line)
        if assignment:
            env.setdefault("T3CODE_HOME", assignment[1])
        command = re.fullmatch(r'"([^"]+)" "([^"]+)" %\*', line)
        if command:
            env["T3CODE_CLI_PATH"] = str(launcher)
            env["ELECTRON_RUN_AS_NODE"] = "1"
            env["T3CODE_DESKTOP_CLI_LAUNCHER"] = "1"
            return list(command.groups()), env
    raise ValueError(f"Could not resolve the T3 desktop CLI from {launcher}.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("workflow", choices=("task-delivery", "project-delivery"))
    parser.add_argument("--input-file", required=True, type=Path)
    parser.add_argument("--key", required=True)
    args = parser.parse_args()
    try:
        payload = json.loads(args.input_file.read_text(encoding="utf-8-sig"))
        if not isinstance(payload, dict) or type(payload.get("allowFable", False)) is not bool or set(payload) - {"allowFable"} != {"project", "task", "parentProviderInstanceId"}:
            raise ValueError("Provide a JSON object with project, task and parentProviderInstanceId fields.")
        if any(not isinstance(value, str) or not value.strip() for key, value in payload.items() if key != "allowFable"):
            raise ValueError("All required fields must be nonempty strings.")
        command, env = cli_command()
        return subprocess.run(
            [*command, "workflow", "start", args.workflow, "--input",
             json.dumps(payload, ensure_ascii=False), "--key", args.key, "--json"],
            env=env,
        ).returncode
    except (OSError, ValueError) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    raise SystemExit(main())
