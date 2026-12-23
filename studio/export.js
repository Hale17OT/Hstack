import { modelName } from "./models.js";
export function exportRun(run) {
  const page = document.implementation.createHTMLDocument(
    "Hstack Studio · " + run.title,
  );
  function append(parent, tag, text) {
    const el = page.createElement(tag);
    el.textContent = text;
    parent.append(el);
    return el;
  }
  append(page.head, "meta", "").setAttribute("charset", "utf-8");
  append(
    page.head,
    "style",
    `body{font:16px/1.5 system-ui;color:#192237;max-width:760px;margin:5vh auto;padding:16px}details{padding:16px;border:1px solid #ccd5e0;border-radius:8px;margin:12px 0}summary{cursor:pointer;font-weight:600}p{overflow-wrap:anywhere;color:#46546c}section{position:relative;height:6px;background:#edf1fb}div{position:absolute;background:#425ced;height:100%;min-width:2px}`,
  );
  append(page.body, "h1", run.title);
  append(page.body, "p", [run.workflow, run.status, run.start].join(" · "));
  if (run.source)
    append(
      page.body,
      "p",
      [run.source, run.confidence, run.evidence].filter(Boolean).join(" · "),
    );
  const start = Date.parse(run.start);
  const span = Math.max(
    1,
    ...run.steps.map((s) => Date.parse(s.end || s.start) - start),
  );
  for (const s of run.steps) {
    const panel = append(page.body, "details", "");
    const header = append(panel, "summary", s.label + " · " + s.status);
    const bar = append(append(header, "section", ""), "div", "");
    bar.style.left = ((Date.parse(s.start) - start) / span) * 100 + "%";
    bar.style.width =
      ((Date.parse(s.end || s.start) - Date.parse(s.start)) / span) * 100 + "%";
    append(
      panel,
      "p",
      [s.start, s.end, modelName(s), s.effort, s.failure, s.summary]
        .filter(Boolean)
        .join(" · "),
    );
  }
  const url = URL.createObjectURL(
    new Blob(["<!doctype html>", page.documentElement.outerHTML], {
      type: "text/html",
    }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = run.workflow + "-timeline.html";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
