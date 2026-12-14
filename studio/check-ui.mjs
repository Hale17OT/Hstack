import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
try {
  for (const width of [1280, 390]) {
    const page = await browser.newPage({
      viewport: { width, height: width === 390 ? 844 : 800 },
    });
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("request", (r) => {
      if (/\/(events|usage)$/.test(r.url()))
        errors.push("Sample accessed live data");
    });
    await page.goto(
      "http://127.0.0.1:" + (process.env.PORT || 4317) + "/?demo",
    );
    const click = (name) =>
      page.getByRole("button", { name, exact: true }).click({ timeout: 5000 });
    async function revealGraph(count) {
      await expect(page.locator(".node")).toHaveCount(count);
      // Let layout finish behind Steps before revealing the canvas.
      await page.waitForTimeout(400);
      await click("Graph");
      await expect
        .poll(() =>
          page.locator(".node").evaluateAll(
            (nodes) =>
              nodes.length > 0 &&
              nodes.every((node) => {
                const box = node.getBoundingClientRect();
                const pane = node
                  .closest(".react-flow")
                  .getBoundingClientRect();
                return (
                  box.width > 0 &&
                  box.left >= pane.left &&
                  box.right <= pane.right &&
                  box.top >= pane.top &&
                  box.bottom <= pane.bottom
                );
              }),
          ),
        )
        .toBe(true);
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
    await click("Previous event");
    await expect(page.locator("footer")).toContainText("13/14");
    await click("Latest");
    await click("Play replay");
    await expect(page.locator("footer")).toContainText("2/14");
    await click("Pause replay");
    await click("Overview");
    await page.getByRole("textbox").fill("Atlas");
    await expect(page.locator(".row")).toHaveCount(1);
    await page.locator(".row").click();
    await page.locator(".step").filter({ hasText: "Vote Opus R1" }).click();
    await expect(page.locator(".inspector")).toContainText(
      "Revision requested",
    );
    await click("Usage");
    await expect(page.locator("section")).toContainText("64%");
    await click("History");
    await page.locator(".row").last().click();
    await expect(page.locator("footer")).toContainText("1/8");
    await click("Latest");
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
} finally {
  await browser.close();
}
