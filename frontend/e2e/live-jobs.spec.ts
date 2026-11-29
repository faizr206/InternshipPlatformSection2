/**
 * P04 discovery: synthetic university listings and real live jobs sit in separate tabs.
 * The e2e server runs with LIVE_JOBS=off, so CI never calls the public job boards; the second test feeds
 * the page a stubbed catalogue to check the live cards (and their accessibility at 375px).
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { openAs, reset } from "./helpers";

test("the Live jobs tab says when the feeds are switched off; demo listings still work", async ({ page }) => {
  await reset(page, "fresh");
  await openAs(page, "student", "/opportunities");
  await expect(page.getByRole("button", { name: "Apply" }).first()).toBeVisible();
  await page.getByRole("tab", { name: "Live jobs" }).click();
  await expect(page.getByRole("heading", { name: "Live jobs are switched off" })).toBeVisible();
  await page.getByRole("tab", { name: /University listings/ }).click();
  await expect(page.getByRole("button", { name: "Apply" }).first()).toBeVisible();
});

test.describe("at 375px", () => {
  test.use({ viewport: { width: 375, height: 812 } });
  test("live job cards link to the provider, offer no Apply, and pass axe", async ({ page }) => {
    await page.route("**/api/external-opportunities", (route) => route.fulfill({ json: {
      status: "current", fetched_at: "2026-11-29T08:00:00Z", message: null,
      sources: [{ source: "Remotive", status: "current", fetched_at: "2026-11-29T08:00:00Z", job_count: 1 }],
      jobs: [{ opportunity_id: "REM-1", title: "Data Analyst Intern", employer_name: "Acme", location: "Worldwide",
        work_mode: "remote", job_type: "internship", description: "Build SQL reports.", mentioned_skills: ["SK-SQL"],
        external: true, source: "Remotive", source_url: "https://remotive.com/remote-jobs/data/intern-1",
        published_at: "2026-11-20", salary: "" }],
    } }));
    await openAs(page, "student", "/opportunities");
    await page.getByRole("tab", { name: "Live jobs" }).click();
    const card = page.locator("div.rounded-card").filter({ hasText: "Data Analyst Intern" });
    await expect(card.getByText("Live job · Remotive")).toBeVisible();
    await expect(card.getByRole("link", { name: /Apply on Remotive/ })).toHaveAttribute("href", "https://remotive.com/remote-jobs/data/intern-1");
    await expect(card.getByRole("button", { name: "Apply" })).toHaveCount(0);
    const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    const serious = result.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(serious.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)).toBe(false);
  });
});
