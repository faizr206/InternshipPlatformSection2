/**
 * The cross-team demo journeys, driven through the real UI on the real backend (docs/PLAN.md "Target demo").
 * Each test switches the simulated role the way "Demo as" does and checks what the next team sees.
 */
import AxeBuilder from "@axe-core/playwright";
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

test("P06 revision: the reviewer sees each board move, asks for more, and the student revises the filled-in explanation", async ({ page }) => {
  await reset(page, "fresh");
  // Set-up through the API (the journey above drives these steps in the UI): Jira gap from P05, board moves, version 1.
  const api = page.request;
  const student = { actor_role: "student" };
  const recs: { recommendation_id: string; opportunity_id: string }[] = await (await api.post("/api/students/COOP-B001/recommendations")).json();
  const rec = recs.find((r) => r.opportunity_id === "OP-028")!;
  expect((await api.post(`/api/recommendations/${rec.recommendation_id}/gaps/SK-JIRA/handoff`, { data: student })).ok()).toBeTruthy();
  await api.put("/api/p06/students/COOP-B001/board/items/OPS-101/assignee", { data: { ...student, assignee: "Layla Hassan" } });
  for (const [to, reason] of [["inprogress", "Started cleaning the gate data"], ["done", "Cleaned file shared with the team"]])
    expect((await api.post("/api/p06/students/COOP-B001/board/items/OPS-101/move", { data: { ...student, to, reason } })).ok()).toBeTruthy();
  const first = "I gave OPS-101 an owner and moved it from To do through In progress to Done once the cleaned file was " +
    "shared, writing a reason on each move so the team can see what changed.";
  expect((await api.post("/api/p06/students/COOP-B001/submissions", { data: { ...student, module_id: "MOD-JIRA-101", explanation: first } })).ok()).toBeTruthy();

  await openAs(page, "reviewer", "/preparation");
  const review = card(page, "EV-0001");
  await expect(review).toContainText("To do → In progress · owner Layla Hassan");
  await expect(review).toContainText("Started cleaning the gate data");
  await review.getByRole("checkbox").first().check();
  await review.getByLabel(/Comment/).fill("Say what happens next after each move.");
  await review.getByRole("button", { name: "Request revision" }).click();
  await toast(page, "Revision requested");

  await openAs(page, "student", "/preparation");
  const box = page.getByLabel(/Explain your board/); // the evidence tab opens for a revision
  await expect(box).toHaveValue(first);
  await expect(page.getByText(/Say what happens next after each move\. Your last version is filled in/)).toBeVisible();
  await box.fill(`${first} After each move I now also say what happens next.`);
  await page.getByRole("button", { name: "Submit version 2" }).click();
  await toast(page, "Sent for review");

  await openAs(page, "reviewer", "/preparation");
  const again = card(page, "EV-0001");
  await expect(again).toContainText("version 2");
  for (const check of await again.getByRole("checkbox").all()) await check.check();
  await again.getByRole("button", { name: "Demonstrated" }).click();
  await toast(page, "Demonstrated");
  await page.getByRole("tab", { name: "All submissions" }).click();
  await expect(card(page, "EV-0001").getByText(/^(Version \d submitted|Maya Chen: .*)$/)).toHaveText(
    ["Version 1 submitted", "Maya Chen: revision", "Version 2 submitted", "Maya Chen: demonstrated"]);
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

test("P07 end of Period 1: the advisor follows the next step, traces the goals and records the final review", async ({ page }) => {
  await reset(page, "end");

  await openAs(page, "advisor", "/placement");
  await expect(page.getByText("Your placements (1)")).toBeVisible();
  await expect(page.getByText("Your move")).toBeVisible();
  await page.getByRole("button", { name: "Open Final review" }).click();

  const g1 = page.getByRole("list", { name: "Goal G1 trace" });
  await expect(g1.getByText(/LOG-02 revised after feedback/)).toBeVisible(); // the revised log
  await expect(g1.getByText("ACT-01, ACT-02 closed")).toBeVisible(); // the midpoint actions
  await expect(page.getByRole("listitem").filter({ hasText: "Period 2 work" })).toContainText("EV-0105"); // outside this period

  // The final review tab at phone width (the accessibility suite only opens each page's first tab).
  await page.setViewportSize({ width: 375, height: 812 });
  await page.mouse.move(0, 0);
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const serious = axe.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)).toBe(false);
  await page.setViewportSize({ width: 1280, height: 720 });

  await page.getByRole("button", { name: "G3", exact: true }).click();
  await expect(page.getByRole("list", { name: "Goal G3 trace" }).getByText(/LO4: evidence missing/)).toBeVisible();

  // LO4 has no evidence from this period, so it cannot be marked achieved.
  await page.getByLabel(/^LO4 ·/).selectOption("achieved");
  await page.getByLabel("Summary (10+ words)").fill("A dashboard in weekly use and a clear presentation; reflection still needs evidence.");
  await page.getByLabel("Goal for the next period").fill("Keep a weekly reflective log with evidence");
  await page.getByRole("button", { name: "Record final review" }).click();
  await toast(page, /LO4 cannot be marked achieved/);
  await page.getByLabel(/^LO4 ·/).selectOption("none");
  await page.getByRole("button", { name: "Record final review" }).click();
  await toast(page, "Final review recorded");
  await expect(page.getByText("LO4: Not yet evidenced")).toBeVisible();

  await openAs(page, "student", "/placement");
  await expect(page.getByText("Period 1 is complete: employer feedback and the final review are recorded.")).toBeVisible();
});

test("P07 fits laptop screens: no placement tab scrolls sideways at 1024 or 1100px", async ({ page }) => {
  await reset(page, "end"); // every tab has content: goals, logs, actions, evidence outside the period
  await openAs(page, "advisor", "/placement"); // the advisor also sees the action form and the final review form
  for (const width of [1024, 1100]) {
    await page.setViewportSize({ width, height: 800 });
    for (const name of ["Placement", "Learning agreement", "Logbook", "Progress & actions", "Final review"]) {
      const tab = page.getByRole("tab", { name: new RegExp(`^${name}`) });
      await tab.click();
      await expect(tab).toHaveAttribute("data-state", "active");
      const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      expect(wide, `${name} at ${width}px`).toBe(false);
    }
  }
});
