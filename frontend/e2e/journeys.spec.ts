/**
 * The cross-team demo journeys, driven through the real UI on the real backend (docs/PLAN.md "Target demo").
 * Each test switches the simulated role the way "Demo as" does and checks what the next team sees.
 */
import { expect, test, type Page } from "@playwright/test";
import { openAs, reset, toast } from "./helpers";

const card = (page: Page, text: string) => page.locator("div.rounded-card").filter({ hasText: text }).first();

test("P02 → P03 → students: a listing is returned, resubmitted as v2, approved and published", async ({ page }) => {
  await reset(page, "fresh");
  const title = "Ground Ops Data Intern";

  await openAs(page, "employer", "/opportunities");
  await page.getByRole("tab", { name: "Submit a listing" }).click();
  await page.getByLabel("Role title").fill(title);
  await page.getByLabel("Description").fill("Weekly ground-operations reporting with SQL.");
  await page.getByLabel("Start date").fill("2027-02-01");
  await page.getByLabel("End date").fill("2027-05-31");
  await page.getByRole("button", { name: "Submit for review" }).click();
  await toast(page, "Submitted for university review");

  await openAs(page, "coordinator", "/opportunities");
  const queued = card(page, title);
  await queued.getByLabel(/Reason/).fill("Name the workplace supervisor.");
  await queued.getByRole("button", { name: "Return for revision" }).click();
  await toast(page, "Returned to the employer");

  await openAs(page, "employer", "/opportunities");
  const returned = card(page, title);
  await expect(returned).toContainText("Name the workplace supervisor.");
  await returned.getByRole("button", { name: "Revise and resubmit" }).click();
  await returned.getByLabel("Workplace supervisor").fill("R. Khan");
  await returned.getByRole("button", { name: "Resubmit as version 2" }).click();
  await toast(page, "Resubmitted as a new version");

  await openAs(page, "coordinator", "/opportunities");
  await card(page, title).getByRole("button", { name: "Approve" }).click();
  await toast(page, "Approved");
  await page.getByRole("tab", { name: /Approved/ }).click();
  await card(page, title).getByRole("button", { name: "Publish v2" }).click();
  await toast(page, "now visible to students");

  await openAs(page, "student", "/opportunities");
  await expect(card(page, title)).toContainText("v2");
});

test("P05 → P06 → P01: Layla's Jira gap is prepared, reviewed and becomes reviewed evidence on profile v3", async ({ page }) => {
  await reset(page, "fresh");

  await openAs(page, "student", "/matching");
  await page.getByRole("button", { name: "Find my matches" }).click();
  const op028 = card(page, "Aviation Analytics Intern");
  await op028.locator("li").filter({ hasText: "SK-JIRA" }).getByRole("button", { name: /Prepare/ }).click();
  await toast(page, "Sent to your preparation plan");

  await page.goto("/preparation");
  await expect(page.getByText("Work tracking in Jira").or(page.getByText("Jira")).first()).toBeVisible();
  await page.getByRole("button", { name: "Mark resource complete" }).click();
  await toast(page, "not demonstrated");
  await page.getByRole("tab", { name: /Practise on the board/ }).click();
  await page.getByLabel("Owner of OPS-101").selectOption("Layla Hassan");
  await toast(page, "OPS-101 owner: Layla Hassan");
  for (const [to, reason] of [["In progress", "Started cleaning the gate data"], ["Done", "Cleaned file shared with the team"]]) {
    await card(page, "OPS-101").locator("div.rounded-ctl").filter({ hasText: "OPS-101" }).getByRole("button", { name: `${to} →` }).click();
    await page.getByLabel(/Why does it move/).fill(reason);
    await page.getByRole("button", { name: "Move", exact: true }).click();
    await toast(page, "OPS-101 moved");
  }
  await page.getByRole("tab", { name: /Submit evidence/ }).click();
  await page.getByLabel(/Explain your board/).fill(
    "I gave every item an owner and moved OPS-101 from To do through In progress to Done once the cleaned file " +
    "was shared, with a reason on each move so the team can see what changed and what comes next.");
  await page.getByRole("button", { name: "Submit for review" }).click();
  await toast(page, "Sent for review");

  await openAs(page, "reviewer", "/preparation");
  const review = card(page, "EV-0001");
  for (const box of await review.getByRole("checkbox").all()) await box.check();
  await review.getByRole("button", { name: "Demonstrated" }).click();
  await toast(page, "Demonstrated");

  await openAs(page, "student", "/profile");
  await expect(page.getByText(/Profile v3/)).toBeVisible();
  await expect(page.getByText(/Jira.*Reviewed/)).toBeVisible();
});

test("P04 → P07: application, offer, university confirmation, then the placement in P07", async ({ page }) => {
  await reset(page, "reviewed");

  await openAs(page, "student", "/opportunities");
  const listing = card(page, "Aviation Analytics Intern");
  await listing.getByRole("button", { name: "Apply" }).click();
  await listing.getByLabel(/Why this role fits you/).fill("Aviation analytics in Dubai is the career I am preparing for.");
  await listing.getByRole("button", { name: "Submit application" }).click();
  await toast(page, "Application submitted");

  await openAs(page, "employer", "/applications");
  for (const [button, message] of [["Start review", "under review"], ["Shortlist", "Shortlisted"], ["Make offer", "Offer made"]]) {
    await card(page, "Layla Hassan").getByRole("button", { name: button }).click();
    await toast(page, message);
  }

  await openAs(page, "student", "/applications");
  await page.getByRole("button", { name: "Accept offer" }).click();
  await toast(page, "awaiting university confirmation");
  await expect(page.getByText("Accepting is not yet a placement.")).toBeVisible();

  await openAs(page, "coordinator", "/applications");
  await page.getByRole("button", { name: "Confirm placement" }).click();
  await toast(page, "sent to P07");

  await page.goto("/placement");
  await expect(page.getByText("University confirmed")).toBeVisible();
  await page.getByRole("button", { name: "Assign" }).click();
  await toast(page, "assigned");

  await openAs(page, "student", "/placement");
  await expect(page.getByText("Dr. Ahmed Youssef")).toBeVisible();
  await expect(page.getByText("Shared with staff only")).toBeVisible(); // supervisor contact hidden from students
});
