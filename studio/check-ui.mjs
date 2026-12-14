import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
const base = "http://127.0.0.1:" + (process.env.PORT || 4317);
function allNodesFit(page) {
  return page.locator(".node").evaluateAll(
    (nodes) =>
      nodes.length > 0 &&
      nodes.every((node) => {
        const box = node.getBoundingClientRect();
        const pane = node.closest(".react-flow").getBoundingClientRect();
        return (
          box.width > 0 &&
          box.left >= pane.left &&
          box.right <= pane.right &&
          box.top >= pane.top &&
          box.bottom <= pane.bottom
        );
      }),
  );
}
try {
  for (const width of [1280, 390]) {
    const page = await browser.newPage({
      viewport: { width, height: width === 390 ? 844 : 800 },
    });
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("request", (r) => {
      if (/\/(events|usage)(?:\?|$)/.test(r.url()))
        errors.push("Sample accessed live data");
    });
    await page.goto(base + "/?demo");
    const click = (name) =>
      page.getByRole("button", { name, exact: true }).click({ timeout: 5000 });
    async function revealGraph(count) {
      await expect(page.locator(".node")).toHaveCount(count);
      // Let layout finish behind Steps before revealing the canvas.
      await page.waitForTimeout(400);
      await click("Graph");
      await expect.poll(() => allNodesFit(page)).toBe(true);
    }
    if (width === 390) {
      await revealGraph(7);
      await click("Steps");
      await page.getByLabel("Run", { exact: true }).selectOption({ index: 2 });
      await revealGraph(4);
      await click("Steps");
      await page.getByLabel("Run", { exact: true }).selectOption({ index: 0 });
      await revealGraph(7);
    }
    await expect(page.locator(".node")).toHaveCount(7);
    await expect(page.locator(".react-flow__edge")).toHaveCount(7);
    await page.waitForTimeout(400);
    await page.screenshot({ path: "dist/canvas-" + width + ".png" });
    if (width === 1280) {
      const slider = page.getByRole("slider");
      await slider.press("Home");
      for (let i = 1; i < 7; i++) await slider.press("ArrowRight");
      await expect(page.locator("footer")).toContainText("7/14");
      await expect(page.locator(".react-flow__edge-path")).toHaveCount(4);
      for (const path of await page.locator(".react-flow__edge-path").all())
        await expect(path).toHaveCSS("stroke-dasharray", "none");
      await click("Latest");
      await expect(page.locator(".node")).toHaveCount(7);
    }
    await page
      .locator(".node")
      .filter({ hasText: "Independent Review" })
      .click({ timeout: 5000 });
    await expect(page.locator(".inspector")).toContainText("Keyboard focus");
    await click("Replay from here");
    await click("Pause replay");
    await expect(page.locator("footer")).toContainText("9/14");
    await expect(page.locator(".inspector")).not.toContainText(
      "Keyboard focus",
    );
    await expect(page.locator(".node")).toHaveCount(5);
    await expect(page.locator(".graph-card.moving")).toHaveCount(0);
    await click("Timeline");
    await expect(page.locator(".timeline-scroll")).toContainText(
      "Independent Review",
    );
    await expect(page.locator(".timeline-scroll")).not.toContainText(
      "Fix Focus Return",
    );
    await click("Latest");
    await expect(page.locator(".timeline-scroll")).toContainText(
      "Fix Focus Return",
    );
    await page.screenshot({ path: "dist/timeline-" + width + ".png" });
    await click("Stages");
    await expect(page.locator(".hint")).toContainText("Inferred stages");
    const planning = page.getByRole("button", {
      name: /^Expand stage Planning/,
    });
    await planning.press("Enter");
    await expect(page.locator(".nested-step")).toHaveCount(3);
    await page.screenshot({ path: "dist/stages-" + width + ".png" });
    await click("Execution");
    await click("Focus");
    await expect(page.locator(".focus-toggle")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await click("Focus");
    await click("Previous event");
    await expect(page.locator("footer")).toContainText("13/14");
    await click("Latest");
    await click("Play replay");
    await expect(page.locator("footer")).toContainText("2/14");
    await click("Pause replay");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.getByRole("slider").press("Home");
    await click("Next event");
    await click("Play replay");
    await expect(
      page.locator(".react-flow__edge.moving path").first(),
    ).toHaveCSS("animation-name", "none");
    await click("Pause replay");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await click("Overview");
    await page.getByRole("textbox").fill("Atlas");
    await expect(page.locator(".row")).toHaveCount(1);
    await page.locator(".row").click();
    await page.locator(".step").filter({ hasText: "Vote Opus R1" }).click();
    await expect(page.locator(".inspector")).toContainText(
      "Changes requested R1",
    );
    await click("Usage");
    await expect(page.locator("section")).toContainText("64%");
    await click("History");
    await page.getByRole("textbox").fill("");
    const source = page.getByLabel("Source", { exact: true });
    const group = page.getByLabel("Group by");
    await source.selectOption("skill");
    await group.selectOption("project");
    await expect(page.locator(".group")).toContainText("Billing");
    await expect(page.locator(".row")).toContainText("inferred");
    await page.locator(".row").click();
    await expect(page.locator(".node")).toHaveCount(10);
    if (width === 1280) await expect(page.locator(".graph-map")).toBeVisible();
    await page
      .getByRole("button", { name: "Collapse branch Start #1" })
      .click();
    await expect(page.locator(".node")).toHaveCount(8);
    await page.getByRole("button", { name: "Expand branch Start #1" }).click();
    await expect(page.locator(".node")).toHaveCount(10);
    await expect(
      page.getByRole("button", { name: "Collapse branch Independent Review" }),
    ).toHaveCount(0);
    const slider = page.getByRole("slider");
    await slider.press("Home");
    for (let i = 1; i < 10; i++) await slider.press("ArrowRight");
    await expect(page.locator(".node")).toHaveCount(5);
    await page.waitForTimeout(400);
    const transform = () =>
      page
        .locator(".react-flow__viewport")
        .evaluate((el) => el.style.transform);
    await page.locator(".react-flow__controls-zoomin").click();
    await page.waitForTimeout(400);
    const manual = await transform();
    await click("Next event");
    await expect(page.locator(".node")).toHaveCount(6);
    await page.waitForTimeout(400);
    expect(await transform()).toBe(manual);
    await click("Latest");
    await expect(page.locator(".node")).toHaveCount(10);
    await page.waitForTimeout(350);
    const firstFold = page.getByRole("button", {
      name: "Collapse branch Start #1",
    });
    await page.keyboard.press("Tab");
    await firstFold.focus();
    const controls = page.locator(".graph-card button");
    const order = await page.locator(".node").evaluateAll((nodes) =>
      nodes.map((n) => {
        const { x, y } = n.getBoundingClientRect();
        return [y, x];
      }),
    );
    expect(order).toEqual(
      [...order].sort((a, b) => a[0] - b[0] || a[1] - b[1]),
    );
    for (let i = 1; i < (await controls.count()); i++) {
      if (i > 1) await page.keyboard.press("Tab");
      const control = controls.nth(i);
      await expect(control).toBeFocused();
      await expect
        .poll(() =>
          control.evaluate((el) => {
            const pane = el.closest(".react-flow");
            const renderer = pane.querySelector(".react-flow__renderer");
            const box = el.getBoundingClientRect();
            const bounds = pane.getBoundingClientRect();
            const map = pane
              .querySelector(".graph-map")
              ?.getBoundingClientRect();
            const bottom =
              map?.width && box.right > map.left ? map.top : bounds.bottom - 64;
            return (
              renderer.scrollTop === 0 &&
              renderer.scrollLeft === 0 &&
              box.top >= bounds.top + 5 &&
              box.bottom <= bottom - 5 &&
              box.left >= bounds.left + 5 &&
              box.right <= bounds.right - 5
            );
          }),
        )
        .toBe(true);
    }
    await expect(controls.last()).toContainText("Follow Up #5");
    expect(
      await page.locator(".react-flow__attribution a").evaluate((el) => {
        const rect = el.getBoundingClientRect();
        return (
          rect.top >=
            el.closest(".react-flow").getBoundingClientRect().bottom &&
          rect.bottom <= el.closest(".graph").getBoundingClientRect().bottom
        );
      }),
    ).toBe(true);
    await page.screenshot({ path: "dist/focus-" + width + ".png" });
    await click("Fit view");
    await expect.poll(() => allNodesFit(page)).toBe(true);
    const fitView = await transform();
    await firstFold.press("Enter");
    await expect(page.locator(".node")).toHaveCount(8);
    await page.waitForTimeout(350);
    expect(await transform()).toBe(fitView);
    await slider.press("Home");
    await slider.press("ArrowRight");
    await slider.press("ArrowRight");
    await click("Timeline");
    await expect(page.locator(".insights-lane")).toHaveCount(3);
    const marker = page
      .locator(".insights-bar[data-point=true] span")
      .filter({ hasText: "API Implementation" });
    await expect(marker).toBeVisible();
    await page.screenshot({ path: "dist/cursor-" + width + ".png" });
    await click("Execution");
    for (let i = 3; i < 6; i++) await click("Next event");
    await expect(page.locator("footer")).toContainText("6/20");
    await click("Fit view");
    await expect.poll(() => allNodesFit(page)).toBe(true);
    for (let i = 6; i < 18; i++) await click("Next event");
    await expect(page.locator(".node")).toHaveCount(9);
    await expect.poll(() => allNodesFit(page)).toBe(true);
    await click("History");
    await group.selectOption("threadId");
    await source.selectOption("delegation");
    await expect(page.locator(".group")).toContainText("Thread demo-Billing1");
    await expect(page.locator(".group")).toHaveCSS("text-transform", "none");
    await expect(page.locator(".row")).toContainText(
      "1 failed · 1 interrupted",
    );
    await page.screenshot({ path: "dist/history-" + width + ".png" });
    await expect(page.locator(".row")).toContainText("3 recorded steps");
    await page.locator(".row").click();
    await expect(page.locator("footer")).toContainText("Latest · 6/6");
    await expect(page.locator(".graph")).toBeVisible();
    await expect(page.locator(".node")).toHaveCount(3);
    await expect(page.locator(".react-flow__edge")).toHaveCount(2);
    await page.getByRole("slider").press("Home");
    await expect(page.locator("footer")).toContainText("1/6");
    const runStatus = page.locator(".bar .run-status");
    await expect(runStatus).toHaveText("running");
    await click("Next event");
    await click("Next event");
    await expect(runStatus).toContainText("1 failed");
    await expect(runStatus).not.toContainText("interrupted");
    await click("Latest");
    await expect(runStatus).toContainText("completed");
    await expect(runStatus).toContainText("1 failed · 1 interrupted");
    await expect(page.locator(".node")).toHaveCount(3);
    await expect(page.locator(".react-flow__edge")).toHaveCount(2);
    await click("History");
    await source.selectOption("workflow");
    await group.selectOption("");
    await page.locator(".row").last().click();
    await expect(page.locator("footer")).toContainText("Latest · 8/8");
    await expect(page.locator(".node")).toHaveCount(4);
    const download = page.waitForEvent("download");
    await click("Export full run as HTML");
    assert.match(
      await readFile(await (await download).path(), "utf8"),
      /Export failed/,
    );
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      width,
    );
    assert.deepEqual(errors, []);
    await page.close();
    console.log("Passed at " + width + "px");
  }

  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
  });
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  const threadUrl = "t3code://threads/test/child-AbC";
  const start = "2026-11-14T10:00:00Z";
  const end = "2026-11-14T10:05:00Z";
  const parent = {
    id: "parent",
    label: "Parent agent",
    start,
    end,
    status: "completed",
  };
  const large = {
    id: "large",
    title: "Large delegation",
    workflow: "delegation",
    source: "delegation",
    threadId: "thread-LiveAbCd",
    status: "completed",
    start,
    end,
    steps: [
      parent,
      ...Array.from({ length: 18 }, (_, index) => ({
        id: "child-" + index,
        parentId: "parent",
        label:
          index === 0 ? "UI implementation #1" : "Child agent " + (index + 1),
        assignment:
          index === 0
            ? {
                role: "Implementation",
                topics: ["UI"],
                name: "UI implementation",
              }
            : null,
        model: "gpt-6.2-SoLWithAVeryLongModelSuffix",
        start,
        end,
        status:
          index < 4 ? "failed" : index === 4 ? "interrupted" : "completed",
        threadUrl: index === 0 ? threadUrl : undefined,
      })),
    ],
  };
  const scripted = {
    id: "scripted",
    title: "Scripted workflow",
    workflow: "task-delivery",
    project: "Scripted project",
    status: "completed",
    start,
    end,
    steps: [parent],
  };
  const requests = [];
  await page.route(/\/events(?:\?|$)/, async (route) => {
    const { search } = new URL(route.request().url());
    requests.push(search);
    const runs = [
      large,
      scripted,
      {
        ...large,
        id: "process",
        title: "Linked delivery",
        turnCount: 2,
        steps: [
          { ...parent, turn: 1, label: "Start #1" },
          { ...large.steps[1], turn: 1 },
          {
            ...parent,
            id: "turn:2",
            turn: 2,
            label: "Follow-up #2",
            continuationId: "child-0",
            start: end,
          },
        ],
      },
    ];
    if (search) runs.push({ ...large, id: "older", title: "Older delegation" });
    if (search === "?limit=300")
      runs.push({ ...large, id: "oldest", title: "Oldest delegation" });
    await route.fulfill({
      contentType: "text/event-stream",
      body:
        "retry: 60000\ndata: " +
        JSON.stringify({ runs, hasMore: search !== "?limit=300" }) +
        "\n\n",
    });
  });
  await page.goto(base);
  const nodes = page.locator(".node");
  await expect(nodes).toHaveCount(19);
  await expect
    .poll(async () => (await nodes.first().boundingBox())?.width)
    .toBeCloseTo(218 * 0.75, 0);
  await expect.poll(() => allNodesFit(page)).toBe(false);
  const parentBefore = await nodes.first().boundingBox();
  const pane = await page.locator(".react-flow").boundingBox();
  await page.mouse.move(pane.x + pane.width / 2, pane.y + 45);
  await page.mouse.down();
  await page.mouse.move(pane.x + pane.width / 2 + 110, pane.y + 45, {
    steps: 5,
  });
  await page.mouse.up();
  await expect
    .poll(async () => (await nodes.first().boundingBox())?.x)
    .toBeCloseTo(parentBefore.x + 110, 0);
  await page.locator(".react-flow__controls-zoomout").click();
  await expect
    .poll(async () => (await nodes.first().boundingBox())?.width)
    .toBeLessThan(218 * 0.75);
  await page.locator(".react-flow__controls-fitview").click();
  await expect.poll(() => allNodesFit(page)).toBe(true);
  await page
    .locator(".step")
    .filter({ has: page.getByText("UI implementation #1", { exact: true }) })
    .click();
  const inspector = page.locator(".inspector");
  await expect(inspector).toContainText("Inferred from the delegation title");
  await expect(
    page.locator(".node").filter({ hasText: "UI implementation #1" }),
  ).toHaveCount(1);
  await expect(
    inspector.getByRole("link", { name: "Open in T3" }),
  ).toHaveAttribute("href", threadUrl);
  await expect(inspector.getByText("Model", { exact: true })).toHaveCSS(
    "white-space",
    "nowrap",
  );
  await expect(inspector.locator("dd").first()).toHaveText(
    "SoLWithAVeryLongModelSuffix 6.2",
  );

  const historyTab = page.getByRole("button", { name: "History", exact: true });
  await historyTab.click();
  await page.getByRole("button", { name: /Scripted workflow/ }).click();
  await expect(page.locator(".hint")).toContainText("Only one step recorded");
  await historyTab.click();
  await page.getByRole("button", { name: /Large delegation/ }).click();
  await page.getByRole("slider").press("Home");
  await page.getByRole("button", { name: "Next event" }).click();
  await expect(
    inspector.getByRole("link", { name: "Open in T3" }),
  ).toHaveAttribute("href", threadUrl);
  await historyTab.click();
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.getByRole("button", { name: /Linked delivery/ }).click();
    await expect(nodes).toHaveCount(3);
    await expect(page.locator(".react-flow__edge")).toHaveCount(2);
    await expect(page.locator(".hint")).toContainText("continuation");
    await page.getByRole("slider").press("Home");
    await expect(nodes).toHaveCount(1);
    await page.getByRole("slider").press("End");
    await expect(nodes).toHaveCount(3);
    await historyTab.click();
    await page.getByRole("button", { name: /Large delegation/ }).click();
    await expect(page.locator(".graph")).toBeVisible();
    await expect(nodes).toHaveCount(19);
    await expect(page.locator(".bar")).toContainText("4 failed");
    await expect
      .poll(
        async () =>
          (await page.getByLabel("Run", { exact: true }).boundingBox()).width,
      )
      .toBeGreaterThan(150);
    await expect
      .poll(() =>
        nodes.evaluateAll((cards) => {
          const box = cards[0].closest(".react-flow").getBoundingClientRect();
          const [root, ...children] = cards.map((c) =>
            c.getBoundingClientRect(),
          );
          const inside = (r) =>
            r.width >= 160 &&
            r.left >= box.left &&
            r.right <= box.right &&
            r.top >= box.top &&
            r.bottom <= box.bottom;
          return (
            inside(root) &&
            children.some(inside) &&
            children.every((c, i) => !i || c.left > children[i - 1].left)
          );
        }),
      )
      .toBe(true);
    await page.screenshot({ path: "dist/fanout-" + width + ".png" });
    await historyTab.click();
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  const source = page.getByLabel("Source", { exact: true });
  const group = page.getByLabel("Group by");
  const status = page.getByLabel("Status", { exact: true });
  const query = page.getByRole("textbox");
  await group.selectOption("threadId");
  await expect(
    page.getByRole("heading", { name: "No thread 1", exact: true }),
  ).toBeVisible();
  await source.selectOption("delegation");
  await status.selectOption("completed");
  await query.fill("Old");
  await expect(
    page.getByText("No matching runs.", { exact: false }),
  ).toBeVisible();
  const loadOlder = page.getByRole("button", { name: "Load older history" });
  await loadOlder.click();
  await expect(page.locator(".row")).toHaveCount(1);
  await expect(page.locator(".row")).toContainText("Older delegation");
  await loadOlder.click();
  await expect(page.locator(".row")).toHaveCount(2);
  await expect(loadOlder).toHaveCount(0);
  await expect(query).toHaveValue("Old");
  await expect(source).toHaveValue("delegation");
  await expect(group).toHaveValue("threadId");
  await expect(status).toHaveValue("completed");
  assert.deepEqual(requests, ["", "?limit=200", "?limit=300"]);
  assert.deepEqual(errors, []);
  await page.close();
  console.log(
    "Passed large graph, child thread link and live history pagination",
  );
} finally {
  await browser.close();
}
