import React, { useEffect, useState } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  Handle,
  Position,
  MarkerType,
} from "@xyflow/react";
import ELK from "elkjs/lib/elk.bundled.js";
import { links } from "./timeline";
import { Mark, modelName } from "./ui";
const elk = new ELK();
function Card({ data: { step, pick, active } }) {
  return (
    <button
      className={"node nopan " + (active ? "chosen" : "")}
      onClick={() => pick(step.id)}
    >
      <Handle type="target" position={Position.Top} />
      <Mark state={step.status} />
      <span>
        <strong>{step.label}</strong>
        <small>
          {modelName(step)} · {step.status}
        </small>
      </span>
      <Handle type="source" position={Position.Bottom} />
    </button>
  );
}
const nodeTypes = { stage: Card };
export default function Graph({ steps, pick, active }) {
  const [layout, setLayout] = useState(null);
  const pane = React.useRef(null);
  const [flow, setFlow] = useState(null);
  const pairs = links(steps);
  const key = JSON.stringify([steps.map((s) => s.id), pairs]);
  useEffect(() => {
    let cancelled = false;
    const [ids, edges] = JSON.parse(key);
    elk
      .layout({
        id: "root",
        layoutOptions: {
          "elk.algorithm": "layered",
          "elk.direction": "DOWN",
          "elk.layered.spacing.nodeNodeBetweenLayers": "38",
          "elk.spacing.nodeNode": "30",
        },
        children: ids.map((id) => ({ id, width: 218, height: 68 })),
        edges: edges.map(([a, b], i) => ({
          id: "edge" + i,
          sources: [a],
          targets: [b],
        })),
      })
      .then((result) => {
        if (!cancelled)
          setLayout({
            key,
            positions: new Map(
              result.children.map(({ id, x, y }) => [id, { x, y }]),
            ),
          });
      })
      .catch(() => {
        if (!cancelled) setLayout({ key, error: true });
      });
    return () => {
      cancelled = true;
    };
  }, [key]);
  useEffect(() => {
    if (flow && layout?.key === key && !layout.error) {
      let frame;
      const observer = new ResizeObserver(([{ contentRect }]) => {
        cancelAnimationFrame(frame);
        if (contentRect.width && contentRect.height)
          frame = requestAnimationFrame(() =>
            flow.fitView({
              padding: { x: "16px", top: "12px", bottom: "60px" },
              maxZoom: 1.1,
              minZoom: 0.55,
            }),
          );
      });
      observer.observe(pane.current);
      return () => {
        observer.disconnect();
        cancelAnimationFrame(frame);
      };
    }
  }, [flow, layout, key]);
  if (layout?.error)
    return <p>Layout unavailable. Use the step list to inspect this run.</p>;
  const nodes = steps.map((step) => ({
    id: step.id,
    type: "stage",
    position: layout?.positions?.get(step.id) || { x: 0, y: 0 },
    hidden: !layout?.positions?.has(step.id),
    data: { step, pick, active: active === step.id },
  }));
  const edges = pairs.map(([source, target], i) => {
    const feedback = /fix|fallback|retry|revision/i.test(target);
    const color = feedback ? "#af6725" : "#8595b0";
    return {
      id: "e" + i,
      source,
      target,
      type: "smoothstep",
      style: {
        stroke: color,
        strokeWidth: 1.6,
        strokeDasharray: feedback ? "5 4" : undefined,
      },
      markerEnd: { type: MarkerType.ArrowClosed, color },
    };
  });
  return (
    <ReactFlow
      ref={pane}
      edgesFocusable={false}
      nodes={nodes}
      edges={edges}
      onInit={setFlow}
      nodeTypes={nodeTypes}
      nodesDraggable={false}
      nodesConnectable={false}
      elementsSelectable={false}
      minZoom={0.08}
      maxZoom={2}
    >
      <Background gap={19} size={1.15} color="#c6cfdd" />
      <Controls orientation="horizontal" showInteractive={false} />
    </ReactFlow>
  );
}
