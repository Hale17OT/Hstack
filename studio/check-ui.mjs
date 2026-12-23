import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
const base = "http://127.0.0.1:" + (process.env.PORT || 4317);
const sizes = [
  [1280, 800],
  [390, 844],
];

function insidePane(page, selector = ".node") {
  return page.locator(selector).evaluateAll(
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
const noOverflow = (page, width) =>
  expect
    .poll(() =>
      page.evaluate(() => {
        const content = document.querySelector(".content");
        return [
          document.documentElement.scrollWidth,
          content.scrollWidth - content.clientWidth,
        ];
      }),
    )
    .toEqual([width, 0]);

async function openPage(options) {
  const mobile = options.viewport.width === 390;
  const page = await browser.newPage({
    ...options,
    isMobile: mobile,
    hasTouch: mobile,
  });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  const click = (name) =>
    page.getByRole("button", { name, exact: typeof name === "string" }).click();
  return { page, errors, click, mobile };
}

async function samples(width, height) {
  const { page, errors, click, mobile } = await openPage({
    viewport: { width, height },
  });
  page.on("request", (r) => {
    if (/\/(events|usage|execution)(?:\?|$)/.test(r.url()))
      errors.push("Sample accessed live data");
  });
  const footer = page.locator("footer.transport");
  const details = page.locator(".inspector");
  const shot = (name) => page.screenshot({ path: `dist/${name}-${width}.png` });

  // Now: the open question outranks everything else.
  await page.goto(base + "/?demo");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "1 agent working, 1 waiting for you",
  );
  await expect(page).toHaveTitle(/^\(1\) Now/);
  await expect(page.locator(".attention li").first()).toContainText(
    "Waiting for your answer",
  );
  await expect(page.locator(".live-run")).toContainText("2 of 4 agents");
  await noOverflow(page, width);
  await shot("now");
  await page.locator(".attention-main").first().click();
  await expect(details).toContainText("Build the conflict screens");
  await expect(details).toContainText("Waiting for your question");
  await page.goBack();
  const stopped = page.locator('.attention li[data-kind="stopped"]');
  await expect(stopped).toHaveCount(1);
  await expect(stopped).toContainText("Failed: usage limit reached");

  // Runs: search, filter, group.
  await click("Runs");
  const rows = page.locator(".run-row");
  await expect(rows).toHaveCount(6);
  if (!mobile) {
    await page.keyboard.press("/");
    await expect(page.getByLabel("Search runs")).toBeFocused();
  }
  await page.getByLabel("Search runs").fill("invoice usage limit");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Export invoices as PDF");
  await click("Clear filters");
  await page.getByLabel("Outcome").selectOption("trouble");
  await expect(rows).toHaveCount(2);
  await page.getByLabel("Outcome").selectOption("");
  await page.getByLabel("Model", { exact: true }).selectOption("neon");
  await expect(rows).toHaveCount(2);
  await click("Clear filters");
  await page.getByLabel("Group by").selectOption("project");
  await expect(
    page.getByRole("heading", { name: "Billing 2", exact: true }),
  ).toBeVisible();
  await noOverflow(page, width);
  await shot("runs");
  const openRun = async (name) => {
    await click("Runs");
    await rows.filter({ hasText: name }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
  };

  // Tracks and details.
  await openRun("Customer portal redesign");
  const tracks = page.locator(".track");
  await expect(tracks).toHaveCount(7);
  await noOverflow(page, width);
  await shot("tracks");
  await page.getByRole("button", { name: /^Independent Review,/ }).click();
  await expect(details).toContainText("Keyboard focus is lost");
  await noOverflow(page, width);
  await shot("details");
  await page.keyboard.press("Escape");
  await expect(details).toContainText("About this run");
  assert.match(page.url(), /#run\/sample-14$/);

  // Replay hides what had not happened yet.
  await page.getByRole("button", { name: /^Independent Review,/ }).click();
  await click("Replay from here");
  await click("Pause replay");
  await expect(footer).toContainText("Event 9 of 14");
  await expect(tracks).toHaveCount(5);
  await expect(page.locator(".run-meta")).toContainText("Running");
  await page.getByRole("button", { name: /^Independent Review,/ }).click();
  await expect(details).not.toContainText("Keyboard focus");
  await page.keyboard.press("Escape");
  await click("Reviews");
  await expect(page.locator(".insights")).not.toContainText("Fix Focus Return");
  await click("Latest");
  await expect(page.locator(".insights")).toContainText("Fix Focus Return");
  await shot("reviews");
  await click("Breakdown");
  await expect(page.locator(".insights-panel")).toContainText("Opus 5.6");
  await noOverflow(page, width);
  await click("Tracks");
  await click("Previous event");
  await expect(footer).toContainText("Event 13 of 14");
  await click("Play replay");
  await expect(footer).toContainText("Event 14 of 14");
  await click("Play replay");
  await expect(footer).toContainText("Event 2 of 14");
  await click("Pause replay");
  await shot("replay");
  await noOverflow(page, width);

  // Map: grouping, highlighting, reduced motion.
  const slider = page.getByRole("slider");
  await slider.press("Home");
  for (let i = 1; i < 7; i++) await slider.press("ArrowRight");
  await click("Map");
  await expect(page.locator(".react-flow__edge-path")).toHaveCount(4);
  for (const path of await page.locator(".react-flow__edge-path").all())
    await expect(path).toHaveCSS("stroke-dasharray", "none");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await click("Play replay");
  await expect(page.locator(".react-flow__edge.moving path").first()).toHaveCSS(
    "animation-name",
    "none",
  );
  await click("Pause replay");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await click("Close replay");
  await expect(footer).toHaveCount(0);
  const nodes = page.locator(".node");
  await expect(nodes).toHaveCount(7);
  await expect(page.locator(".react-flow__edge")).toHaveCount(7);
  await page.waitForTimeout(400);
  await shot("map");
  const highlight = page.getByLabel("Highlight path");
  await nodes.filter({ hasText: "System Analysis" }).click();
  await highlight.check();
  await expect(page.locator(".graph-card.dim")).toHaveCount(1);
  await highlight.uncheck();
  await click("Close details");
  await page.getByLabel("Group by stage").check();
  await page
    .getByRole("button", { name: /^Expand stage Planning/ })
    .press("Enter");
  await expect(page.locator(".nested-step")).toHaveCount(3);
  await page.getByLabel("Group by stage").uncheck();

  // A conversation with several turns.
  await openRun("Billing screens and API");
  await expect(tracks).toHaveCount(10);
  await expect(page.locator(".run-meta")).toContainText("5 agents");
  await click("Hide 2 agents under Turn 1");
  await expect(tracks).toHaveCount(8);
  await click("Show 2 agents under Turn 1");
  await expect(tracks).toHaveCount(10);
  await click("Map");
  await expect(nodes).toHaveCount(10);
  if (!mobile) await expect(page.locator(".graph-map")).toBeVisible();
  await click("Collapse branch Turn 1");
  await expect(nodes).toHaveCount(8);
  await click("Expand branch Turn 1");
  await expect(nodes).toHaveCount(10);
  await expect(
    page.getByRole("button", { name: /^Collapse branch Review billing/ }),
  ).toHaveCount(0);
  await click("Replay");
  for (let i = 1; i < 10; i++) await slider.press("ArrowRight");
  await expect(nodes).toHaveCount(5);
  await page.waitForTimeout(400);
  const transform = () =>
    page.locator(".react-flow__viewport").evaluate((el) => el.style.transform);
  await page.locator(".react-flow__controls-zoomin").click();
  await page.waitForTimeout(400);
  const manual = await transform();
  await click("Next event");
  await expect(nodes).toHaveCount(6);
  await page.waitForTimeout(400);
  expect(await transform()).toBe(manual);
  await click("Latest");
  await expect(nodes).toHaveCount(10);
  await click("Fit view");
  await expect.poll(() => insidePane(page)).toBe(true);
  await click("Close replay");

  // Keyboard focus never lands outside the visible map.
  await page.waitForTimeout(350);
  const controls = page.locator(".graph-card button");
  await page.keyboard.press("Tab");
  await controls.first().focus();
  for (let i = 0; i < (await controls.count()); i++) {
    if (i) await page.keyboard.press("Tab");
    const control = controls.nth(i);
    await expect(control).toBeFocused();
    await expect
      .poll(() =>
        control.evaluate((el) => {
          const pane = el.closest(".react-flow");
          const renderer = pane.querySelector(".react-flow__renderer");
          const box = el.getBoundingClientRect();
          const bounds = pane.getBoundingClientRect();
          return (
            renderer.scrollTop === 0 &&
            renderer.scrollLeft === 0 &&
            box.top >= bounds.top &&
            box.bottom <= bounds.bottom &&
            box.left >= bounds.left &&
            box.right <= bounds.right
          );
        }),
      )
      .toBe(true);
  }

  // Failures inside a completed run stay visible, and only once reached.
  await openRun("Check the invoice importer");
  const meta = page.locator(".run-meta");
  await expect(meta).toContainText("Completed");
  await expect(meta).toContainText("1 failed, 1 interrupted");
  await click("Replay");
  await expect(meta).toContainText("Running");
  await expect(meta).not.toContainText("failed");
  await click("Next event");
  await click("Next event");
  await expect(meta).toContainText("1 failed");
  await expect(meta).not.toContainText("interrupted");
  await click("Close replay");

  // The export leaves out titles.
  await openRun("Export invoices as PDF");
  await expect(
    page.getByRole("button", { name: /^Implement,.*Usage limit reached/ }),
  ).toBeVisible();
  const download = page.waitForEvent("download");
  await click("Export");
  const file = await readFile(await (await download).path(), "utf8");
  assert.match(file, /Export failed/);
  assert.match(file, /Usage limit reached/);
  assert.doesNotMatch(file, /Export invoices as PDF|codex_|claudeAgent/);

  // Models.
  await click("Models");
  await expect(
    page.getByRole("row", { name: /^Neon 4/ }).first(),
  ).toBeVisible();
  await expect(page.locator(".capacity")).toContainText("64%");
  await expect(page.locator(".capacity li").first()).toContainText(
    "Codex Account 1",
  );
  if (!mobile) {
    await page.locator('.day[tabindex="0"]').last().hover();
    await expect(page.locator(".tooltip:visible")).toHaveCount(1);
  }
  await noOverflow(page, width);
  await shot("models");

  // Preferences survive a reload. Hidden titles disappear everywhere.
  await page.getByRole("button", { name: /titles/i }).click();
  await page.getByRole("button", { name: /^Theme/ }).click();
  await page.getByRole("button", { name: /^Theme/ }).click();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await click("Runs");
  await expect(rows.first()).toContainText("Task Delivery");
  await expect(page.locator(".content")).not.toContainText("field app");
  await noOverflow(page, width);

  // Addresses from earlier versions.
  await page.goto(base + "/?demo#usage");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Models and accounts",
  );
  await page.goto(base + "/?demo#run/missing");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "This run is not loaded",
  );
  assert.deepEqual(errors, []);
  await page.close();
  console.log("Samples passed at " + width + "px");
}

async function live() {
  const { page, errors, click } = await openPage({
    viewport: { width: 1280, height: 800 },
  });
  const threadUrl = "t3code://threads/test/child-AbC";
  const now = Date.now();
  const start = new Date(now - 900000).toISOString();
  const end = new Date(now - 600000).toISOString();
  const parent = {
    id: "parent",
    label: "Parent agent",
    start,
    end,
    status: "completed",
  };
  const large = {
    id: "large",
    title: "Delegation",
    name: "Large delegation",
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
        label: "Child agent " + (index + 1),
        name: index ? null : "Build the settings page <b>now</b>",
        assignment: index
          ? null
          : {
              role: "Implementation",
              topics: ["UI"],
              name: "UI implementation",
            },
        model: "gpt-6.2-SoLWithAVeryLongModelSuffix",
        account: "codex_a8fa4de0-5430",
        start,
        end,
        failure: index < 4 ? "Usage limit reached" : undefined,
        status:
          index < 4 ? "failed" : index === 4 ? "interrupted" : "completed",
        threadUrl: index === 0 ? threadUrl : undefined,
      })),
    ],
  };
  const paused = {
    id: "scripted",
    title: "Task Delivery",
    workflow: "task-delivery",
    source: "workflow",
    project: "Scripted project",
    status: "paused",
    start,
    end: null,
    steps: [parent],
  };
  const failed = {
    ...large,
    id: "failed",
    name: "Broken run",
    status: "failed",
  };
  // Page routing cannot hold a stream open, so the check drives one itself.
  await page.addInitScript(() => {
    window.EventSource = class {
      constructor(url) {
        window.stream = this;
        this.url = url;
        setTimeout(() => window.requestFrame(url).then((m) => this.send(m)));
      }
      send(message) {
        this.onmessage?.({ data: JSON.stringify(message) });
      }
      close() {}
    };
  });
  const requests = [];
  const frame = (url) => {
    const older = url.includes("?");
    return {
      runs: [
        paused,
        large,
        failed,
        ...(older ? [{ ...large, id: "older", name: "Older delegation" }] : []),
      ],
      hasMore: !older,
      execution: false,
      accounts: {
        "codex_a8fa4de0-5430": {
          name: "Codex Account 1",
          codex: true,
          enabled: true,
        },
        codex_2: { name: "Codex Account 2", codex: true, enabled: true },
        codex_3: { name: "Codex Account 3", codex: true, enabled: false },
      },
    };
  };
  await page.exposeFunction("requestFrame", (url) => {
    requests.push(url);
    return frame(url);
  });
  const send = (message) =>
    page.evaluate((message) => window.stream.send(message), message);
  await page.route(/\/usage$/, (route) =>
    route.fulfill({
      json: [
        { instanceId: "codex_2", fiveHourRemaining: 9, weeklyRemaining: null },
      ],
    }),
  );
  await page.goto(base);

  // Attention: a dismissed failure stays dismissed, a paused run cannot be.
  const items = page.locator(".attention li");
  await expect(items).toHaveCount(2);
  await expect(items.first()).toContainText("Paused on a step");
  await expect(items.first().getByRole("button")).toHaveCount(1);
  await expect(items.last()).toContainText("Failed: usage limit reached");
  await click("Dismiss Broken run");
  await expect(items).toHaveCount(1);
  await page.reload();
  await expect(items).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Run workflow" })).toHaveCount(
    0,
  );

  // A wide fan-out stays readable, and Fit shows all of it.
  await page
    .getByRole("button", { name: /Large delegation/ })
    .first()
    .click();
  await expect(page.locator(".track")).toHaveCount(19);
  await page
    .locator(".track-main")
    .filter({ hasText: "Build the settings page <b>now</b>" })
    .click();
  const details = page.locator(".inspector");
  await expect(details).toContainText("Codex Account 1");
  await expect(details).toContainText("Usage limit reached");
  await expect(details).toContainText("SoLWithAVeryLongModelSuffix 6.2");
  await expect(
    details.getByRole("link", { name: "Open in T3" }),
  ).toHaveAttribute("href", threadUrl);
  await click("Map");
  const nodes = page.locator(".node");
  await expect(nodes).toHaveCount(19);
  await expect
    .poll(async () => (await nodes.first().boundingBox())?.width)
    .toBeGreaterThan(160);
  await page.locator(".react-flow__controls-fitview").click();
  await expect.poll(() => insidePane(page)).toBe(true);
  await page.screenshot({ path: "dist/fanout-1280.png" });

  // The last view survives a read failure and recovers.
  const banner = page.locator(".banner");
  await expect(banner).toHaveCount(0);
  await send({ error: "Cannot read T3 history." });
  await expect(banner).toContainText(
    "Cannot read T3 history. Showing the last data received.",
  );
  await expect(nodes).toHaveCount(19);
  await send(frame("/events"));
  await expect(banner).toHaveCount(0);
  await page.evaluate(() => window.stream.onerror());
  await expect(banner).toContainText("Reconnecting");
  await expect(nodes).toHaveCount(19);
  await send(frame("/events"));
  await expect(banner).toHaveCount(0);

  // Older history keeps the filters.
  await click("Runs");
  await page.getByLabel("Search runs").fill("Older");
  await expect(page.getByText("No loaded run matches.")).toBeVisible();
  await click("Load older runs");
  await expect(page.locator(".run-row")).toHaveCount(1);
  await expect(page.getByLabel("Search runs")).toHaveValue("Older");
  assert.ok(requests.includes("/events?limit=200"));

  // Accounts that return nothing are named instead of left out.
  await click("Models");
  await click("Check accounts now");
  const capacity = page.locator(".capacity li");
  await expect(capacity).toHaveCount(3);
  await expect(capacity.nth(0)).toContainText("No reading");
  await expect(capacity.nth(1)).toContainText("9%");
  await expect(capacity.nth(1)).toContainText("Not reported");
  await expect(capacity.nth(2)).toContainText("Turned off in T3");
  assert.deepEqual(errors, []);
  await page.close();
  console.log("Passed live attention, fan-out, recovery, history and accounts");
}

try {
  for (const [width, height] of sizes) await samples(width, height);
  await live();
} finally {
  await browser.close();
}
