import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { makeNode } from "./workflow.js";
import { join } from "node:path";
import { tmpdir } from "node:os";

const base = "http://127.0.0.1:" + (process.env.PORT || 4317);
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || "msedge",
});
const draft = {
  version: 1,
  name: "Release readiness",
  nodes: ["start", "approval", "end", "end"].map((type, i) => ({
    ...makeNode(type, "n" + i, i * 240, 0),
    label: ["Start", "Approve release?", "Approved", "Rejected"][i],
  })),
  edges: [
    { id: "a", source: "n0", target: "n1", route: "next" },
    { id: "b", source: "n1", target: "n2", route: "approve" },
    { id: "c", source: "n1", target: "n3", route: "reject" },
  ],
};
async function check(width) {
  const mobile = width === 390;
  const page = await browser.newPage({
    viewport: { width, height: mobile ? 844 : 800 },
    isMobile: mobile,
    hasTouch: mobile,
  });
  page.setDefaultTimeout(9000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const button = (name) =>
    page.getByRole("button", { name, exact: typeof name === "string" });
  const click = async (name) =>
    mobile ? button(name).tap() : button(name).click();
  const shot = async (name) => {
    await expect(page.getByRole("dialog")).toBeVisible();
    assert.ok(
      await page.evaluate(() =>
        [document.documentElement, document.querySelector("dialog")].every(
          (el) => el.scrollWidth <= el.clientWidth + 1,
        ),
      ),
    );
    await page.screenshot({
      path: join(tmpdir(), "hstack-" + name + "-" + width + ".png"),
    });
  };
  let demo = true;
  page.on("request", (req) => {
    if (demo && req.url().endsWith("/execution"))
      errors.push("demo used execution");
  });
  await page.goto(base + "/?demo#designer");
  await expect(button("Save")).toBeVisible();
  await expect(button(/^Run(?!s)/)).toHaveCount(0);
  demo = false;
  await page.goto(base + "/#designer");
  await page
    .locator('input[type="file"]')
    .setInputFiles({
      name: "release.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(draft)),
    });
  await expect(page.getByLabel("Workflow name")).toHaveValue(draft.name);
  await click(/^Run…/);
  const project = page.locator('select[name="project"]');
  await expect(project).toBeVisible();
  // A real, no-agent approval run. Never submit to the user's normal Studio.
  await expect(project.locator("option")).toHaveCount(2);
  await expect(project.locator("option").last()).toContainText("hstack-ex-");
  await project.selectOption({ index: 1 });
  await page
    .locator('[name="task"]')
    .fill("Confirm the sample release & record a decision.");
  await click("Review run");
  await shot("review");
  if (!mobile) {
    await page.route("**/execution", async route => {
      const response = await route.fetch();
      assert.equal(response.status(),200);
      await route.abort();
    }, { times: 1 });
  }
  await click("Start run");
  if (!mobile) {
    await expect(button("Find earlier run")).toBeVisible();
    await page.reload();
    await click(/^Run…/);
    await click("Find earlier run");
  }
  await expect(button("Manage")).toBeEnabled({ timeout: 15000 });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(draft.name);
  await expect(page.locator(".track")).toContainText("Approve release?");
  await expect(page.locator(".run-meta")).toContainText(/waiting/i, {
    timeout: 10000,
  });
  await click("Manage");
  const answer = page.getByRole("dialog").getByRole("combobox").first();
  await answer.selectOption("approve");
  await shot("manage");
  if (mobile) {
    await click(/^Cancel run…/);
    await click("Cancel run");
  } else {
    await click("Review answer");
    await click("Send answer");
  }
  await expect(page.locator(".run-meta")).toContainText(
    mobile ? /cancelled/i : /completed/i,
    { timeout: 15000 },
  );
  await click("Close");
  await click("Run workflow");
  await page.locator('[name="workflow"]').selectOption("design-studio");
  await expect(page.locator('[name="destination"]')).toBeVisible();
  await shot("registered");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  assert.deepEqual(errors, []);
  await page.close();
  console.log(width, "execution checks passed");
}
try {
  if (!process.env.PORT || process.env.PORT === "4317")
    throw Error("Use a disposable T3 home and a dedicated Studio PORT.");
  for (const width of [1280, 390]) await check(width);
} finally {
  await browser.close();
}
