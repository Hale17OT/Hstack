import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || "msedge",
});
const base = "http://127.0.0.1:" + (process.env.PORT || 4317);

async function checkDesigner(width) {
  const mobile = width === 390;
  const page = await browser.newPage({
    viewport: { width, height: mobile ? 844 : 800 },
    isMobile: mobile,
    hasTouch: mobile,
  });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));

  const designer = page.locator(".designer-host");
  const library = designer.getByRole("region", { name: "Step library" });
  const inspector = designer.getByRole("region", { name: "Step inspector" });
  const button = (name, scope = designer) =>
    scope.getByRole("button", { name, exact: typeof name === "string" });
  const activate = (control) => (mobile ? control.tap() : control.click());
  const pane = async (name) => {
    if (mobile) await activate(button(name));
  };
  const workflowName = designer.getByRole("textbox", { name: "Workflow name" });
  const selected = inspector.getByLabel("Selected step");
  const field = (name) => inspector.getByRole("textbox", { name, exact: true });
  const combo = (name) =>
    inspector.getByRole("combobox", { name, exact: true });
  const status = designer.getByRole("status");
  const agentName = "Verify implementation";
  const endName = "Verification complete";
  const savedName = "Designer check " + width;
  const assignment = "Review the implementation and record the outcome.";
  const noOverflow = () =>
    expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBe(width);

  async function checkSelectedCard() {
    if (!mobile) return;
    await pane("Graph");
    const canvas = designer.locator(".designer-canvas");
    const card = canvas.locator(".react-flow__node.selected");
    await expect
      .poll(
        async () => {
          const box = await canvas.boundingBox();
          const node = await card.boundingBox();
          return (
            !!node &&
            node.x >= box.x &&
            node.y >= box.y &&
            node.x + node.width <= box.x + box.width &&
            node.y + node.height <= box.y + box.height
          );
        },
        {
          message:
            "The selected card must fit inside Graph after switching panels",
        },
      )
      .toBe(true);
    await pane("Inspect");
  }

  async function addStep(type, name) {
    await pane("Library");
    await noOverflow();
    await activate(button(type, library));
    await expect(inspector.getByText(type + " properties")).toBeVisible();
    await field("Step name").fill(name);
    return selected.inputValue();
  }

  async function connect(target, label) {
    const destination = combo("Connect next to");
    if (mobile) {
      await destination.selectOption(target);
    } else {
      // Both targets are the first available destination in this draft.
      await destination.press("ArrowDown");
    }
    await expect(button(/^Next →/, inspector)).toContainText(label);
  }

  async function exportedFile() {
    const pending = page.waitForEvent("download");
    await activate(button("Export"));
    return readFile(await (await pending).path());
  }

  async function importFile(name, buffer) {
    const pending = page.waitForEvent("filechooser");
    await activate(button("Import"));
    await (
      await pending
    ).setFiles({ name, mimeType: "application/json", buffer });
  }

  try {
    await page.goto(base + "/?demo");
    await activate(button("Designer", page));
    await expect(
      designer.getByRole("heading", { name: "Workflow Designer" }),
    ).toBeVisible();
    await noOverflow();
    await workflowName.fill(savedName);

    const agentId = await addStep("Agent", agentName);
    await field("Assignment").fill("");
    await activate(button(mobile ? /^Checks \(/ : / issues$/));
    const missingAssignment = button(/Choose or enter the step's assignment\./);
    await expect(missingAssignment).toBeVisible();
    await noOverflow();
    await activate(missingAssignment);
    await expect(field("Step name")).toHaveValue(agentName);
    await checkSelectedCard();
    await field("Assignment").fill(assignment);
    await combo("Model").fill("gpt-6.2-sol");
    await field("Account").fill("auto");
    await combo("Effort").selectOption("high");
    const endId = await addStep("End", endName);
    await checkSelectedCard();
    await noOverflow();

    if (mobile) {
      await selected.selectOption({ label: "1 · Start" });
      await checkSelectedCard();
    } else {
      const start = button("Start, start");
      await start.press("Enter");
      await expect(start).toHaveAttribute("aria-pressed", "true");
    }
    await expect(field("Step name")).toHaveValue("Start");
    await connect(agentId, agentName);
    await activate(button(/^Next →/, inspector));
    await expect(field("Assignment")).toHaveValue(assignment);
    await connect(endId, endName);
    await activate(button("Checks passed"));
    await expect(
      designer.getByText(/^All structural checks passed/),
    ).toBeVisible();
    await activate(button("Close checks"));

    await activate(button("Save"));
    await expect(status).toHaveText("Saved locally");
    await activate(button("History", page));
    await page.goBack();
    await expect(workflowName).toHaveValue(savedName);
    await page.goForward();
    await expect(button("History", page)).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await page.goBack();
    await expect(workflowName).toHaveValue(savedName);
    await page.reload();
    await pane("Library");
    await activate(button(savedName, library));
    await expect(workflowName).toHaveValue(savedName);
    await expect(status).toHaveText("Saved locally");
    await pane("Inspect");
    await selected.selectOption(agentId);
    await expect(field("Assignment")).toHaveValue(assignment);
    await expect(button(/^Next →/, inspector)).toContainText(endName);
    const savedFile = await exportedFile();
    const savedDraft = JSON.parse(savedFile);
    assert.deepEqual(
      savedDraft.edges.map(({ source, target, route }) => [
        source,
        target,
        route,
      ]),
      [
        [savedDraft.nodes[0].id, agentId, "next"],
        [agentId, endId, "next"],
      ],
    );

    await pane("Library");
    await activate(button("Task Delivery", library));
    await expect(workflowName).toHaveValue("Task Delivery");
    await expect(status).toHaveText("Template copy");
    const firstCard = designer.locator(".react-flow__node.selected");
    await expect
      .poll(async () => (await firstCard.boundingBox())?.width)
      .toBeGreaterThan(160);
    await activate(button("Focus selected step"));
    await expect(firstCard).toBeInViewport({ ratio: 1 });
    await expect(button("Checks passed")).toBeVisible();
    await noOverflow();

    await importFile("saved.hstack.json", savedFile);
    await expect(workflowName).toHaveValue(savedName);
    await expect(status).toHaveText("Imported copy");
    assert.deepEqual(JSON.parse(await exportedFile()), savedDraft);
    await importFile("invalid.hstack.json", Buffer.from("{"));
    await expect(designer.getByRole("alert")).toContainText("malformed JSON");
    await expect(workflowName).toHaveValue(savedName);
    await expect(status).toHaveText("Imported copy");
    assert.deepEqual(JSON.parse(await exportedFile()), savedDraft);
    await noOverflow();
    assert.deepEqual(errors, []);
    console.log(
      "Designer passed at " + width + "px" + (mobile ? " (touch)" : ""),
    );
  } finally {
    await page.close();
  }
}

try {
  const widths = [1280, 390];
  const results = await Promise.allSettled(widths.map(checkDesigner));
  for (const [index, result] of results.entries()) {
    if (result.status === "rejected") {
      console.error(
        "Designer failed at " + widths[index] + "px",
        result.reason.stack || result.reason,
      );
      process.exitCode = 1;
    }
  }
} finally {
  await browser.close();
}
