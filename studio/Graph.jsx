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
const compactGraphLimit = 7;
const cardWidth = 218;
const cardHeight = 68;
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
  const process = steps.some((s) => s.turn);
  const delegated = steps.some((s) => s.parentId || s.turn);
  const continuations = new Set(
    steps.filter((s) => s.continuationId).map((s) => s.id),
  );
  const key = JSON.stringify([steps.map((s) => s.id), pairs, delegated]);
  useEffect(() => {
    let cancelled = false;
    const [ids, edges, isDelegation] = JSON.parse(key);
    // T3 delegations are a single parent with ordered siblings. ELK may
    // reorder equivalent branches, so lay these out in step-list order.
    if (
      isDelegation &&
      ids
        .slice(1)
        .every((id, i) => edges[i]?.[0] === ids[0] && edges[i]?.[1] === id)
    ) {
      const center = (ids.length - 2) / 2;
      const positions = new Map(
        ids.map((id, i) => [
          id,
          {
            x: (i ? i - 1 : center) * (cardWidth + 30),
            y: i ? cardHeight + 52 : 0,
          },
        ]),
      );
      setLayout({ key, positions, center });
      return;
    }
    elk
      .layout({
        id: "root",
        layoutOptions: {
          "elk.algorithm": "layered",
          "elk.direction": "DOWN",
          "elk.layered.spacing.nodeNodeBetweenLayers": "38",
          "elk.spacing.nodeNode": "30",
        },
        children: ids.map((id) => ({
          id,
          width: cardWidth,
          height: cardHeight,
        })),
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
          frame = requestAnimationFrame(() => {
            const { width, height } = contentRect;
            if (process && layout.positions.has(active)) {
              const pos = layout.positions.get(active);
              const points = [...layout.positions.values()];
              const w = Math.max(...points.map((p) => p.x)) + cardWidth;
              const h = Math.max(...points.map((p) => p.y)) + cardHeight;
              const zoom = Math.max(
                0.78,
                Math.min(1.05, (width - 32) / w, (height - 76) / h),
              );
              const offset = (size, extent, center) =>
                size >= extent * zoom
                  ? (size - extent * zoom) / 2
                  : Math.min(
                      12,
                      Math.max(
                        size - 12 - extent * zoom,
                        size / 2 - center * zoom,
                      ),
                    );
              flow.setViewport({
                zoom,
                x: offset(width, w, pos.x + cardWidth / 2),
                y: offset(height - 48, h, pos.y + cardHeight / 2),
              });
              return;
            }
            if (layout.center !== undefined) {
              const pitch = cardWidth + 30;
              const stackHeight = 2 * cardHeight + 52;
              const zoom = Math.min(
                1.1,
                Math.max(0.08, (height - 72) / stackHeight),
                Math.max(
                  0.75,
                  (width - 32) / (2 * layout.center * pitch + cardWidth),
                ),
              );
              // On phones align with one whole child instead of two half cards.
              const focus =
                width < (pitch + cardWidth) * zoom
                  ? Math.floor(layout.center)
                  : layout.center;
              const x = width / 2 - (focus * pitch + cardWidth / 2) * zoom;
              const parentX = layout.center * pitch * zoom;
              flow.setViewport({
                x: Math.max(
                  12 - parentX,
                  Math.min(x, width - 12 - parentX - cardWidth * zoom),
                ),
                y: (height - 48 - stackHeight * zoom) / 2,
                zoom,
              });
              return;
            }
            flow.fitView({
              padding: { x: "16px", top: "12px", bottom: "60px" },
              maxZoom: 1.1,
              // Fit compact runs on narrow screens and keep larger runs readable.
              minZoom: layout.positions.size > compactGraphLimit ? 0.75 : 0.08,
            });
          });
      });
      observer.observe(pane.current);
      return () => {
        observer.disconnect();
        cancelAnimationFrame(frame);
      };
    }
  }, [flow, layout, key, process, process ? active : null]);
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
    const feedback = !delegated && /fix|fallback|retry|revision/i.test(target);
    const color = continuations.has(target)
      ? "#365de8"
      : feedback
        ? "#af6725"
        : "#8595b0";
    return {
      id: "e" + i,
      source,
      target,
      type: "smoothstep",
      style: {
        stroke: color,
        strokeWidth: continuations.has(target) ? 2.6 : 1.6,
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
