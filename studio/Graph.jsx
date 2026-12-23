import React, { useEffect, useRef, useState } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  ControlButton,
  Handle,
  Position,
  MarkerType,
  MiniMap,
  useViewportStore,
} from "@xyflow/react";
import { ChevronDown, ChevronRight, Maximize } from "lucide-react";
import ELK from "elkjs/lib/elk.bundled.js";
import { Mark, statusName, useAccountName } from "./ui.jsx";
import { family, modelName } from "./models.js";
import { stepName } from "./summary.js";
import { duration } from "./format.js";
import { graphModel, cardWidth, cardHeight, rowHeight } from "./graphModel";
import { bounds, fanout, viewport, follow } from "./graphLayout";
import "./graph.css";

const elk = new ELK();
const lineColor = "var(--edge)";
const failedColor = "var(--bad)";

function details(step) {
  return [
    statusName(step.status),
    step.end && duration(Date.parse(step.end) - Date.parse(step.start)),
  ]
    .filter(Boolean)
    .join(", ");
}

function summary(members) {
  const counts = new Map();
  for (const { status } of members)
    counts.set(status, (counts.get(status) || 0) + 1);
  return [...counts]
    .sort(([a], [b]) => Number(b === "failed") - Number(a === "failed"))
    .map(([state, n]) => n + " " + state)
    .join(", ");
}

function Card({ data }) {
  const { group, pick, active, toggle, focus, moving } = data;
  const { id, label, members, step, status, open, canFold } = group;
  const name = stepName(step);
  const level = useViewportStore((s) =>
    s.transform[2] < 0.58
      ? "compact"
      : s.transform[2] >= 1.15
        ? "detail"
        : "normal",
  );
  const selected = members.some((s) => s.id === active);
  const grouped = !!label;
  const count = members.length + (members.length === 1 ? " step" : " steps");
  const expanded = open ? "Collapse" : "Expand";
  const action = expanded + (grouped ? " stage " + label : " branch " + name);
  const info = grouped || !open ? summary(members) : details(step);
  const account = useAccountName();
  const model = [modelName(step), step.effort].filter(Boolean).join(", ");
  const ToggleIcon = open ? ChevronDown : ChevronRight;
  return (
    <div
      className={[
        "graph-card",
        "nopan",
        level,
        group.dim && "dim",
        moving && "moving",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <Handle type="target" position={Position.Top} />
      <button
        className={
          "node " + (selected ? "chosen " : "") + (canFold ? "has-fold" : "")
        }
        data-status={status}
        data-model={grouped || !open ? undefined : family(step.model)}
        aria-current={!grouped && active === id ? "step" : undefined}
        aria-expanded={grouped ? open : undefined}
        aria-label={grouped ? [action, count, info].join(", ") : undefined}
        title={[
          label || name,
          grouped ? count : model,
          info,
          !grouped && account(step.account),
          !grouped && step.failure,
          !grouped && step.summary,
        ]
          .filter(Boolean)
          .join("\n")}
        onClick={() => (grouped ? toggle(id) : pick(id))}
      >
        <Mark state={status} />
        <span>
          <strong>{label || name}</strong>
          <small>{grouped || !open ? count : model}</small>
          <small className="card-status">
            {level === "compact" && !grouped && open
              ? statusName(step.status)
              : (!grouped && open && step.failure) || info}
          </small>
          {!grouped && level === "detail" && step.summary && (
            <small>{step.summary}</small>
          )}
        </span>
        {grouped && <ToggleIcon size={16} />}
      </button>
      {canFold && (
        <button
          className="fold"
          aria-label={action}
          title={action}
          aria-expanded={open}
          onClick={() => toggle(id)}
        >
          <ToggleIcon size={18} />
        </button>
      )}
      {grouped &&
        open &&
        members.map((s) => (
          <button
            key={s.id}
            className={
              "nested-step " + (focus && !focus.has(s.id) ? "dim" : "")
            }
            aria-pressed={s.id === active}
            onClick={() => pick(s.id)}
            title={stepName(s) + ", " + details(s)}
          >
            <Mark state={s.status} />
            <span>
              <strong>{stepName(s)}</strong>
              <small>{details(s)}</small>
            </span>
          </button>
        ))}
      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}
const nodeTypes = { stage: Card };

function useLayout(model, process, grouped) {
  const [layout, setLayout] = useState(null);
  // Layout depends on topology and card dimensions, never selection, status or zoom.
  const key = JSON.stringify([
    model.groups.map(({ id, height }) => ({ id, height })),
    model.edges.map((e) => [e.source, e.target]),
    model.recorded,
    process,
    grouped,
  ]);
  useEffect(() => {
    let cancelled = false;
    const [children, pairs, recorded, process, grouped] = JSON.parse(key);
    const fan =
      recorded &&
      !process &&
      !grouped &&
      children.length > 1 &&
      children
        .slice(1)
        .every(
          ({ id }, i) => pairs[i]?.[0] === children[0].id && pairs[i][1] === id,
        );
    function ready(nodes) {
      if (!cancelled)
        setLayout({
          key,
          nodes,
          fan,
          process,
          expanded: children.some((n) => n.height > cardHeight),
          positions: new Map(nodes.map((n) => [n.id, n])),
          bounds: bounds(nodes),
        });
    }
    // Preserve recorded sibling order, even when ELK sees equivalent branches.
    if (fan) ready(fanout(children.map((n) => n.id)));
    else
      elk
        .layout({
          id: "root",
          layoutOptions: {
            "elk.algorithm": "layered",
            "elk.direction": "DOWN",
            "elk.layered.spacing.nodeNodeBetweenLayers": "34",
            "elk.spacing.nodeNode": "30",
          },
          children: children.map((n) => ({ ...n, width: cardWidth })),
          edges: pairs.map(([a, b], i) => ({
            id: "edge" + i,
            sources: [a],
            targets: [b],
          })),
        })
        .then((result) => ready(result.children))
        .catch(() => {
          if (!cancelled) setLayout({ key, error: true });
        });
    return () => {
      cancelled = true;
    };
  }, [key]);
  // Keep existing controls mounted while ELK arranges the next layout so
  // keyboard focus survives a collapse or expansion.
  return {
    layout: layout?.key === key ? layout : null,
    positions: layout?.positions,
  };
}

function useCamera(flow, pane, layout, active, owner, row, motion) {
  const last = useRef(null);
  const mode = useRef("auto");
  function manual() {
    mode.current = "manual";
  }
  function revealControl({ target }) {
    if (!flow || !target.matches(".graph-card button:focus-visible")) return;
    const paneBox = pane.current.getBoundingClientRect();
    const box = target.getBoundingClientRect();
    const map = pane.current
      .querySelector(".graph-map")
      ?.getBoundingClientRect();

    const dx =
      box.left < paneBox.left + 6
        ? paneBox.left + 6 - box.left
        : Math.min(0, paneBox.right - 6 - box.right);
    const bottom =
      map?.width && box.right + dx > map.left ? map.top : paneBox.bottom - 64;
    const dy =
      box.top < paneBox.top + 6
        ? paneBox.top + 6 - box.top
        : Math.min(0, bottom - 6 - box.bottom);
    if (dx || dy) {
      const view = flow.getViewport();
      flow.setViewport({ ...view, x: view.x + dx, y: view.y + dy });
    }
  }
  useEffect(() => {
    if (!flow || !layout || layout.error) return;
    let frame;
    const observer = new ResizeObserver(
      ([
        {
          contentRect: { width, height },
        },
      ]) => {
        cancelAnimationFrame(frame);
        if (!width || !height) return;
        frame = requestAnimationFrame(() => {
          const previous = last.current;
          const resize =
            !previous || previous.width !== width || previous.height !== height;
          const changed = previous && previous.active !== active;
          const arrange = resize || previous.layout !== layout;
          const here = flow.getViewport();
          // Fit follows growth during replay. Folding and manual navigation
          // preserve the user's scale.
          const grew =
            previous &&
            arrange &&
            (layout.bounds.width > previous.layout.bounds.width ||
              layout.bounds.height > previous.layout.bounds.height ||
              layout.nodes.length > previous.layout.nodes.length);
          const auto = mode.current === "auto";
          let next =
            (auto && arrange) || ((resize || grew) && mode.current === "fit")
              ? viewport(layout, width, height, !auto)
              : here;
          const target = layout.positions.get(owner);
          if (
            auto &&
            target &&
            (changed || layout.process || row >= 0 || (motion && !layout.fan))
          ) {
            const point =
              row >= 0
                ? {
                    ...target,
                    y: target.y + cardHeight + row * rowHeight,
                    height: rowHeight,
                  }
                : target;
            next = follow(next, point, width, height);
          }
          if (
            next.x !== here.x ||
            next.y !== here.y ||
            next.zoom !== here.zoom
          ) {
            const smooth =
              !resize &&
              motion &&
              !matchMedia("(prefers-reduced-motion: reduce)").matches;
            flow.setViewport(next, { duration: smooth ? 240 : 0 });
          }
          last.current = { layout, active, width, height };
        });
      },
    );
    observer.observe(pane.current);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [flow, pane, layout, active, owner, row, motion]);
  function fit() {
    if (!flow || !layout) return;
    const { clientWidth, clientHeight } = pane.current;
    const next = viewport(layout, clientWidth, clientHeight, true);
    mode.current = "fit";
    flow.setViewport(next);
  }
  return { fit, manual, revealControl };
}

function NavigationMap({ flow, manual }) {
  function navigate(event) {
    const delta = {
      ArrowLeft: [100, 0],
      ArrowRight: [-100, 0],
      ArrowUp: [0, 100],
      ArrowDown: [0, -100],
    }[event.key];
    if (!delta || !flow) return;
    manual();
    event.preventDefault();
    event.stopPropagation();
    const { x, y } = flow.getViewport();
    flow.setViewport({ x: x + delta[0], y: y + delta[1] });
  }
  return (
    <div
      className="graph-map nopan nowheel"
      role="group"
      aria-label="Minimap, use arrow keys to pan"
      tabIndex={0}
      onKeyDown={navigate}
      onPointerDownCapture={manual}
      onWheelCapture={manual}
    >
      <MiniMap
        pannable
        zoomable
        width={152}
        height={86}
        maskStrokeColor="var(--ink)"
        maskStrokeWidth={1.5}
        nodeColor={(node) =>
          node.data.group.status === "failed" ? failedColor : lineColor
        }
        onClick={(_, p) => flow?.setCenter(p.x, p.y, { zoom: flow.getZoom() })}
      />
    </div>
  );
}

export default function Graph({
  steps,
  pick,
  active,
  motion = false,
  focusId = null,
  grouped = false,
}) {
  const pane = useRef(null);
  const [flow, setFlow] = useState(null);
  const [folded, setFolded] = useState(new Set());
  const [opened, setOpened] = useState(new Set());
  const model = graphModel(steps, { grouped, folded, opened, focusId });
  const { groups, owners, focus } = model;
  const owner = owners.get(active);
  const row =
    grouped && opened.has(owner)
      ? groups
          .find((g) => g.id === owner)
          .members.findIndex((s) => s.id === active)
      : -1;
  const { layout, positions } = useLayout(
    model,
    steps.some((s) => s.turn),
    grouped,
  );
  const { fit, manual, revealControl } = useCamera(
    flow,
    pane,
    layout,
    active,
    owner,
    row,
    motion,
  );

  function toggle(id) {
    const update = grouped ? setOpened : setFolded;
    update((old) => {
      const next = new Set(old);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }
  // A new selection reveals the path. Manual collapse can still hide the
  // current step without changing the inspector or jumping in replay.
  const previous = useRef({ active, focusId, grouped });
  useEffect(() => {
    const reveal =
      previous.current.active !== active ||
      (previous.current.grouped && !grouped) ||
      (focusId && previous.current.focusId !== focusId);
    previous.current = { active, focusId, grouped };
    if (!reveal) return;
    if (grouped && owner && !opened.has(owner))
      setOpened(new Set(opened).add(owner));
    if (!grouped && owner !== active) {
      const path = model.ancestors(active);
      setFolded(new Set([...folded].filter((id) => !path.has(id))));
    }
  }, [active, focusId, grouped, owner, opened, folded, model]);

  if (layout?.error)
    return <p>Layout unavailable. Use the step list to inspect this run.</p>;
  const moving = new Set();
  const nodes = groups.map((group) => {
    const { id, height } = group;
    if (
      motion &&
      group.members.some((s) => s.status === "running" || s.id === active)
    )
      moving.add(id);
    const position = positions?.get(id);
    return {
      id,
      type: "stage",
      width: cardWidth,
      height,
      position: position ? { x: position.x, y: position.y } : { x: 0, y: 0 },
      hidden: !position,
      data: { group, pick, active, toggle, focus, moving: moving.has(id) },
    };
  });
  // ELK can swap siblings. Match DOM tab order to the rendered rows.
  nodes.sort(
    (a, b) => a.position.y - b.position.y || a.position.x - b.position.x,
  );
  const status = new Map(groups.map((g) => [g.id, g.status]));
  const edges = model.edges.map(({ id, source, target, kind, dim }) => {
    const failed = status.get(target) === "failed";
    const live = moving.has(target) && !dim;
    const color = failed ? failedColor : lineColor;
    return {
      id,
      source,
      target,
      type: "smoothstep",
      className: ["link-" + kind, live && "moving", dim && "dim"]
        .filter(Boolean)
        .join(" "),
      style: {
        stroke: color,
        strokeWidth: live || failed || kind === "continuation" ? 2.6 : 1.7,
        strokeDasharray: !live && kind === "correction" ? "5 4" : undefined,
      },
      markerEnd: { type: MarkerType.ArrowClosed, color },
    };
  });
  return (
    <ReactFlow
      ref={pane}
      edgesFocusable={false}
      nodesFocusable={false}
      nodes={nodes}
      edges={edges}
      onInit={setFlow}
      onMoveStart={(event) => {
        if (event) manual();
      }}
      onClickCapture={(event) => {
        if (
          event.target.closest(
            ".react-flow__controls-zoomin, .react-flow__controls-zoomout",
          )
        )
          manual();
      }}
      onFocusCapture={revealControl}
      nodeTypes={nodeTypes}
      nodesDraggable={false}
      nodesConnectable={false}
      elementsSelectable={false}
      minZoom={0.01}
      maxZoom={2}
    >
      <Background gap={20} size={1.2} color="var(--line)" />
      <Controls
        orientation="horizontal"
        showInteractive={false}
        showFitView={false}
      >
        <ControlButton
          className="react-flow__controls-fitview"
          title="Fit view"
          aria-label="Fit view"
          onClick={fit}
        >
          <Maximize />
        </ControlButton>
      </Controls>
      {groups.length > 7 && <NavigationMap flow={flow} manual={manual} />}
    </ReactFlow>
  );
}
