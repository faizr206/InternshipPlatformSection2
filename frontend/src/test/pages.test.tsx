/** Page tests: each module page renders the right controls for a role and calls the right endpoint. */
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as modules from "@/api/modules";
import type { Evaluation, Listing, Recommendation } from "@/api/modules";
import { StatusBadge } from "@/components/kit";
import { STORAGE_KEY } from "@/context/DemoContext";
import { renderApp } from "./render";

const as = (role: string, studentId = "COOP-B001") => localStorage.setItem(STORAGE_KEY, JSON.stringify({ role, studentId }));

const listing = (id: string, extra: Partial<Listing> = {}): Listing => ({
  opportunity_id: id, version: 1, employer_name: "Emirates Group", title: `Role ${id}`, location: "Dubai", work_mode: "on-site",
  start_date: "2027-02-01", end_date: "2027-05-31", required_skills: ["SK-SQL"], desirable_skills: [],
  publication_status: "published", listing_status: "open", status: "Published", ...extra,
});
const rec = (id: string, score: number): Recommendation => ({
  recommendation_id: `REC-${id}`, run_id: "run1", student_id: "COOP-B001", profile_version: 2, opportunity_id: id,
  opportunity_version: 1, method_version: "rules-v3", score, compatible: true, eligibility: "eligible",
  reasons: ["Interest matches"], gaps: [], unknowns: [], created_at: "2026-11-24T10:00:00Z", ai_matches: [], ai_insights: null,
});

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(modules.p01, "skills").mockResolvedValue({ "SK-SQL": "SQL", "SK-JIRA": "Jira" });
  vi.spyOn(modules.listings, "all").mockResolvedValue(["OP-1", "OP-2", "OP-3", "OP-4", "OP-5"].map((id) => listing(id)));
  vi.spyOn(modules.p04, "mine").mockResolvedValue([]);
  vi.spyOn(modules.p05, "runs").mockResolvedValue([]);
  vi.spyOn(modules.records, "people").mockRejectedValue(new Error("offline"));
});

describe("Matching (P05)", () => {
  it("shows the top three recommendations and reveals the rest on request (P5-01)", async () => {
    as("student");
    vi.spyOn(modules.p05, "latest").mockResolvedValue([rec("OP-1", 9), rec("OP-2", 7), rec("OP-3", 5), rec("OP-4", 3), rec("OP-5", 1)]);
    renderApp("/matching");
    expect(await screen.findByText("Your top 3 recommendations")).toBeInTheDocument();
    expect(screen.getByText("Role OP-3")).toBeInTheDocument();
    expect(screen.queryByText("Role OP-4")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Show 2 more ranked listings" }));
    expect(screen.getByText("Role OP-5")).toBeInTheDocument();
  });

  it("gives the coordinator the baseline evaluation (P05-08)", async () => {
    as("coordinator");
    vi.spyOn(modules.p05, "latest").mockResolvedValue([]);
    vi.spyOn(modules.p05, "corrections").mockResolvedValue([]);
    const evaluation: Evaluation = {
      methods: { rules: "rules-v3", ai: "ai-insights-v1" },
      test_set: { students: 6, listings: 4, pairs: 24, labelled_by: "P04/P05 team", labelled_on: "2026-11-29", label_counts: { suitable: 4, possible: 3, not_suitable: 17 } },
      summary: {
        rules: { mean_ndcg: 0.98, top1_hits: 4, students_with_a_good_option: 4, not_suitable_first: 0, best_label_first: 3 },
        ai: { mean_ndcg: 0.9, top1_hits: 3, students_with_a_good_option: 4, not_suitable_first: 1, best_label_first: 2 },
      },
      students: [], disagreements: [], findings: ["AI relevance ranked OP-033 first for Omar Saleh"], edge_cases: [],
      how_to_challenge: "Something looks wrong", limitations: ["Too small to estimate accuracy."],
    };
    vi.spyOn(modules.p05, "evaluation").mockResolvedValue(evaluation);
    renderApp("/matching");
    expect(await screen.findByText("Baseline evaluation (P05-08)")).toBeInTheDocument();
    const row = screen.getByText("Not-suitable listing ranked first").closest("tr")!;
    expect(within(row).getAllByRole("cell").map((c) => c.textContent)).toEqual(["Not-suitable listing ranked first", "0", "1"]);
    expect(screen.getByText(/ranked OP-033 first for Omar Saleh/)).toBeInTheDocument();
  });
});

describe("Profile (P01)", () => {
  it("shows the clarification request, the version and the export button", async () => {
    as("student");
    vi.spyOn(modules.p01, "state").mockResolvedValue({
      student_id: "COOP-B001", status: "clarification_requested", draft: null,
      review: { decision: "clarification_requested", comment: "Which roles in aviation?", actor_name: "Sara Al Hammadi", created_at: "2026-11-25T10:00:00Z" },
      profile: { student_id: "COOP-B001", display_name: "Layla Hassan", profile_version: 2, interests: ["aviation"], availability_start: "2027-01-01", availability_end: "2027-06-30",
        skills: [{ skill_id: "SK-JIRA", evidence_status: "self_declared" }] },
    });
    vi.spyOn(modules.p01, "versions").mockResolvedValue([]);
    const exportSpy = vi.spyOn(modules.p01, "exportProfile").mockResolvedValue({ student_id: "COOP-B001" });
    URL.createObjectURL = vi.fn(() => "blob:x");
    URL.revokeObjectURL = vi.fn();
    renderApp("/profile");
    expect(await screen.findByText(/Which roles in aviation\?/)).toBeInTheDocument();
    expect(screen.getByText(/Profile v2/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Export/ }));
    await waitFor(() => expect(exportSpy).toHaveBeenCalledWith("COOP-B001"));
  });
});

describe("Preparation (P06)", () => {
  it("sends the reviewer's checklist with the decision", async () => {
    as("reviewer");
    const module: modules.Module = { module_id: "MOD-JIRA-101", skill_id: "SK-JIRA", status: "full", title: "Tracking team work in Jira", outcome: "", minutes: 90, resource: null, task: "", checklist: ["A", "B"] };
    vi.spyOn(modules.p06, "queue").mockResolvedValue([{
      evidence_id: "EV-0001", student_id: "COOP-B001", skill_id: "SK-JIRA", module_id: "MOD-JIRA-101", status: "submitted", status_label: "Awaiting review",
      display_name: "Layla Hassan", module, reviews: [],
      versions: [{ v: 1, at: "2026-11-25", explanation: "I moved OPS-101 to Done.", board: { items: [], log: [] } }],
    }]);
    const review = vi.spyOn(modules.p06, "review").mockResolvedValue({} as never);
    renderApp("/preparation");
    await userEvent.click(await screen.findByRole("checkbox", { name: "A" }));
    await userEvent.click(screen.getByRole("button", { name: "Request revision" }));
    await waitFor(() => expect(review).toHaveBeenCalledWith("EV-0001", "revision", [true, false], ""));
  });

  const jira: modules.Module = { module_id: "MOD-JIRA-101", skill_id: "SK-JIRA", status: "full", title: "Tracking team work in Jira", outcome: "Track team work on a board", minutes: 90,
    resource: { title: "Jira basics", minutes: 30, parts: [] }, task: "Run a small sprint", checklist: ["A", "B"] };
  const outlines: modules.Module[] = [
    { module_id: "MOD-SQL-101", skill_id: "SK-SQL", status: "outline", title: "Querying data with SQL", outcome: "Write simple queries", minutes: 0, resource: null, task: "Outline task", checklist: [] },
    { module_id: "MOD-VIZ-101", skill_id: "SK-VIZ", status: "outline", title: "Telling a story with charts", outcome: "Choose a fitting chart", minutes: 0, resource: null, task: "Outline task", checklist: [] },
  ];
  const day = "2026-11-25";
  const moves = { items: [], log: [{ key: "OPS-101", from: "todo", to: "inprogress", reason: "Started cleaning the gate data", at: day, owner: "Layla Hassan" }] };
  const decided: modules.Submission = {
    evidence_id: "EV-0001", student_id: "COOP-B001", skill_id: "SK-JIRA", module_id: "MOD-JIRA-101", status: "demonstrated", status_label: "Demonstrated",
    display_name: "Layla Hassan", module: jira,
    versions: [{ v: 1, at: day, explanation: "First explanation.", board: moves }, { v: 2, at: day, explanation: "Second explanation.", board: moves }],
    reviews: [{ at: day, by: "Maya Chen", decision: "revision", comment: "Explain why each status changed.", checklist: [true, false] },
              { at: day, by: "Maya Chen", decision: "demonstrated", comment: "All criteria met.", checklist: [true, true] }],
  };

  it("keeps decided submissions under All submissions, with each board move and the history in order (P06 AC4)", async () => {
    as("reviewer");
    vi.spyOn(modules.p06, "queue").mockResolvedValue([]);
    vi.spyOn(modules.p06, "submissions").mockResolvedValue([decided]);
    renderApp("/preparation");
    expect(await screen.findByRole("tab", { name: "Waiting for review (0)" })).toBeInTheDocument();
    expect(screen.getByText("No evidence waiting for review")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "All submissions" }));
    // Laid out like the other teams' cards: the module as the title, the evidence ID small, the student below.
    const card = (await screen.findByRole("heading", { name: "Tracking team work in Jira" })).closest("div.rounded-card") as HTMLElement;
    expect(within(card).getByText("EV-0001")).toHaveClass("font-mono", "text-muted");
    expect(within(card).getByText("Layla Hassan")).toBeInTheDocument();
    expect(within(card).getByText("Demonstrated")).toBeInTheDocument();
    const titles = screen.getAllByText(/^(Version \d submitted|Maya Chen: .*)$/).map((el) => el.textContent);
    expect(titles).toEqual(["Version 1 submitted", "Maya Chen: revision", "Version 2 submitted", "Maya Chen: demonstrated"]);
    expect(screen.getByText(/To do → In progress/)).toHaveTextContent("OPS-101 To do → In progress · owner Layla Hassan");
    expect(screen.getByText(/Started cleaning the gate data/)).toBeInTheDocument();
  });

  const gap = (extra: Partial<modules.PrepGap> = {}): modules.PrepGap => ({
    gap_id: "GAP-0001", student_id: "COOP-B001", skill_id: "SK-JIRA", skill_name: "Jira", module_id: "MOD-JIRA-101", module_title: jira.title, module_status: "full",
    source: "P05", reason: "Required for OP-028", opportunity_id: "OP-028", status: "open", created_at: day, skill_status: "none", skill_status_label: "No evidence yet",
    chain: [], ...extra,
  });
  const plan = (extra: Partial<modules.Plan> = {}): modules.Plan => ({
    student_id: "COOP-B001", display_name: "Layla Hassan", today: day, gaps: [gap()], resources: {}, submissions: [],
    next_step: { kind: "learn", module_id: "MOD-JIRA-101", text: "Start with the resource." }, ...extra,
  });

  it("shows the student's skill status in words and every module, including the outlines", async () => {
    as("student");
    vi.spyOn(modules.p06, "plan").mockResolvedValue(plan());
    vi.spyOn(modules.p06, "modules").mockResolvedValue([jira, ...outlines]);
    renderApp("/preparation");
    expect(await screen.findByText("No evidence yet")).toBeInTheDocument();
    expect(screen.queryByText("None")).not.toBeInTheDocument();
    expect(screen.getByText("Your move")).toBeInTheDocument(); // the shared next-step banner
    expect(screen.getByText("Preparation modules (3)")).toBeInTheDocument();
    expect(screen.getAllByText("Outline · in development")).toHaveLength(2);
    await userEvent.click(screen.getByRole("button", { name: "Show Querying data with SQL" }));
    expect(await screen.findByText("Outline · in development", { selector: "p" })).toBeInTheDocument();
    expect(screen.getByText("Outline task")).toBeInTheDocument();
  });

  it("opens the evidence tab for a revision with the last version filled in and the reviewer's comment shown", async () => {
    as("student");
    const asked: modules.Submission = { ...decided, status: "revision", status_label: "Revision requested", versions: [decided.versions[0]], reviews: [decided.reviews[0]] };
    vi.spyOn(modules.p06, "plan").mockResolvedValue(plan({
      gaps: [gap({ skill_status: "revision", skill_status_label: "Revision requested" })], submissions: [asked],
      next_step: { kind: "revise", module_id: "MOD-JIRA-101", text: "Revise your evidence for “Tracking team work in Jira”. Maya Chen asked for changes." },
    }));
    vi.spyOn(modules.p06, "modules").mockResolvedValue([jira, ...outlines]);
    const submit = vi.spyOn(modules.p06, "submit").mockResolvedValue({} as never);
    renderApp("/preparation");
    const box = await screen.findByLabelText(/Explain your board/);
    expect(box).toHaveValue("First explanation.");
    expect(screen.getByText(/Explain why each status changed\. Your last version is filled in below/)).toBeInTheDocument();
    await userEvent.type(box, " Each move now says why.");
    await userEvent.click(screen.getByRole("button", { name: "Submit version 2" }));
    await waitFor(() => expect(submit).toHaveBeenCalledWith("COOP-B001", "MOD-JIRA-101", "First explanation. Each move now says why."));
  });

  it("shows the reviewer's board snapshot in words, and 'not yet' in the same colour as the shared status badge", async () => {
    as("reviewer");
    const snapshot: modules.Board = { items: [{ key: "OPS-101", summary: "Clean the gate data", assignee: "Layla Hassan", status: "inprogress" }], log: [] };
    vi.spyOn(modules.p06, "queue").mockResolvedValue([{
      ...decided, status: "submitted", status_label: "Awaiting review", reviews: [],
      versions: [{ v: 1, at: day, explanation: "First explanation.", board: snapshot }],
    }]);
    vi.spyOn(modules.p06, "submissions").mockResolvedValue([{
      ...decided, status: "not_yet", status_label: "Not yet demonstrated",
      reviews: [decided.reviews[0], { ...decided.reviews[1], decision: "not_yet", comment: "No reasons on the moves." }],
    }]);
    renderApp("/preparation");
    expect(await screen.findByText(/Clean the gate data/)).toHaveTextContent("OPS-101 Clean the gate data · Layla Hassan · In progress");
    await userEvent.click(screen.getByRole("tab", { name: "All submissions" }));
    const badge = await screen.findByText("Not yet demonstrated");
    const shared = render(<StatusBadge status="not_yet" />).container.firstElementChild!;
    expect(badge.className).toBe(shared.className);
  });

  it("says who the next step waits for in the banner P07 also uses", async () => {
    as("student");
    vi.spyOn(modules.p06, "plan").mockResolvedValue(plan({ next_step: { kind: "wait", module_id: "MOD-JIRA-101", text: "EV-0001 is with the reviewer." } }));
    vi.spyOn(modules.p06, "modules").mockResolvedValue([jira, ...outlines]);
    renderApp("/preparation");
    expect(await screen.findByText("EV-0001 is with the reviewer.")).toBeInTheDocument();
    expect(screen.getByText("Next step")).toBeInTheDocument();
    expect(screen.getByText("Waiting for: Learning reviewer")).toBeInTheDocument();
    expect(screen.queryByText("Your move")).not.toBeInTheDocument();
  });
});

describe("Opportunities (P02)", () => {
  it("warns the employer that revising a published listing sends it back for review", async () => {
    as("employer");
    renderApp("/opportunities");
    const card = (await screen.findByText("Role OP-1")).closest("div.rounded-card") as HTMLElement;
    await userEvent.click(within(card).getByRole("button", { name: "Revise listing" }));
    expect(within(card).getByText(/sends it back to the coordinator as version 2/)).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Send version 2 for review" })).toBeInTheDocument();
  });

  it("shows demo listings and real live jobs in separate tabs; live jobs link out and cannot be applied to here", async () => {
    as("student");
    vi.spyOn(modules.listings, "open").mockResolvedValue([listing("OP-028", { title: "Network Planning Intern" })]);
    vi.spyOn(modules.p01, "state").mockResolvedValue({
      student_id: "COOP-B001", status: "submitted", draft: null, review: null,
      profile: { student_id: "COOP-B001", display_name: "Layla Hassan", profile_version: 2, interests: [], availability_start: null, availability_end: null,
        skills: [{ skill_id: "SK-SQL", evidence_status: "reviewed" }] },
    });
    const job = (id: string, source: string, title: string): modules.LiveJob => ({
      opportunity_id: id, title, employer_name: "Acme", location: "Worldwide", work_mode: "remote", job_type: "internship",
      description: "Write SQL and Python.", mentioned_skills: ["SK-SQL", "SK-PY"], external: true, source,
      source_url: `https://remotive.com/remote-jobs/${id}`, published_at: "2026-11-20", salary: "",
    });
    vi.spyOn(modules.listings, "live").mockResolvedValue({
      jobs: [job("REM-1", "Remotive", "Data Analyst Intern"), job("ARB-2", "Arbeitnow", "Junior Data Engineer")],
      status: "stale", fetched_at: "2026-11-29T08:00:00Z", message: "The live feed is temporarily unavailable. Try again later.",
      sources: [{ source: "Remotive", status: "current", fetched_at: "2026-11-29T08:00:00Z", job_count: 1 },
        { source: "Arbeitnow", status: "stale", fetched_at: "2026-11-29T02:00:00Z", job_count: 1 }],
    });
    renderApp("/opportunities");
    expect(await screen.findByText("Network Planning Intern")).toBeInTheDocument();
    expect(screen.queryByText("Data Analyst Intern")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("tab", { name: "Live jobs" }));
    const card = (await screen.findByText("Data Analyst Intern")).closest("div.rounded-card") as HTMLElement;
    expect(within(card).getByText("Live job · Remotive")).toBeInTheDocument();
    expect(within(card).getByRole("link", { name: /Apply on Remotive/ })).toHaveAttribute("href", "https://remotive.com/remote-jobs/REM-1");
    expect(within(card).queryByRole("button", { name: "Apply" })).not.toBeInTheDocument();
    expect(within(card).getByText("SQL · on your profile")).toBeInTheDocument();
    expect(screen.getByText("Arbeitnow: 1 · stale")).toBeInTheDocument();
    expect(screen.getByText(/temporarily unavailable/)).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText("Source"), "Arbeitnow");
    expect(screen.queryByText("Data Analyst Intern")).not.toBeInTheDocument();
    expect(screen.getByText("Junior Data Engineer")).toBeInTheDocument();
  });
});
