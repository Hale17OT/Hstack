import React, { useEffect, useRef, useState } from "react";
import {
  Background,
  BaseEdge,
  Controls,
  ControlButton,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  useViewportStore,
} from "@xyflow/react";
import {
  Bot,
  LocateFixed,
  ClipboardCheck,
  GitBranch,
  Play,
  Split,
  Square,
  UserCheck,
} from "lucide-react";
import { family, modelName } from "./models.js";
import { routes } from "./workflow.js";
import "./designerCanvas.css";

const width = 184;
const height = 76;
const mime = "application/x-hstack-node";
const fit = {
  padding: { x: "40px", top: "38px", bottom: "64px" },
  maxZoom: 1.15,
};
const icons = {
  start: Play,
  agent: Bot,
  parallel: Split,
  decision: GitBranch,
  review: ClipboardCheck,
  approval: UserCheck,
  end: Square,
};
const good = "var(--good)";
const bad = "var(--bad)";
const colors = {
  next: "var(--edge)",
  branch: "var(--edge)",
  yes: good,
  no: bad,
  pass: good,
  changes: "var(--warn)",
  approve: good,
  reject: bad,
};

function Stage({ data }) {
  const { type, label, model, condition, assignment } = data;
  const Icon = icons[type];
  const outputs = routes[type];
  const compact = useViewportStore((s) => s.transform[2] < 0.7);
  const detail = model ? modelName(data) : condition;
  return (
    <div
      className={"designer-stage" + (compact ? " compact" : "")}
      data-stage={type}
      title={[label, detail, assignment].filter(Boolean).join("\n")}
    >
      {type !== "start" && (
        <Handle type="target" position={Position.Top} title="Input" />
      )}
      <div className="designer-kind">
        <Icon size={16} aria-hidden="true" />
        {type}
        {detail && (
          <span>
            {model && <i className="swatch" data-model={family(model)} />}
            {detail}
          </span>
        )}
      </div>
      <strong>{label || type}</strong>
      {outputs.map((route, i) => (
        <Handle
          key={route}
          id={route}
          position={Position.Bottom}
          type="source"
          title={"Connect " + route}
          style={{
            left: outputs.length === 1 ? "50%" : i ? "74%" : "26%",
            "--route": colors[route],
          }}
        >
          {route !== "next" && route}
        </Handle>
      ))}
    </div>
  );
}

// Prefer one horizontal segment in the row gap. For a return or a skipped
// row, try the nearest free channel beside a card before going farther out.
function waypoints(sx, sy, tx, ty, cards, route) {
  // Opposing outcomes can lead to swapped columns. Stagger the bends so
  // both paths are traceable even where they cross.
  const shift = { yes: -8, no: 8, approve: -8, reject: 8 }[route] ?? 0;
  const middle = (sy + ty) / 2 + (ty - sy > 40 ? shift : 0);
  const clear = (points) =>
    points.every(([x, y], i) => {
      if (!i) return true;
      const [px, py] = points[i - 1];
      return !cards.some(
        ({ x: left, y: top }) =>
          Math.max(x, px) > left - 10 &&
          Math.min(x, px) < left + width + 10 &&
          Math.max(y, py) > top - 14 &&
          Math.min(y, py) < top + height + 14,
      );
    });
  const direct = [
    [sx, sy],
    [sx, middle],
    [tx, middle],
    [tx, ty],
  ];
  if (
    ty > sy &&
    clear([
      [sx, sy + 10],
      [sx, middle],
      [tx, middle],
      [tx, ty - 10],
    ])
  )
    return direct;

  const lanes = new Set([(sx + tx) / 2]);
  for (const { x } of cards) {
    lanes.add(x + width + 26);
    lanes.add(x - 26);
  }
  const distance = (x) => Math.abs(x - sx) + Math.abs(x - tx);
  const exit = sy + 18;
  const entry = ty - 18;
  for (const x of [...lanes].sort((a, b) => distance(a) - distance(b))) {
    const turns = [
      [sx, exit],
      [x, exit],
      [x, entry],
      [tx, entry],
    ];
    if (clear(turns)) return [[sx, sy], ...turns, [tx, ty]];
  }
  return direct;
}

function Route({
  id,
  sourceX,
  sourceY,
  sourceHandleId,
  targetX,
  targetY,
  data,
  markerEnd,
  style,
}) {
  const points = waypoints(
    sourceX,
    sourceY,
    targetX,
    targetY,
    data,
    sourceHandleId,
  );
  let path = "M" + points[0];
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i];
    function toward([a, b]) {
      const radius = Math.min(9, Math.hypot(a - x, b - y) / 2);
      return [x + Math.sign(a - x) * radius, y + Math.sign(b - y) * radius];
    }
    path += ` L${toward(points[i - 1])} Q${points[i]} ${toward(points[i + 1])}`;
  }
  return (
    <BaseEdge
      id={id}
      path={path + " L" + points.at(-1)}
      markerEnd={markerEnd}
      style={style}
      interactionWidth={0}
    />
  );
}

const nodeTypes = { stage: Stage };
const edgeTypes = { route: Route };

function reveal(flow, pane, { x, y }) {
  if (!pane?.clientWidth || !pane.clientHeight) return;
  const view = flow.getViewport();
  const left = x * view.zoom + view.x;
  const top = y * view.zoom + view.y;
  const dx =
    Math.max(0, 12 - left) ||
    Math.min(0, pane.clientWidth - 12 - left - width * view.zoom);
  const dy =
    Math.max(0, 18 - top) ||
    Math.min(0, pane.clientHeight - 64 - top - height * view.zoom);
  if (dx || dy) flow.setViewport({ ...view, x: view.x + dx, y: view.y + dy });
}

export default function DesignerCanvas({
  graphOpen,
  draft,
  selected,
  onSelect,
  onMove,
  onConnect,
  onAdd,
}) {
  const pane = useRef(null);
  const [flow, setFlow] = useState(null);
  const [drag, setDrag] = useState(null);
  // On long drafts, start at a readable scale. Fit remains a full overview.
  const [startClose] = useState(() => draft.nodes.length >= 8 && !!selected);
  const positioned = useRef(false);

  // A hidden phone canvas has no dimensions. Retry the selection when
  // Graph opens, leaving manual pan and zoom alone between selections.
  const active = draft.nodes.find((node) => node.id === selected);
  const x = active?.x;
  const y = active?.y;
  useEffect(() => {
    const canvas = pane.current;
    if (!flow || x == null || y == null || !canvas?.clientWidth) return;
    if (startClose && !positioned.current) {
      positioned.current = true;
      flow.setViewport({
        zoom: 1,
        x: (canvas.clientWidth - width) / 2 - x,
        y: 40 - y,
      });
    } else reveal(flow, canvas, { x, y });
  }, [flow, selected, x, y, graphOpen, startClose]);

  function changeNodes(changes) {
    for (const change of changes) {
      if (change.type === "select" && change.selected) onSelect(change.id);
      if (change.type !== "position" || !change.position) continue;
      if (change.dragging) setDrag(change);
      else {
        setDrag(null);
        onMove(
          change.id,
          Math.round(change.position.x),
          Math.round(change.position.y),
        );
      }
    }
  }

  function drop(event) {
    const type = event.dataTransfer.getData(mime);
    if (!flow || !Object.hasOwn(routes, type)) return;
    event.preventDefault();
    const point = flow.screenToFlowPosition({
      x: event.clientX,
      y: event.clientY,
    });
    onAdd(type, {
      x: Math.round(point.x - width / 2),
      y: Math.round(point.y - height / 2),
    });
  }

  const nodes = draft.nodes.map((node) => ({
    id: node.id,
    type: "stage",
    data: node,
    width,
    height,
    // Preserve measured handles across controlled updates to fixed-size cards.
    measured: { width, height },
    position: drag?.id === node.id ? drag.position : { x: node.x, y: node.y },
    selected: selected === node.id,
    ariaLabel: [node.label, node.type, node.model].filter(Boolean).join(", "),
    ariaRole: "button",
    domAttributes: { "aria-pressed": selected === node.id },
  }));
  const cards = nodes.map((node) => node.position);
  // Incomplete imports can reference absent ports. Keep those links in
  // the draft for the inspector without drawing them on a different port.
  const types = new Map(draft.nodes.map(({ id, type }) => [id, type]));
  const edges = draft.edges
    .filter(
      ({ source, target, route }) =>
        types.has(target) &&
        types.get(target) !== "start" &&
        routes[types.get(source)]?.includes(route),
    )
    .map(({ id, source, target, route }) => ({
      id,
      source,
      target,
      sourceHandle: route,
      type: "route",
      data: cards,
      selectable: false,
      style: {
        stroke: colors[route],
        strokeWidth: 2,
        strokeDasharray: route === "changes" ? "6 4" : undefined,
      },
      markerEnd: { type: MarkerType.ArrowClosed, color: colors[route] },
    }));

  return (
    <ReactFlow
      ref={pane}
      className="designer-canvas"
      aria-label="Workflow canvas"
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      onInit={setFlow}
      onNodesChange={changeNodes}
      onConnect={({ source, target, sourceHandle }) =>
        onConnect(source, target, sourceHandle)
      }
      onDrop={drop}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes(mime)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
      }}
      onFocusCapture={({ target }) => {
        if (!flow || !target.matches(".react-flow__node:focus-visible")) return;
        const node = flow.getNode(target.dataset.id);
        if (node) reveal(flow, pane.current, node.position);
      }}
      autoPanOnNodeFocus={false}
      edgesFocusable={false}
      deleteKeyCode={null}
      selectionKeyCode={null}
      multiSelectionKeyCode={null}
      ariaLabelConfig={{
        "node.a11yDescription.default":
          "Press Enter or Space to select, then use arrow keys to move.",
      }}
      minZoom={0.001}
      maxZoom={2}
      fitView={!startClose}
      fitViewOptions={fit}
    >
      <Background gap={20} size={1.2} color="var(--line)" />
      <Controls
        orientation="horizontal"
        showInteractive={false}
        fitViewOptions={fit}
      >
        <ControlButton
          className="designer-focus"
          title="Focus selected step"
          aria-label="Focus selected step"
          disabled={!active || !flow}
          onClick={() =>
            flow.setViewport({
              zoom: 1,
              x: (pane.current.clientWidth - width) / 2 - x,
              y: (pane.current.clientHeight - height) / 2 - y,
            })
          }
        >
          <LocateFixed />
          Focus
        </ControlButton>
      </Controls>
    </ReactFlow>
  );
}
