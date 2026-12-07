/** Page tests: each module page renders the right controls for a role and calls the right endpoint. */
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as endpoints from "@/api/endpoints";
import * as modules from "@/api/modules";
import type { AssistantQuestion, AssistantStatus, Evaluation, Listing, Recommendation } from "@/api/modules";
import type { AssistantAnswer } from "@/api/types";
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

describe("Assistant (P06)", () => {
  const reply = (extra: Partial<AssistantAnswer>): AssistantAnswer => ({
    answer: "", source: null, mode: "llm", confident: false, kind: "answer", basis: "general", question_id: null, ...extra,
  });
  const openDrawer = async () => {
    await userEvent.click(screen.getAllByRole("button", { name: /assistant/i })[0]);
    return screen.findByRole("dialog", { name: "Assistant" });
  };
  const askIn = (dialog: HTMLElement, q: string) => userEvent.type(within(dialog).getByLabelText("Your question"), `${q}{Enter}`);

  it("labels each answer by what it rests on; the approved text is one click away (P6-01)", async () => {
    as("student");
    vi.spyOn(endpoints.api, "askAssistant")
      .mockResolvedValueOnce(reply({
        answer: "The university confirms it after the employer's offer.", basis: "approved", confident: true, faq_id: "FAQ-02",
        source: "FAQ-02: Binder shared data", approved_text: [{ faq_id: "FAQ-02", answer: "A recommendation is decision support only." }],
      }))
      .mockResolvedValueOnce(reply({ answer: "Many placements are paid, but it isn't an official answer.", kind: "handoff", question_id: "Q-001" }))
      .mockResolvedValueOnce(reply({ answer: "Jira is a tool teams use to track work. Keep going!" }));
    renderApp();
    const dialog = await openDrawer();

    await askIn(dialog, "Who approves my placement?");
    expect(await within(dialog).findByText("FAQ-02: Binder shared data")).toBeInTheDocument();
    expect(within(dialog).getByText("AI-written from approved text")).toBeInTheDocument();
    await userEvent.click(within(dialog).getByText("Show the approved answer"));
    expect(within(dialog).getByText("A recommendation is decision support only.")).toBeVisible();
    expect(within(dialog).queryByText(/Sent to coordinator/)).not.toBeInTheDocument();

    await askIn(dialog, "Are co-op students paid?");
    expect(await within(dialog).findByText("Sent to coordinator · Q-001")).toBeInTheDocument();
    expect(within(dialog).getByText("General guidance — not an approved programme answer")).toBeInTheDocument();

    await askIn(dialog, "What is Jira?");
    expect(await within(dialog).findByText(/Jira is a tool/)).toBeInTheDocument();
    expect(within(dialog).getAllByText("General guidance — not an approved programme answer")).toHaveLength(2);
    expect(within(dialog).getAllByText(/Sent to coordinator/)).toHaveLength(1); // only a real hand-over says so
    expect(within(dialog).queryByText(/never guess/)).not.toBeInTheDocument();
  });

  it("keeps a failed question in the chat with Try again, and no error toast", async () => {
    as("student");
    const ask = vi.spyOn(endpoints.api, "askAssistant")
      .mockRejectedValueOnce(new Error("Service unavailable"))
      .mockResolvedValueOnce(reply({ answer: "Yes. Placements are on site.", mode: "retrieval", basis: "approved", source: "FAQ-13 source" }));
    renderApp();
    const dialog = await openDrawer();
    await askIn(dialog, "Are placements on site?");
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Couldn't get an answer: Service unavailable");
    expect(screen.queryByText("Not done")).not.toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Try again" }));
    expect(await within(dialog).findByText("Yes. Placements are on site.")).toBeInTheDocument();
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
    expect(ask).toHaveBeenNthCalledWith(2, "Are placements on site?", "student", "COOP-B001");
    expect(within(dialog).getAllByText("Are placements on site?")).toHaveLength(1); // the question is not repeated
  });

  it("shows the student the coordinator's reply in the chat and on the page", async () => {
    as("student");
    const answered: AssistantQuestion = {
      question_id: "Q-001", question: "Are co-op students paid?", asked_by_role: "student", student_id: "COOP-B001", reason: "policy",
      count: 1, last_asked_at: "2026-12-06T10:00:00Z", status: "answered", reply: "Pay depends on the employer's offer.", replied_by: "Sara Al Hammadi",
    };
    const questions = vi.spyOn(modules.assistant, "questions").mockResolvedValue([answered]);
    renderApp("/assistant");
    expect(await screen.findByRole("tab", { name: "Your questions (1)" })).toBeInTheDocument();
    const dialog = await openDrawer();
    expect(await within(dialog).findByText("Pay depends on the employer's offer.")).toBeVisible();
    expect(within(dialog).getByText(/Your questions for the coordinator \(1\) · 1 answered/)).toBeInTheDocument();
    expect(questions).toHaveBeenCalledWith("", "COOP-B001");
  });

  it("shows the coordinator today's model calls and the note for the current mode", async () => {
    as("coordinator");
    const status: AssistantStatus = {
      mode: "llm", model: "test-model", approved_entries: 19, llm_enabled: true, llm_calls_today: 12, daily_cap: 300, per_minute: 8,
      note: "A model rephrases the approved answers and cites them.", setup_hint: null,
    };
    vi.spyOn(modules.assistant, "status").mockResolvedValue(status);
    vi.spyOn(modules.assistant, "questions").mockResolvedValue([]);
    vi.spyOn(modules.assistant, "entries").mockResolvedValue([]);
    vi.spyOn(modules.assistant, "faq").mockResolvedValue([]);
    renderApp("/assistant");
    expect(await screen.findByText(/A model rephrases the approved answers/)).toBeInTheDocument();
    expect(screen.getByText("12 of 300")).toBeInTheDocument();
    expect(await screen.findByText("Nothing waiting.")).toBeInTheDocument();
  });

  it("says when the approved answers fail to load and offers Try again", async () => {
    as("student");
    vi.spyOn(modules.assistant, "faq").mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce([]);
    renderApp("/assistant");
    expect(await screen.findByText("Couldn't load the approved answers: offline")).toBeInTheDocument();
    expect(screen.queryByText(/Model calls today/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("No approved answers yet.")).toBeInTheDocument();
  });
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
    expect(await screen.findByText("EV-0001 · Layla Hassan")).toBeInTheDocument();
    expect(screen.getByText("Demonstrated")).toBeInTheDocument();
    const titles = screen.getAllByText(/^(Version \d submitted|Maya Chen: .*)$/).map((el) => el.textContent);
    expect(titles).toEqual(["Version 1 submitted", "Maya Chen: revision", "Version 2 submitted", "Maya Chen: demonstrated"]);
    expect(screen.getByText(/To do → In progress/)).toHaveTextContent("OPS-101 To do → In progress · owner Layla Hassan");
    expect(screen.getByText(/Started cleaning the gate data/)).toBeInTheDocument();
  });

  const gap = (extra: Partial<modules.PrepGap> = {}): modules.PrepGap => ({
    gap_id: "GAP-0001", student_id: "COOP-B001", skill_id: "SK-JIRA", skill_name: "Jira", module_id: "MOD-JIRA-101", module_title: jira.title, module_status: "full",
    source: "P05", reason: "Required for OP-028", opportunity_id: "OP-028", status: "open", created_at: day, skill_status: "none", skill_status_label: "Not yet demonstrated",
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
    expect(await screen.findByText("Not yet demonstrated")).toBeInTheDocument();
    expect(screen.queryByText("None")).not.toBeInTheDocument();
    expect(screen.getByText("Preparation modules (3)")).toBeInTheDocument();
    expect(screen.getAllByText("Outline · in development")).toHaveLength(2);
    await userEvent.click(screen.getByRole("button", { name: "Show Querying data with SQL" }));
    expect(await screen.findByText("Outline · in development", { selector: "p" })).toBeInTheDocument();
    expect(screen.getByText("Outline task")).toBeInTheDocument();
  });

  it("locks the practice board while the evidence is with the reviewer (P06-X)", async () => {
    as("student");
    vi.spyOn(modules.p06, "plan").mockResolvedValue(plan());
    vi.spyOn(modules.p06, "modules").mockResolvedValue([jira, ...outlines]);
    vi.spyOn(modules.p06, "board").mockResolvedValue({
      items: [{ key: "OPS-101", summary: "Clean the gate data", assignee: "Layla Hassan", status: "done" }], log: [],
      people: ["Layla Hassan", "Omar Saleh"], locked: "EV-0001 is with the reviewer, so the board is locked until the decision.",
    });
    renderApp("/preparation");
    await userEvent.click(await screen.findByRole("tab", { name: "2 · Practise on the board" }));
    expect(await screen.findByText(/Board locked: EV-0001 is with the reviewer/)).toBeInTheDocument();
    expect(screen.getByLabelText("Owner of OPS-101")).toBeDisabled();
    expect(screen.queryByRole("button", { name: /Add/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /In progress/ })).not.toBeInTheDocument();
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
});

describe("Records (shared)", () => {
  const event = { id: "1", at: "2026-11-23T10:00:00Z", module: "P06", actor_name: "Layla Hassan", actor_role: "student", action: "board_item_moved", ref: "COOP-B001", text: "Layla Hassan moved OPS-101 from todo to inprogress" };

  it("lists what is working, simulated, manual or deferred", async () => {
    as("coordinator");
    vi.spyOn(modules.records, "handoffs").mockResolvedValue([]);
    vi.spyOn(modules.records, "events").mockResolvedValue([event]);
    renderApp("/records");
    expect(await screen.findByText(/data dictionary v4/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "Feature status" }));
    for (const status of ["Working", "Simulated", "Manual", "Deferred"])
      expect(screen.getByRole("heading", { name: new RegExp(`^${status}`) })).toBeInTheDocument();
    const simulated = screen.getByRole("heading", { name: /^Simulated/ }).closest("section")!;
    expect(within(simulated).getByText("Learning agreement signatures")).toBeInTheDocument();
    expect(within(simulated).getByText("Sign-in and roles")).toBeInTheDocument();
  });

  it("says when nothing matches the filter, and keeps Export off until the records load", async () => {
    as("coordinator");
    vi.spyOn(modules.records, "handoffs").mockReturnValue(new Promise(() => {}));
    vi.spyOn(modules.records, "events").mockResolvedValue([event]);
    renderApp("/records");
    expect(await screen.findByRole("button", { name: "Export JSON" })).toBeDisabled();
    await userEvent.click(screen.getByRole("tab", { name: "Activity log" }));
    expect(await screen.findByText(event.text)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Export JSON" })).toBeEnabled();
    await userEvent.type(screen.getByLabelText("Filter the activity log"), "zzz");
    expect(screen.getByText("No events match “zzz”.")).toBeInTheDocument();
  });

  it("names a failed load and offers Try again", async () => {
    as("coordinator");
    vi.spyOn(modules.records, "handoffs").mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce([]);
    vi.spyOn(modules.records, "events").mockResolvedValue([]);
    renderApp("/records");
    expect(await screen.findByText("Couldn't load the handoff records: offline")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("No handoffs yet.")).toBeInTheDocument();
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

describe("Co-op placement (P07)", () => {
  const record = (extra: Partial<modules.P07Record> = {}): modules.P07Record => ({
    student_id: "COOP-B001", display_name: "Layla Hassan", today: "2027-06-02",
    outcomes: [{ outcome_id: "LO1", name: "Apply analysis" }, { outcome_id: "LO3", name: "Teamwork" }],
    advisors: [{ id: "ADV-1", name: "Advisor One" }], readiness: { demonstrated: [], in_progress: [] },
    placement: {
      placement_id: "PL-0001", employer_name: "Emirates Group", role: "Aviation Analytics Intern", location: "Dubai",
      period_start: "2027-02-01", period_end: "2027-05-31", supervisor_name: "R. Khan", supervisor_contact: null,
      academic_advisor: "Advisor One", confirmed_by: "Sara Al Hammadi", received_at: "2026-12-14", opportunity_id: "OP-028", application_id: "APP-1",
    },
    period: { label: "Period 1", start: "2027-02-01", end: "2027-05-31" },
    agreement: { goals: [], status: "agreed", signoffs: { student: "2027-02-02", supervisor: "2027-02-03", advisor: "2027-02-04" } },
    logs: [], milestones: [], actions: [], final: { employer: null, advisor: null }, counts: { logs_awaiting_supervisor: 0, overdue_actions: 0 },
    evidence: [
      { evidence_id: "EV-0001", title: "Jira board (reviewed in P06)", date: "2026-11-28", source: "P06", in_period: false, usable: true },
      { evidence_id: "EV-0101", title: "OTP dashboard v1", date: "2027-02-18", source: "Student", in_period: true, usable: true },
      { evidence_id: "EV-0105", title: "Night-shift plan (Period 2)", date: "2027-06-02", source: "Student", in_period: false, usable: false },
    ],
    judgements: [
      { outcome_id: "LO1", name: "Apply analysis", level: "developing", evidence: ["EV-0101"], by: "Advisor One", at: "2027-03-15", evidence_missing: false },
      { outcome_id: "LO3", name: "Teamwork", level: "none", evidence: [], by: null, at: null, evidence_missing: true },
    ],
    ...extra,
  });

  it("lets the advisor pick only evidence from this period, and says 'Not yet evidenced' instead of 'None' (P07 AC4)", async () => {
    as("advisor");
    vi.spyOn(modules.p07, "record").mockResolvedValue(record());
    const judge = vi.spyOn(modules.p07, "judge").mockResolvedValue({} as never);
    renderApp("/placement");
    await userEvent.click(await screen.findByRole("tab", { name: /Progress & actions/ }));
    const lo3 = screen.getByText("Teamwork", { selector: "li *" }).closest("li")!;
    expect(within(lo3).getByText("Not yet evidenced")).toBeInTheDocument();
    expect(screen.queryByText("None")).not.toBeInTheDocument();
    await userEvent.click(within(lo3).getByRole("button", { name: "Record judgement" }));
    expect(within(lo3).getByRole("checkbox", { name: "EV-0101" })).toBeInTheDocument();
    expect(within(lo3).getByRole("checkbox", { name: "EV-0001 (reviewed in P06)" })).toBeInTheDocument();
    expect(within(lo3).queryByRole("checkbox", { name: /EV-0105/ })).not.toBeInTheDocument();
    expect(within(lo3).getByText("Not usable for Period 1: EV-0105 (2 Jun 2027)")).toBeInTheDocument();
    await userEvent.click(within(lo3).getByRole("checkbox", { name: "EV-0101" }));
    await userEvent.click(within(lo3).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(judge).toHaveBeenCalledWith("PL-0001", "LO3", "developing", ["EV-0101"]));
  });

  it("shows a log's history in recording order when it all happened on one day (P07 AC1)", async () => {
    as("student");
    const day = "2027-02-18";
    vi.spyOn(modules.p07, "record").mockResolvedValue(record({
      logs: [{
        log_id: "LOG-01", week: 3, date: day, goal_id: "G1", status: "acknowledged", period: "P1",
        versions: [{ v: 1, seq: 1, at: day, text: "First version of the entry.", evidence: [] }, { v: 2, seq: 3, at: day, text: "Revised entry.", evidence: [] }],
        feedback: [{ seq: 2, at: day, by: "R. Khan", type: "request", text: "Say who uses it." }, { seq: 4, at: day, by: "R. Khan", type: "note", text: "Acknowledged." }],
      }],
    }));
    renderApp("/placement");
    await userEvent.click(await screen.findByRole("tab", { name: /Logbook/ }));
    const titles = (await screen.findAllByText(/^(Version \d|R\. Khan: .*)$/)).map((el) => el.textContent);
    expect(titles).toEqual(["Version 1", "R. Khan: asked for more detail", "Version 2", "R. Khan: note"]);
  });

  it("names the period on the final review and keeps plain level words", async () => {
    as("advisor");
    vi.spyOn(modules.p07, "record").mockResolvedValue(record({
      final: { employer: null, advisor: { by: "Advisor One", at: "2027-06-02", outcomes: { LO1: "achieved", LO3: "none" }, summary: "Strong period.", next_goal: "Own one analysis" } },
    }));
    renderApp("/placement");
    await userEvent.click(await screen.findByRole("tab", { name: "Final review" }));
    expect(screen.getByText(/For Period 1 \(1 Feb 2027 – 31 May 2027\)/)).toBeInTheDocument();
    expect(screen.getByText("LO3: Not yet evidenced")).toBeInTheDocument();
  });

  it("keeps the final review and employer feedback closed until the period ends (P07-EXC)", async () => {
    as("advisor");
    vi.spyOn(modules.p07, "record").mockResolvedValue(record({ today: "2027-03-18" }));
    const finalReview = vi.spyOn(modules.p07, "finalReview");
    renderApp("/placement");
    await userEvent.click(await screen.findByRole("tab", { name: "Final review" }));
    expect(screen.getByText(/The final review opens at the end of Period 1, on 31 May 2027/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Record final review" })).not.toBeInTheDocument();
    expect(finalReview).not.toHaveBeenCalled();
  });

  it("opens the final review on the last day of the period", async () => {
    as("advisor");
    vi.spyOn(modules.p07, "record").mockResolvedValue(record({ today: "2027-05-31" }));
    renderApp("/placement");
    await userEvent.click(await screen.findByRole("tab", { name: "Final review" }));
    expect(screen.getByRole("button", { name: "Record final review" })).toBeInTheDocument();
  });

  it("says when the record fails to load and offers Try again", async () => {
    as("student");
    vi.spyOn(modules.p07, "record").mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(record());
    renderApp("/placement");
    expect(await screen.findByText("Couldn't load the placement record: offline")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/Aviation Analytics Intern · Emirates Group/)).toBeInTheDocument();
  });

  it("names the next step and whose move it is, and opens the tab where it is done", async () => {
    as("student");
    const step = { status: "log_revision", text: "The supervisor asked for more detail on LOG-02. The student revises the entry.", owners: ["student" as const] };
    vi.spyOn(modules.p07, "record").mockResolvedValue(record({ next_step: step }));
    renderApp("/placement");
    expect(await screen.findByText(step.text)).toBeInTheDocument();
    expect(screen.getByText("Your move")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Open Logbook" }));
    expect(await screen.findByText("New log entry")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open Logbook" })).not.toBeInTheDocument();
  });

  it("tells other roles who the step is waiting for", async () => {
    as("supervisor");
    vi.spyOn(modules.p07, "record").mockResolvedValue(record({
      next_step: { status: "agreement_signoff", text: "Waiting for the supervisor and the academic advisor to agree the learning agreement.", owners: ["supervisor", "advisor"] },
    }));
    renderApp("/placement");
    expect(await screen.findByText("Your move")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Open Learning agreement" }));
    expect(screen.getByText("Simulated · no e-signature")).toBeInTheDocument();
  });

  it("lists the advisor's own placements with their next step, and opens another student's (P7-02)", async () => {
    as("advisor");
    const row = (student_id: string, display_name: string, status: string, text: string): modules.P07PlacementSummary => ({
      placement_id: `PL-${student_id.slice(-3)}`, student_id, display_name, employer_name: "Emirates Group", role: "Aviation Analytics Intern",
      period_start: "2027-02-01", period_end: "2027-05-31", academic_advisor: "Dr. Ahmed Youssef", agreement_status: "agreed",
      counts: { logs_awaiting_supervisor: status === "log_acknowledgement" ? 1 : 0, overdue_actions: 0 }, next_step: { status, text, owners: ["supervisor"] },
    });
    const list = vi.spyOn(modules.p07, "placements").mockResolvedValue([
      row("COOP-B001", "Layla Hassan", "period_ended", "Period 1 has ended: the academic advisor records the final review."),
      row("COOP-B002", "Omar Saleh", "log_acknowledgement", "Waiting for the supervisor: LOG-07. Acknowledge each entry or ask for more detail."),
    ]);
    const rec = vi.spyOn(modules.p07, "record").mockResolvedValue(record());
    renderApp("/placement");
    expect(await screen.findByText("Your placements (2)")).toBeInTheDocument();
    expect(list).toHaveBeenCalledWith("advisor", "Dr. Ahmed Youssef");
    expect(screen.getByText("Waiting for the supervisor: LOG-07. Acknowledge each entry or ask for more detail.")).toBeInTheDocument();
    expect(screen.getByText("1 awaiting the supervisor")).toBeInTheDocument();
    expect(screen.getByText("Shown below")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Open Omar Saleh" }));
    await waitFor(() => expect(rec).toHaveBeenCalledWith("COOP-B002", "advisor"));
  });

  it("traces each goal through the period and lists evidence outside it (P07 final review)", async () => {
    as("advisor");
    const day = (d: string) => ({ at: d, text: "Entry text with enough words to count as a log.", evidence: [] });
    vi.spyOn(modules.p07, "placements").mockResolvedValue([]);
    vi.spyOn(modules.p07, "record").mockResolvedValue(record({
      agreement: {
        status: "agreed", signoffs: { student: "2027-02-02", supervisor: "2027-02-03", advisor: "2027-02-04" },
        goals: [{ goal_id: "G1", text: "Build a weekly on-time-performance dashboard", outcomes: ["LO1", "LO2"] },
                { goal_id: "G2", text: "Present one analysis to the station operations meeting", outcomes: ["LO2", "LO3"] },
                { goal_id: "G3", text: "Keep a weekly reflective log on professional practice", outcomes: ["LO4", "LO3"] }],
      },
      outcomes: [{ outcome_id: "LO1", name: "Apply analysis" }, { outcome_id: "LO2", name: "Communicate" }, { outcome_id: "LO3", name: "Teamwork" }, { outcome_id: "LO4", name: "Reflect" }],
      logs: [
        { log_id: "LOG-01", week: 2, date: "2027-02-11", goal_id: "G1", status: "acknowledged", period: "P1", versions: [{ v: 1, seq: 1, ...day("2027-02-11") }], feedback: [] },
        { log_id: "LOG-02", week: 3, date: "2027-02-18", goal_id: "G1", status: "acknowledged", period: "P1", versions: [{ v: 1, seq: 1, ...day("2027-02-18") }, { v: 2, seq: 3, ...day("2027-02-21") }], feedback: [] },
        { log_id: "LOG-06", week: 18, date: "2027-06-02", goal_id: "G1", status: "submitted", period: "P2", versions: [{ v: 1, seq: 1, ...day("2027-06-02") }], feedback: [] },
        { log_id: "LOG-03", week: 6, date: "2027-03-11", goal_id: "G3", status: "acknowledged", period: "P1", versions: [{ v: 1, seq: 1, ...day("2027-03-11") }], feedback: [] },
      ],
      actions: [{ action_id: "ACT-01", text: "Agree a date to present", owner: "supervisor", due: "2027-03-10", status: "closed", closure: "Date agreed", closed_at: "2027-03-19", created_by: "Dr. Ahmed Youssef", overdue: false }],
      evidence: [
        { evidence_id: "EV-0101", title: "OTP dashboard v1", date: "2027-02-18", source: "Student", in_period: true, usable: true },
        { evidence_id: "EV-0102", title: "Supervisor email", date: "2027-03-04", source: "Supervisor", in_period: true, usable: true },
        { evidence_id: "EV-0104", title: "Peer feedback", date: "2027-05-02", source: "Peer", in_period: true, usable: true },
        { evidence_id: "EV-0105", title: "Night-shift plan (Period 2 work)", date: "2027-06-02", source: "Student", in_period: false, usable: false },
      ],
      judgements: [
        { outcome_id: "LO1", name: "Apply analysis", level: "achieved", evidence: ["EV-0101", "EV-0102"], by: "Dr. Ahmed Youssef", at: "2027-06-01", evidence_missing: false },
        { outcome_id: "LO2", name: "Communicate", level: "achieved", evidence: ["EV-0101"], by: "Dr. Ahmed Youssef", at: "2027-06-01", evidence_missing: false },
        { outcome_id: "LO3", name: "Teamwork", level: "developing", evidence: ["EV-0104"], by: "Dr. Ahmed Youssef", at: "2027-06-01", evidence_missing: false },
        { outcome_id: "LO4", name: "Reflect", level: "none", evidence: [], by: null, at: null, evidence_missing: true },
      ],
    }));
    renderApp("/placement");
    await userEvent.click(await screen.findByRole("tab", { name: "Final review" }));
    const g1 = screen.getByRole("list", { name: "Goal G1 trace" });
    expect(within(g1).getByText("G1 agreed 4 Feb 2027")).toBeInTheDocument();
    expect(within(g1).getByText("LOG-01, LOG-02 · LOG-02 revised after feedback · 2 of 2 acknowledged")).toBeInTheDocument();
    expect(within(g1).getByText("ACT-01 closed")).toBeInTheDocument();
    expect(within(g1).getByText("LO1: EV-0101, EV-0102 · LO2: EV-0101")).toBeInTheDocument();
    expect(within(g1).getByText("Next")).toBeInTheDocument(); // the final review is the current step
    await userEvent.click(screen.getByRole("button", { name: "G3" }));
    const g3 = screen.getByRole("list", { name: "Goal G3 trace" });
    expect(within(g3).getByText("LO4: evidence missing · LO3: EV-0104")).toBeInTheDocument();
    expect(within(g3).getByText("Needs evidence")).toBeInTheDocument();
    expect(screen.getByText("Evidence outside this period")).toBeInTheDocument();
    const outside = screen.getByText(/Night-shift plan \(Period 2 work\)/).closest("ul")!;
    expect(within(outside).getByText("EV-0105")).toBeInTheDocument();
    expect(within(outside).queryByText("EV-0101")).not.toBeInTheDocument();
  });

  it("names the skills P06 reviewed, as the Profile does, instead of showing skill IDs (readiness)", async () => {
    as("student");
    vi.spyOn(modules.p07, "record").mockResolvedValue(record({
      readiness: { demonstrated: [{ skill_id: "SK-JIRA", evidence_id: "EV-0001", review_date: "2026-11-27" }], in_progress: ["SK-SQL"] },
    }));
    renderApp("/placement");
    expect(await screen.findByText("Still preparing: SQL")).toBeInTheDocument(); // waits for the skill names
    const jira = screen.getByTitle("SK-JIRA");
    expect(jira).toHaveTextContent(/^Jira\s*· Reviewed$/);
    expect(jira.closest("li")).toHaveTextContent(/EV-0001 · 27 Nov 2026$/);
    expect(screen.queryByText(/SK-(JIRA|SQL)/)).not.toBeInTheDocument();
  });
});

describe("Demo menu (shared)", () => {
  it("shows the date and scenario read-only on a shared link, where only the presenter can reset", async () => {
    as("student");
    vi.spyOn(endpoints.api, "demoSettings").mockResolvedValue({ today: "2027-03-18", scenario: "midpoint", controls: false });
    const reset = vi.spyOn(endpoints.api, "resetScenario");
    renderApp("/");
    await userEvent.click(await screen.findByRole("button", { name: /midpoint \(demo date and scenario\)/ }));
    expect(await screen.findByText(/Demo controls are off on this link/)).toBeInTheDocument();
    const resetItem = screen.getByRole("menuitem", { name: "Reset this scenario" });
    expect(resetItem).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("menuitemradio", { name: /Fresh/ })).toHaveAttribute("aria-disabled", "true");
    expect(reset).not.toHaveBeenCalled();
  });
});
