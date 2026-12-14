import test from "node:test";
import assert from "node:assert/strict";
import { at, milestones, links } from "./timeline.js";
test("replay preserves recorded parentage even for sequential siblings", () => {
  const steps = [
    { id: "owner", start: "2026-01-01T00:00Z" },
    {
      id: "one",
      assignment: { name: "UI review" },
      parentId: "owner",
      start: "2026-01-01T00:01Z",
      end: "2026-01-01T00:02Z",
    },
    {
      id: "two",
      parentId: "owner",
      start: "2026-01-01T00:03Z",
      end: "2026-01-01T00:04Z",
    },
  ];
  assert.equal(at(milestones({ steps }), 2)[1].assignment.name, "UI review");
  assert.deepEqual(links(at(milestones({ steps }), 4)), [
    ["owner", "one"],
    ["owner", "two"],
  ]);
});
test("missing end times recover stored status only at the last frame", () => {
  const steps = [
    {
      id: "a",
      start: "2026-01-01T00:00Z",
      status: "failed",
      summary: "Stopped",
    },
    { id: "b", start: "2026-01-01T00:01Z", status: "running" },
  ];
  const events = milestones({ steps });
  assert.equal(at(events, 1)[0].status, "running");
  assert.equal(at(events, 1)[0].summary, undefined);
  assert.deepEqual(at(events, events.length), steps);
});
