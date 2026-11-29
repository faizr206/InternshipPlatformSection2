/**
 * Accessibility at phone width (Sprint 3 retro action): every page each role can open, at 375 x 812, scanned
 * with axe for WCAG 2.1 A/AA issues. Serious and critical findings fail the test.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { openAs, reset, type Role } from "./helpers";

const PAGES: Record<Role, string[]> = {
  student: ["/", "/profile", "/opportunities", "/applications", "/matching", "/preparation", "/placement", "/assistant"],
  employer: ["/opportunities", "/applications", "/placement"],
  coordinator: ["/", "/profile", "/opportunities", "/applications", "/matching", "/preparation", "/placement", "/assistant", "/records"],
  reviewer: ["/preparation", "/records"],
  supervisor: ["/", "/placement"],
  advisor: ["/placement", "/matching"],
};

test.use({ viewport: { width: 375, height: 812 } });

test.beforeAll(async ({ request }) => {
  expect((await request.post("/api/demo/reset?scenario=midpoint")).ok()).toBeTruthy();
});

for (const [role, paths] of Object.entries(PAGES) as [Role, string[]][]) {
  test(`${role}: no serious accessibility issues at 375px`, async ({ page }) => {
    const problems: string[] = [];
    for (const path of paths) {
      await openAs(page, role, path);
      await page.waitForLoadState("networkidle");
      const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
      for (const v of result.violations.filter((x) => x.impact === "serious" || x.impact === "critical"))
        problems.push(`${path} · ${v.id} (${v.impact}): ${v.nodes.length} element(s), e.g. ${v.nodes[0]?.target.join(" ")}`);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      if (overflow) problems.push(`${path} · page scrolls sideways at 375px`);
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });
}
void reset;
