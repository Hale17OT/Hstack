"""List the parts of a PR that deserve a closer look. Read-only and offline.

Usage: python risk_scan.py BASE HEAD [--repo PATH] [--json]

Findings are prompts for a reviewer, never a verdict: exit 0 means the scan finished,
whatever it found, and exit 2 means it could not run. Matched secret text is never printed.
The categories are informed by PR-Agent's deterministic risk checks (MIT).
"""
import argparse
import json
from pathlib import PurePosixPath
import re
import subprocess
import sys

MAX_LINE = 4000
SHOWN = 10

CODE = {".py", ".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".vue", ".svelte", ".go", ".rs", ".java",
        ".kt", ".swift", ".rb", ".php", ".cs", ".sql"}
PROSE = {".md", ".mdx", ".txt", ".rst"}
TEST_PATH = re.compile(r"(^|[/._-])(tests?|specs?|fixtures?|mocks?|e2e)([/._-]|$)", re.I)

PATHS = [
    ("CI and automation", r"(^|/)\.github/(workflows|actions)/|(^|/)(\.gitlab-ci\.yml|\.travis\.yml|jenkinsfile[^/]*|azure-pipelines[^/]*\.yml|bitbucket-pipelines\.yml)$|(^|/)\.circleci/"),
    ("Review ownership", r"(^|/)codeowners$"),
    ("Agent instructions", r"(^|/)(agents|claude|gemini)\.md$|(^|/)\.(agents|claude|codex|gemini|cursor)/"),
    ("Dependencies", r"(^|/)(package(-lock)?\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|requirements[^/]*\.txt|pipfile(\.lock)?|pyproject\.toml|poetry\.lock|uv\.lock|cargo\.(toml|lock)|go\.(mod|sum)|pom\.xml|build\.gradle[^/]*|gemfile(\.lock)?|composer\.(json|lock)|package\.(swift|resolved)|podfile(\.lock)?)$"),
    ("Containers and deployment", r"(^|/)([^/]*dockerfile[^/]*|(docker-)?compose[^/]*\.ya?ml|vercel\.json|netlify\.toml|fly\.toml|render\.ya?ml|railway\.(json|toml)|wrangler\.(toml|jsonc?)|procfile)$|\.(tf|tfvars|hcl)$"),
    ("Database migrations", r"(^|/)(migrations?|migrate|alembic)/|\.sql$"),
    ("Environment file", r"(^|/)\.env(?!\.(example|sample|template)$)(\.[^/]*)?$"),
]
PATHS = [(label, re.compile(pattern, re.I)) for label, pattern in PATHS]
SENSITIVE_WORDS = {"auth", "authentication", "authorization", "login", "oauth", "jwt", "session", "sessions",
                   "permission", "permissions", "password", "payment", "payments", "billing", "stripe",
                   "checkout", "refund", "refunds", "webhook", "webhooks"}

DESTRUCTIVE = [re.compile(pattern, re.I) for pattern in (
    r"\bDROP\s+(DATABASE|SCHEMA|TABLE|COLUMN)\b",
    r"\bALTER\s+TABLE\b.*\b(DROP(?!\s+(CONSTRAINT|DEFAULT|NOT)\b)|RENAME)\b",
    r"\bTRUNCATE\s+TABLE\b",
    r"\b(?-i:TRUNCATE)\s+[\"`\[\w.]+",  # lowercase is usually the CSS class
    r"\bDELETE\s+FROM\s+[\"`\[\]\w.]+\s*(;|[\"'`]|$)",
    r"\b(drop_table|drop_column|dropTable|dropColumn|dropTableIfExists)\s*\(",
)]

SECRETS = [
    ("private key", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
    ("service token", re.compile(
        r"\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{40,}|sk-[A-Za-z0-9_-]{20,}|[sr]k_live_[A-Za-z0-9]{16,}"
        r"|whsec_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|AIza[\w-]{35}|xox[abprs]-[\w-]{10,})")),
    ("credential in a URL", re.compile(r"\b[a-z][a-z0-9+.-]*://[^\s:/@\"'<>{}$]+:(?P<value>[^\s/@\"'<>{}$]{4,})@", re.I)),
    ("hardcoded credential", re.compile(
        r"(password|passwd|secret|api[_-]?key|access[_-]?key|private[_-]?key|(auth|access|refresh)[_-]?token)"
        r"\w*[\"']?\s*[:=]\s*[\"'](?P<value>[^\"'\s]{8,})[\"']", re.I)),
]
PLACEHOLDER = re.compile(r"example|placeholder|change[_-]?me|your[_-]|dummy|redacted|xxxx|\*{3}|^<|\$\{|\{\{|process\.env", re.I)

FUNCTION = re.compile(
    r"^\s*(?:export\s+)?(?:default\s+)?(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?"
    r"(?:def|function\*?|fn|func)\s+(?:\([^)]*\)\s*)?([A-Za-z_$][\w$]*)\s*[(<\[]"
    r"|^\s*export\s+(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\(|function\b|[\w$]+\s*=>)")
HUNK = re.compile(r"^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@")
DIFF = ["--no-color", "--no-ext-diff", "--no-textconv", "--src-prefix=a/", "--dst-prefix=b/", "-M"]


class ScanError(Exception):
    pass


def git(repo, *args):
    result = subprocess.run(["git", "-C", repo, *args], capture_output=True)
    if result.returncode:
        raise ScanError(result.stderr.decode("utf-8", "replace").strip() or f"git {args[0]} failed")
    return result.stdout.decode("utf-8", "replace")


def changed_lines(repo, *args):
    """Yield (commit, sign, path, line number, text) from a zero-context patch.

    Hunk sizes decide what is content, so a changed line that looks like a header stays content.
    """
    process = subprocess.Popen(["git", "-C", repo, "-c", "core.quotepath=off", *args, "-U0", *DIFF],
                               stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    commit = old = new = path = ""
    old_left = new_left = old_line = new_line = 0
    for raw in process.stdout:
        text = raw.decode("utf-8", "replace").rstrip("\r\n")
        if old_left and text.startswith("-"):
            yield commit, "-", old, old_line, text[1:]
            old_left, old_line = old_left - 1, old_line + 1
        elif new_left and text.startswith("+"):
            yield commit, "+", new, new_line, text[1:]
            new_left, new_line = new_left - 1, new_line + 1
        elif text.startswith("commit:"):
            commit = text[7:]
        elif text.startswith(("--- ", "+++ ")):
            path = text[4:].rstrip("\t").strip('"')
            path = path[2:] if path[:2] in ("a/", "b/") else path
            if text[0] == "-":
                old = path
            else:
                new = path
        else:
            hunk = HUNK.match(text)
            if hunk:
                old_line, new_line = int(hunk[1]), int(hunk[3])
                old_left, new_left = int(hunk[2] or 1), int(hunk[4] or 1)
    if process.wait():
        raise ScanError("git could not produce the full patch")


def path_labels(path):
    labels = [label for label, pattern in PATHS if pattern.search(path)]
    pure = PurePosixPath(path)
    if pure.suffix.lower() in CODE:
        words = re.findall(r"[A-Z]?[a-z]+|[A-Z]+(?![a-z])", " ".join(pure.parts))
        if SENSITIVE_WORDS & {word.lower() for word in words}:
            labels.append("Sign-in or payments code")
    return labels


def secret_kind(text):
    for kind, pattern in SECRETS:
        match = pattern.search(text)
        if match and not PLACEHOLDER.search(match.groupdict().get("value") or ""):
            return kind
    return None


def scan(repo, base_ref, head_ref):
    base, head = (git(repo, "rev-parse", "--verify", "--end-of-options", f"{ref}^{{commit}}").strip()
                  for ref in (base_ref, head_ref))
    merge_base = git(repo, "merge-base", base, head).strip()
    findings, seen = [], set()

    def add(category, path, line=None, detail="", commit=""):
        finding = {"category": category, "path": path, "line": line, "detail": detail, "commit": commit[:12]}
        key = tuple(finding.values())
        if key not in seen:
            seen.add(key)
            findings.append(finding)

    fields = git(repo, "diff", "--name-status", "-z", *DIFF, merge_base, head).split("\0")[:-1]
    files = 0
    while fields:
        status = fields.pop(0)
        paths = [fields.pop(0) for _ in range(2 if status[0] in "RC" else 1)]
        files += 1
        for path in paths:
            for label in path_labels(path):
                add(label, path)
        if status == "D":
            add("Deleted file", paths[0])
    binary = sum(row.startswith("-\t-\t") for row in
                 git(repo, "diff", "--numstat", *DIFF, merge_base, head).splitlines())

    removed, added, clipped, secret_lines = [], set(), 0, set()

    def check_secret(commit, path, line, text):
        kind = secret_kind(text)
        if kind and (path, text) not in secret_lines:
            secret_lines.add((path, text))
            add("Possible secret", path, line, kind + (", test file" if TEST_PATH.search(path) else ""), commit)

    for _, sign, path, line, text in changed_lines(repo, "diff", merge_base, head):
        clipped += len(text) > MAX_LINE
        text = text[:MAX_LINE]
        suffix = PurePosixPath(path).suffix.lower()
        function = FUNCTION.match(text) if suffix in CODE else None
        if function:
            name = function[1] or function[2]
            if sign == "+":
                added.add(name)
            else:
                removed.append((name, path, line))
        if sign == "+":
            check_secret("", path, line, text)
            if suffix not in PROSE and any(pattern.search(text) for pattern in DESTRUCTIVE):
                add("Destructive database change", path, line)
    # A secret added and then deleted inside the PR is still published with its commits.
    for commit, sign, path, line, text in changed_lines(
            repo, "log", "-p", "--format=commit:%H", f"{base}..{head}"):
        if sign == "+":
            clipped += len(text) > MAX_LINE
            check_secret(commit, path, line, text[:MAX_LINE])
    for name, path, line in removed:
        if name not in added:
            add("Removed or renamed function", path, line, name)
    return {"base": base, "head": head, "merge_base": merge_base, "files": files, "findings": findings,
            "not_scanned": {"binary_files": binary, "clipped_lines": clipped}}


def printable(text):
    """Paths come from the PR, so keep control characters out of the report."""
    return "".join(char if char.isprintable() else "?" for char in text)


def report(result):
    lines = [f"Risk scan of {result['files']} changed file(s), {result['merge_base'][:12]}..{result['head'][:12]}"]
    groups = {}
    for finding in result["findings"]:
        groups.setdefault(finding["category"], []).append(finding)
    for category in sorted(groups, key=lambda name: (name != "Possible secret", name)):
        items = sorted(groups[category], key=lambda item: bool(TEST_PATH.search(item["path"])))
        lines.append(f"\n{category} ({len(items)})")
        for item in items[:SHOWN]:
            place = printable(item["path"]) + (f":{item['line']}" if item["line"] else "")
            detail = f" - {printable(item['detail'])}" if item["detail"] else ""
            commit = f" (only in commit {item['commit']})" if item["commit"] else ""
            lines.append(f"  {place}{detail}{commit}")
        if len(items) > SHOWN:
            lines.append(f"  ...and {len(items) - SHOWN} more, use --json for all")
    if not groups:
        lines.append("\nNo listed risk pattern matched. This does not show that the PR is safe.")
    skipped = result["not_scanned"]
    if any(skipped.values()):
        lines.append(f"\nNot fully scanned: {skipped['binary_files']} binary file(s), "
                     f"{skipped['clipped_lines']} line(s) longer than {MAX_LINE} characters")
    return "\n".join(lines)


def main():
    parser = argparse.ArgumentParser(description="List the parts of a PR that deserve a closer look.")
    parser.add_argument("base")
    parser.add_argument("head")
    parser.add_argument("--repo", default=".")
    parser.add_argument("--json", action="store_true")
    options = parser.parse_args()
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    try:
        result = scan(options.repo, options.base, options.head)
    except (ScanError, OSError) as error:
        print(f"Risk scan did not run: {error}", file=sys.stderr)
        return 2
    print(json.dumps(result, indent=2) if options.json else report(result))
    return 0


if __name__ == "__main__":
    sys.exit(main())
