import { cardHeight, cardWidth } from "./graphModel.js";

const pitch = cardWidth + 30;
export function fanout(ids) {
  const center = (ids.length - 2) / 2;
  return ids.map((id, i) => ({
    id,
    x: (i ? i - 1 : center) * pitch,
    y: i ? cardHeight + 52 : 0,
    height: cardHeight,
  }));
}

export function bounds(nodes) {
  const left = Math.min(...nodes.map((n) => n.x));
  const top = Math.min(...nodes.map((n) => n.y));
  return {
    left,
    top,
    width: Math.max(...nodes.map((n) => n.x)) - left + cardWidth,
    height: Math.max(...nodes.map((n) => n.y + n.height)) - top,
  };
}

// Manual Fit uses the same geometry as initial positioning without the
// readability floor. This also works before React Flow measures its nodes.
export function viewport(layout, width, height, fit = false) {
  const box = layout.bounds;
  const usable = height - 48;
  const readable =
    !fit &&
    (layout.nodes.length > 7 ||
      layout.fan ||
      layout.process ||
      layout.expanded);
  const zoom = Math.max(
    readable ? 0.75 : 0.01,
    Math.min(1.1, (width - 32) / box.width, (usable - 24) / box.height),
  );
  let x = (width - box.width * zoom) / 2 - box.left * zoom;
  let y = (usable - box.height * zoom) / 2 - box.top * zoom;
  if (!fit && layout.fan && width < (pitch + cardWidth) * zoom) {
    // On phones align with one whole child instead of two half cards.
    const root = layout.nodes[0].x;
    const child = Math.floor(root / pitch) * pitch;
    x = Math.max(
      12 - root * zoom,
      Math.min(
        width / 2 - (child + cardWidth / 2) * zoom,
        width - 12 - (root + cardWidth) * zoom,
      ),
    );
  }
  if (!fit && box.height * zoom > usable) y = 12 - box.top * zoom;
  return { x, y, zoom };
}

export function follow(view, node, width, height) {
  const { zoom } = view;
  const pan = (offset, start, size, extent) => {
    const first = offset + start * zoom;
    const last = first + size * zoom;
    return first >= 8 && last <= extent - 8
      ? offset
      : extent / 2 - (start + size / 2) * zoom;
  };
  return {
    zoom,
    x: pan(view.x, node.x, cardWidth, width),
    y: pan(view.y, node.y, node.height, height - 48),
  };
}
