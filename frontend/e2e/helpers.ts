import { expect, type Page } from "@playwright/test";

export type Role = "student" | "employer" | "coordinator" | "reviewer" | "supervisor" | "advisor";

/** Reset the platform to a demo scenario through the API. */
export async function reset(page: Page, scenario: "fresh" | "reviewed" | "midpoint" | "end" = "fresh") {
  const r = await page.request.post(`/api/demo/reset?scenario=${scenario}`);
  expect(r.ok()).toBeTruthy();
}

/** Switch the simulated role (what the "Demo as" menu stores) and open a page. */
export async function openAs(page: Page, role: Role, path: string, studentId = "COOP-B001") {
  await page.goto("/");
  await page.evaluate(([r, s]) => localStorage.setItem("coop-demo-v1", JSON.stringify({ role: r, studentId: s })), [role, studentId]);
  await page.goto(path);
  await expect(page.getByRole("note", { name: "Demo notice" })).toBeVisible();
}

/** Wait for the success toast an action shows. */
export async function toast(page: Page, text: string | RegExp) {
  await expect(page.getByRole("status").filter({ hasText: text }).first()).toBeVisible();
}
