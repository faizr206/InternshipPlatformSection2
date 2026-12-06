/**
 * P6-01 in the integrated app, on the real backend in retrieval mode (the e2e server has no model key):
 * - an approved answer shows its source;
 * - a programme-rule question is handed to the coordinator, warmly and honestly;
 * - the coordinator replies, and the student sees the reply in the chat.
 * The open chat passes axe at 375px.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { openAs, reset, toast } from "./helpers";

test.use({ viewport: { width: 375, height: 812 } });

async function openChat(page: Page) {
  await page.getByRole("button", { name: "Open the chat" }).click();
  return page.getByRole("dialog", { name: "Assistant" });
}

async function ask(page: Page, question: string) {
  const input = page.getByRole("dialog", { name: "Assistant" }).getByLabel("Your question");
  await input.fill(question);
  await input.press("Enter");
}

test("P6-01: approved answer with its source, an honest hand-over, and the coordinator's reply in the chat", async ({ page }) => {
  await reset(page, "fresh");
  await openAs(page, "student", "/assistant");
  const chat = await openChat(page);

  await ask(page, "Are placements on site?");
  await expect(chat.getByText("Yes. Placements are on site; remote roles are not approved.")).toBeVisible();
  await expect(chat.getByText(/P01–P03 approved FAQ/)).toBeVisible();

  await ask(page, "Are co-op students paid?");
  await expect(chat.getByText(/Rules like this are set by the programme/)).toBeVisible();
  await expect(chat.getByText("Sent to coordinator · Q-001")).toBeVisible();
  await expect(chat.getByText(/Your questions for the coordinator \(1\)/)).toBeVisible();
  await expect(chat.getByText(/I don't know|never guess/)).toHaveCount(0);

  const axe = await new AxeBuilder({ page }).include('[role="dialog"]').withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(axe.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);

  await openAs(page, "coordinator", "/assistant");
  const question = page.locator("div.rounded-ctl").filter({ hasText: "Q-001" }).first();
  await question.getByLabel("Reply to the student").fill("Pay depends on the employer and is stated in your offer.");
  await question.getByRole("button", { name: "Send reply" }).click();
  await toast(page, "Reply sent");

  await openAs(page, "student", "/assistant");
  const later = await openChat(page);
  await expect(later.getByText("Pay depends on the employer and is stated in your offer.")).toBeVisible();
  await expect(later.getByText("Answered", { exact: true })).toBeVisible();
});
