"""Record Studio decisions. One supervising writer per commission."""
import argparse
import json
from pathlib import Path


def update(state, action, note):
    if action == "status":
        return state
    if not note.strip():
        raise ValueError("Supply a revision, finding or approval reference.")
    locked = state["lock"]
    if action in ("round", "fix"):
        if action == "round" and locked:
            raise ValueError("Direction already locked.")
        if action == "fix" and not locked:
            raise ValueError("Lock an approved direction before corrections.")
        if state[action] >= state[action + "_limit"]:
            raise ValueError("Budget exhausted. Stop and report outstanding work.")
        state[action] += 1
    elif action == "lock":
        if locked:
            raise ValueError("Direction already locked.")
        state["lock"] = note
    elif action == "reopen":
        if not locked:
            raise ValueError("No approved direction.")
        state["lock"] = None
    elif action in ("extend-round", "extend-fix"):
        key = action.split("-")[1]
        if state[key] < state[key + "_limit"]:
            raise ValueError("Existing budget still available.")
        state[key + "_limit"] += 1
    else:
        raise ValueError("Unknown action.")
    state["history"].append([action, note])
    return state


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("record", type=Path)
    parser.add_argument("deliverable")
    parser.add_argument("action", choices=["status", "round", "lock", "fix",
                                          "reopen", "extend-round", "extend-fix"])
    parser.add_argument("note", nargs="?", default="")
    args = parser.parse_args()
    path = args.record
    records = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    state = records.setdefault(args.deliverable, {
        "round": 0, "round_limit": 3, "fix": 0, "fix_limit": 2,
        "lock": None, "history": [],
    })
    try:
        update(state, args.action, args.note)
    except ValueError as error:
        parser.error(str(error))
    if args.action != "status":
        temp = path.with_name(path.name + ".tmp")
        with temp.open("x", encoding="utf-8") as output:
            json.dump(records, output, indent=2)
        temp.replace(path)
    print(json.dumps(state))


if __name__ == "__main__":
    main()
