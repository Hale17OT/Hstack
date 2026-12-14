import test from "node:test";
import assert from "node:assert/strict";
import { at, milestones } from "./timeline.js";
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
