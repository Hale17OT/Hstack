import test from "node:test";
import assert from "node:assert/strict";
import {
  addStep,
  blank,
  connectSteps,
  importDraft,
  maxBytes,
} from "./drafts.js";
import { templates, validateDraft } from "./workflow.js";

test("palette additions and explicit connections leave the previous draft intact", () => {
  const initial = blank();
  const draft = addStep(initial, "end", "start");
  const end = draft.nodes[1];
  const next = connectSteps(draft, "start", end.id, "next");
  assert.deepEqual(validateDraft(next), []);
  assert.equal(initial.nodes.length, 1);
  assert.equal(draft.edges.length, 0);
  assert.throws(
    () => connectSteps(next, "start", end.id, "next"),
    /already connected/,
  );
  assert.throws(
    () => connectSteps(next, "start", "start", "next"),
    /different/,
  );
  assert.deepEqual(importDraft(JSON.stringify(next)), next);
});

test("designer rejects connections that the inspector cannot edit", () => {
  const copy = structuredClone(templates[0]);
  for (const field of ["route", "target", "source"]) {
    const edge = { ...copy.edges[0], [field]: "unknown" };
    assert.throws(
      () => importDraft(JSON.stringify({ ...copy, edges: [edge] })),
      /endpoint or route/,
    );
  }
  assert.throws(() => importDraft("é".repeat(maxBytes / 2 + 1)), /1 MB/);
});
