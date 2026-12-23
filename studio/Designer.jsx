import React, { useState, useEffect, useRef } from "react";
import {
  Play,
  Bot,
  Split,
  GitBranch,
  ClipboardCheck,
  UserCheck,
  Square,
  Plus,
  Download,
  Upload,
  Save,
  Trash2,
  CircleCheck,
  TriangleAlert,
  X,
  FolderOpen,
} from "lucide-react";
import DesignerCanvas from "./DesignerCanvas.jsx";
import {
  clampPosition,
  positionLimit,
  routes,
  templates,
  validateDraft,
} from "./workflow.js";
import {
  blank,
  addStep,
  connectSteps,
  saveDraft,
  readDraft,
  savedNames,
  exportDraft,
  importDraft,
  maxBytes,
  deleteSaved,
} from "./drafts.js";
import "./designer.css";

const icons = {
  start: Play,
  agent: Bot,
  parallel: Split,
  decision: GitBranch,
  review: ClipboardCheck,
  approval: UserCheck,
  end: Square,
};
const title = (s) => s[0].toUpperCase() + s.slice(1);
const stepName = (n, i) => i + 1 + ". " + (n.label.trim() || title(n.type));

function Inspector({ draft, node, select, edit, remove, connect, disconnect }) {
  const outgoing = draft.edges.filter((e) => e.source === node?.id);
  const field = (key, label, attrs = {}) => (
    <label>
      {label}
      <input
        value={node[key] ?? ""}
        maxLength={120}
        onChange={(e) => edit({ [key]: e.target.value })}
        {...attrs}
      />
    </label>
  );
  return (
    <>
      <label>
        Selected step
        <select value={node?.id ?? ""} onChange={(e) => select(e.target.value)}>
          {!node && <option value="">Choose a step</option>}
          {draft.nodes.map((n, i) => (
            <option key={n.id} value={n.id}>
              {stepName(n, i)}
            </option>
          ))}
        </select>
      </label>
      {node && (
        <>
          <div className="wd-heading">{title(node.type)} properties</div>
          {field("label", "Step name")}
          {["agent", "review"].includes(node.type) && (
            <>
              <label>
                Assignment
                <textarea
                  rows={3}
                  value={node.assignment ?? ""}
                  maxLength={4000}
                  onChange={(e) => edit({ assignment: e.target.value })}
                />
              </label>
              {field("model", "Model", { list: "wd-models" })}
              <datalist id="wd-models">
                {[
                  "gpt-6.2-sol",
                  "gpt-6.3-astra",
                  "claude-opus-5-6",
                  "gemini-4-neon",
                ].map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
              <div className="wd-pair">
                {field("account", "Account", { placeholder: "auto" })}
                <label>
                  Effort
                  <select
                    value={node.effort ?? ""}
                    onChange={(e) => edit({ effort: e.target.value })}
                  >
                    {!["low", "medium", "high"].includes(node.effort) && (
                      <option value={node.effort ?? ""}>Choose</option>
                    )}
                    {["low", "medium", "high"].map((v) => (
                      <option key={v} value={v}>
                        {title(v)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <small>
                Use an account alias or auto. Availability is unchecked. Never
                enter credentials.
              </small>
            </>
          )}
          {node.type === "review" && (
            <>
              <label>
                Correction limit
                <input
                  type="number"
                  min="1"
                  max="10"
                  value={node.limit || ""}
                  onChange={(e) => edit({ limit: Number(e.target.value) })}
                />
              </label>
              <small>
                Changes return to an earlier step. Stop when the limit is
                reached.
              </small>
            </>
          )}
          {node.type === "decision" &&
            field("condition", "Condition", {
              maxLength: 1000,
              placeholder: "What must be true?",
            })}
          {node.type === "parallel" && (
            <small>
              Add at least two branches. Connect their ends to a shared next
              step to rejoin.
            </small>
          )}
          {node.type !== "end" && <div className="wd-heading">Connections</div>}
          {routes[node.type].map((route) => {
            const links = outgoing.filter((e) => e.route === route);
            return (
              <div key={route} className="wd-route">
                {links.map((e) => {
                  const i = draft.nodes.findIndex((n) => n.id === e.target);
                  return (
                    <div key={e.id}>
                      <button onClick={() => select(e.target)}>
                        {title(route)}:{" "}
                        {i < 0 ? "Missing step" : stepName(draft.nodes[i], i)}
                      </button>
                      <button
                        aria-label={"Remove " + route + " connection"}
                        onClick={() => disconnect(e.id)}
                      >
                        <X size={16} />
                      </button>
                    </div>
                  );
                })}
                {(!links.length || route === "branch") && (
                  <label>
                    {title(route)}
                    <select
                      value=""
                      aria-label={"Connect " + route + " to"}
                      onChange={(e) => connect(node.id, e.target.value, route)}
                    >
                      <option value="">Connect to…</option>
                      {draft.nodes.map(
                        (n, i) =>
                          n.id !== node.id &&
                          n.type !== "start" &&
                          !links.some((e) => e.target === n.id) && (
                            <option key={n.id} value={n.id}>
                              {stepName(n, i)}
                            </option>
                          ),
                      )}
                    </select>
                  </label>
                )}
              </div>
            );
          })}
          <details>
            <summary>Position</summary>
            <div className="wd-pair">
              {["x", "y"].map((k) => (
                <label key={k}>
                  {k.toUpperCase()}
                  <input
                    type="number"
                    min={-positionLimit}
                    max={positionLimit}
                    step="any"
                    value={node[k]}
                    onChange={(e) => {
                      const value = Number(e.target.value);
                      edit({ [k]: clampPosition(value) });
                    }}
                  />
                </label>
              ))}
            </div>
          </details>
          <button className="wd-delete" onClick={remove}>
            <Trash2 size={15} />
            Delete step
          </button>
        </>
      )}
    </>
  );
}

export default function Designer({
  visible,
  onRun,
  runDisabled,
  runUnavailable,
}) {
  const [draft, setDraft] = useState(blank),
    [selected, setSelected] = useState("start");
  const [pane, setPane] = useState("Graph"),
    [revision, reset] = useState(0);
  const [baseline, setBaseline] = useState(() => JSON.stringify(draft)),
    [status, report] = useState("Local draft");
  const [error, fail] = useState(""),
    [names, setNames] = useState([]);
  const file = useRef(null),
    panel = useRef(null);
  const node = draft.nodes.find((n) => n.id === selected);
  const issues = validateDraft(draft);
  const dirty = baseline !== JSON.stringify(draft);
  function refresh() {
    try {
      setNames(savedNames());
    } catch {
      fail("Browser storage is unavailable. Export JSON to keep your draft.");
    }
  }
  useEffect(() => {
    refresh();
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, []);
  useEffect(() => {
    if (!dirty) return;
    function warn(e) {
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  function attempt(fn) {
    fail("");
    try {
      fn();
    } catch (e) {
      fail(
        e.name === "QuotaExceededError" || e.name === "SecurityError"
          ? "Cannot save in this browser. Export JSON to keep your changes."
          : e.message,
      );
    }
  }
  function change(next) {
    setDraft(next);
    fail("");
  }
  function select(id) {
    setSelected(id);
    setPane("Inspect");
    panel.current?.scrollTo(0, 0);
  }
  function edit(id, patch) {
    change({
      ...draft,
      nodes: draft.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)),
    });
  }
  function add(type, point) {
    const next = addStep(draft, type, selected, point);
    change(next);
    select(next.nodes.at(-1).id);
  }
  function connect(...args) {
    attempt(() => change(connectSteps(draft, ...args)));
  }
  function remove() {
    if (!confirm("Delete this step and its connections?")) return;
    const nodes = draft.nodes.filter((n) => n.id !== selected);
    change({
      ...draft,
      nodes,
      edges: draft.edges.filter(
        (e) => e.source !== selected && e.target !== selected,
      ),
    });
    select(nodes[0]?.id);
  }
  function open(next, message) {
    if (dirty && !confirm("Discard unsaved changes to “" + draft.name + "”?"))
      return;
    change(next);
    setBaseline(JSON.stringify(next));
    report(message);
    setSelected(next.nodes[0]?.id);
    reset((n) => n + 1);
    setPane("Graph");
  }
  function save() {
    attempt(() => {
      const saved = saveDraft(draft, baseline);
      if (saved) {
        change(saved);
        setBaseline(JSON.stringify(saved));
        report("Saved locally");
        refresh();
      }
    });
  }
  return (
    <div className="wd">
      <h1 className="sr-only">Workflow Designer</h1>
      <div className="wd-tools">
        <input
          aria-label="Workflow name"
          maxLength={120}
          value={draft.name}
          placeholder="Workflow name"
          onChange={(e) => change({ ...draft, name: e.target.value })}
        />
        <small role="status">{dirty ? "Unsaved changes" : status}</small>
        <button onClick={() => open(blank(), "Local draft")}>
          <Plus size={16} />
          New
        </button>
        <button onClick={() => file.current.click()}>
          <Upload size={16} />
          Import
        </button>
        <input
          type="file"
          hidden
          ref={file}
          accept=".json,application/json"
          onChange={async (e) => {
            const f = e.target.files[0];
            e.target.value = "";
            if (!f) return;
            try {
              if (f.size > maxBytes)
                throw new Error("Choose a workflow file up to 1 MB.");
              open(importDraft(await f.text()), "Imported copy");
            } catch (err) {
              fail(err.message);
            }
          }}
        />
        <button onClick={() => attempt(() => exportDraft(draft))}>
          <Download size={16} />
          Export
        </button>
        <button className="primary" onClick={save}>
          <Save size={16} />
          Save
        </button>
        {onRun && (
          <button
            type="button"
            className="execution-trigger wd-run"
            disabled={runDisabled}
            title={runDisabled ? runUnavailable : undefined}
            onClick={() => onRun(draft)}
          >
            <Play size={16} />
            Run…
          </button>
        )}
      </div>
      {error && <div role="alert">{error}</div>}
      <div className="wd-switch">
        {["Library", "Graph", "Inspect", "Checks"].map((p) => (
          <button key={p} aria-pressed={pane === p} onClick={() => setPane(p)}>
            {p}
            {p === "Checks" && " (" + issues.length + ")"}
          </button>
        ))}
      </div>
      <div className="wd-body" data-pane={pane}>
        <div className="wd-library" role="region" aria-label="Step library">
          <div className="wd-heading">Add a step</div>
          <small>Drag onto the graph or select to add.</small>
          {Object.entries(icons).map(([type, Icon]) => (
            <button
              key={type}
              draggable
              onDragStart={(e) =>
                e.dataTransfer.setData("application/x-hstack-node", type)
              }
              onClick={() => add(type)}
            >
              <Icon size={17} />
              {title(type)}
              <Plus size={14} />
            </button>
          ))}
          <div className="wd-heading">Templates</div>
          <small>Editable examples of Hstack workflows.</small>
          {templates.map((t) => (
            <button key={t.name} onClick={() => open(t, "Template copy")}>
              {t.name}
            </button>
          ))}
          <div className="wd-heading">Saved here</div>
          {!names.length && <small>No saved drafts yet</small>}
          {names.map((name) => (
            <div key={name} className="wd-saved">
              <button
                onClick={() =>
                  attempt(() => open(readDraft(name), "Saved locally"))
                }
              >
                <FolderOpen size={16} />
                {name}
              </button>
              <button
                aria-label={"Delete saved copy of " + name}
                onClick={() =>
                  attempt(() => {
                    deleteSaved(name);
                    refresh();
                    if (draft.name === name && !savedNames().includes(name)) {
                      setBaseline("");
                      report("Local draft");
                    }
                  })
                }
              >
                <Trash2 size={15} />
              </button>
            </div>
          ))}
        </div>
        <div className="wd-graph">
          {visible && (
            <DesignerCanvas
              key={revision}
              graphOpen={pane === "Graph"}
              draft={draft}
              selected={selected}
              onSelect={(id) => {
                setSelected(id);
                setPane("Graph");
                panel.current?.scrollTo(0, 0);
              }}
              onMove={(id, x, y) =>
                edit(id, { x: clampPosition(x), y: clampPosition(y) })
              }
              onConnect={connect}
              onAdd={add}
            />
          )}
        </div>
        <div
          ref={panel}
          className="wd-properties"
          role="region"
          aria-label="Step inspector"
        >
          <Inspector
            draft={draft}
            node={node}
            select={select}
            edit={(patch) => edit(selected, patch)}
            remove={remove}
            connect={connect}
            disconnect={(id) =>
              change({
                ...draft,
                edges: draft.edges.filter((e) => e.id !== id),
              })
            }
          />
        </div>
        {pane === "Checks" && (
          <div className="wd-checks">
            <button onClick={() => setPane("Inspect")}>
              <X size={15} />
              Close checks
            </button>
            <div className="wd-heading">Workflow checks</div>
            {!issues.length && (
              <p>
                All structural checks passed. Models and accounts are
                unverified.
              </p>
            )}
            {issues.map(({ nodeId, message }, i) => (
              <button
                key={i}
                onClick={() => (nodeId ? select(nodeId) : setPane("Library"))}
              >
                {nodeId && (
                  <strong>
                    {draft.nodes.find((n) => n.id === nodeId)?.label ||
                      "Unnamed step"}
                  </strong>
                )}
                {message}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="wd-bottom">
        <span>
          {draft.nodes.length} {draft.nodes.length === 1 ? "step" : "steps"},{" "}
          {draft.edges.length} {draft.edges.length === 1 ? "link" : "links"}
        </span>
        <span>
          {onRun
            ? "Drafts are saved in this browser"
            : "Drafts are saved in this browser. To run one, start Studio with npm run execute."}
        </span>
        <button
          onClick={() => setPane(pane === "Checks" ? "Inspect" : "Checks")}
          className={issues.length ? "wd-warn" : ""}
        >
          {issues.length ? (
            <TriangleAlert size={15} />
          ) : (
            <CircleCheck size={15} />
          )}
          {issues.length
            ? issues.length + (issues.length === 1 ? " issue" : " issues")
            : "Checks passed"}
        </button>
      </div>
    </div>
  );
}
