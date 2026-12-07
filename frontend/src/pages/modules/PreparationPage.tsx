import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { BookOpen, Check, ClipboardCheck, GraduationCap, KanbanSquare, Library, Plus } from "lucide-react";
import { useState } from "react";
import { p06, type Board, type ChainStep, type Module, type Submission } from "@/api/modules";
import type { Role } from "@/api/types";
import { ErrorNote, Field, Input, InlineForm, Loading, NativeSelect, Notice, Section, StatusBadge, TextArea, Timeline, fmtDate, statusLabel, useAction, useSkillNames } from "@/components/kit";
import { NextStepBanner } from "@/components/NextStepBanner";
import { Badge, Button, Card, EmptyState, Tabs, TabsContent, TabsList, TabsTrigger, type Tone } from "@/components/ui";
import { useDemo } from "@/context/DemoContext";
import { cn } from "@/lib/cn";

/** Skill status in the backend's words (skill_status_label / status_label), never the raw value ("none"). The colours
 * are the shared StatusBadge's (kit.tsx STATUS_TONES), so a status looks the same on every team's page. */
const SKILL_TONES: Record<string, Tone> = { none: "neutral", submitted: "blue", revision: "warn", not_yet: "bad", demonstrated: "ok" };
const SkillBadge = ({ status, label }: { status: string; label: string }) => <Badge tone={SKILL_TONES[status] ?? "neutral"}>{label}</Badge>;
/** The module tab that holds the student's next step (backend preparation/service.py next_step kinds). */
const STEP_TABS: Record<string, string> = { learn: "learn", practise: "board", revise: "submit", retry: "submit", wait: "submit" };
/** Who acts on each next step, for the "Your move" / "Waiting for" part of the shared banner. "none" (no gaps yet) and
 * "done" have nobody to wait for. */
const STEP_OWNERS: Record<string, Role[]> = {
  learn: ["student"], practise: ["student"], revise: ["student"], retry: ["student"], wait: ["reviewer"], waiting_module: ["coordinator"],
};

export default function PreparationPage() {
  const { role } = useDemo();
  if (role === "reviewer") return <ReviewerPage />;
  if (role === "coordinator" || role === "advisor") return <StaffGaps />;
  return <StudentPlan />;
}

function Chain({ steps }: { steps: ChainStep[] }) {
  return (
    <ol className="grid gap-2 sm:grid-cols-5" aria-label="From gap to demonstrated skill">
      {steps.map((s) => (
        <li key={s.key} className={cn("rounded-ctl border px-3 py-2 text-[12px]",
          s.reached ? "border-ok/30 bg-ok-50" : s.blocked ? "border-warn/30 bg-warn-50" : s.current ? "border-blue bg-blue-50" : "border-line bg-surface")}>
          <div className="flex items-center gap-1.5 font-semibold">
            {s.reached && <Check className="h-3.5 w-3.5 text-ok" aria-hidden />}{s.label}
            <span className="sr-only">{s.reached ? "(done)" : s.blocked ? "(needs action)" : s.current ? "(current step)" : ""}</span>
          </div>
          <div className="text-ink/80">{s.detail}</div>
        </li>
      ))}
    </ol>
  );
}

function StudentPlan() {
  const { studentId } = useDemo();
  const plan = useQuery({ queryKey: ["p06-plan", studentId], queryFn: () => p06.plan(studentId) });
  const modules = useQuery({ queryKey: ["p06-modules"], queryFn: p06.modules });
  const [moduleId, setModuleId] = useState<string | null>(null);
  if (!plan.data || !modules.data) return <Loading />;
  const next = plan.data.next_step;
  const current = modules.data.find((m) => m.module_id === (moduleId ?? next.module_id ?? "MOD-JIRA-101"))!;
  const tab = current.module_id === next.module_id ? STEP_TABS[next.kind] ?? "learn" : "learn";
  return (
    <div className="space-y-5">
      <NextStepBanner text={next.text} owners={STEP_OWNERS[next.kind] ?? []} done={next.kind === "done"}
        tone={["revise", "retry"].includes(next.kind) ? "warn" : "blue"} />
      <Section icon={<GraduationCap className="h-4 w-4" />} title="Preparation plan" subtitle="Gaps arrive from P05 matching (Prepare →) or from the coordinator">
        {plan.data.gaps.length === 0 ? <p className="text-[13px] text-muted">No skill gaps yet. Use “Prepare →” on a gap in Matching.</p> : (
          <div className="space-y-4">
            {plan.data.gaps.map((g) => (
              <div key={g.gap_id} className="space-y-2">
                <div className="flex flex-wrap items-center gap-2 text-[13px]">
                  <strong>{g.skill_name}</strong><span className="font-mono text-[11.5px] text-muted">{g.gap_id}</span>
                  <Badge tone={g.status === "open" ? "warn" : "ok"}>{g.status === "open" ? "Gap open" : "Gap closed"}</Badge>
                  <SkillBadge status={g.skill_status} label={g.skill_status_label} />
                  <span className="text-muted">{g.reason}</span>
                  <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setModuleId(g.module_id)}>Open {g.module_title}</Button>
                </div>
                <Chain steps={g.chain} />
              </div>
            ))}
          </div>
        )}
      </Section>
      <ModulePanel key={current.module_id} module={current} initialTab={tab} resourceDone={plan.data.resources[current.module_id]}
        submission={plan.data.submissions.find((s) => s.module_id === current.module_id)} />
      <Catalogue modules={modules.data} current={current.module_id} onOpen={setModuleId} />
    </div>
  );
}

/** Every P06 module, ready or still an outline, so the SQL and visualisation plans are visible before a gap exists. */
function Catalogue({ modules, current, onOpen }: { modules: Module[]; current?: string; onOpen?: (moduleId: string) => void }) {
  const { data: names } = useSkillNames();
  return (
    <Section icon={<Library className="h-4 w-4" />} title={`Preparation modules (${modules.length})`} subtitle="Jira is ready to use; the outlines are still in development">
      <ul className="divide-y divide-line">
        {modules.map((m) => (
          <li key={m.module_id} className="flex flex-wrap items-start gap-x-3 gap-y-1.5 py-2.5 text-[13px] first:pt-0 last:pb-0">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <strong>{m.title}</strong> <span className="text-muted">{names?.[m.skill_id] ?? m.skill_id}</span>
                {m.status === "full" ? <Badge tone="ok">Ready</Badge> : <Badge tone="neutral">Outline · in development</Badge>}
              </div>
              <p className="mt-0.5 text-ink/80">{m.outcome}</p>
            </div>
            {onOpen && (m.module_id === current ? <Badge tone="blue">Showing</Badge>
              : <Button size="sm" variant="secondary" onClick={() => onOpen(m.module_id)}>Show {m.title}</Button>)}
          </li>
        ))}
      </ul>
    </Section>
  );
}

function ModulePanel({ module: m, initialTab, resourceDone, submission }: { module: Module; initialTab: string; resourceDone?: string; submission?: Submission }) {
  const { studentId } = useDemo();
  const action = useAction();
  if (m.status !== "full")
    return <Section icon={<BookOpen className="h-4 w-4" />} title={m.title} subtitle="Outline · in development"><p className="text-[13px]">{m.outcome}</p><p className="mt-2 text-[13px] text-muted">{m.task}</p></Section>;
  return (
    <Tabs defaultValue={initialTab} className="space-y-4">
      <TabsList>
        <TabsTrigger value="learn">1 · Learn</TabsTrigger><TabsTrigger value="board">2 · Practise on the board</TabsTrigger><TabsTrigger value="submit">3 · Submit evidence</TabsTrigger>
      </TabsList>
      <TabsContent value="learn">
        <Section icon={<BookOpen className="h-4 w-4" />} title={m.resource?.title ?? m.title} subtitle={`${m.title} · about ${m.resource?.minutes} minutes`}
          action={resourceDone ? <Badge tone="ok">Completed {fmtDate(resourceDone)}</Badge> : undefined}>
          <p className="mb-3 text-[13px]"><strong>Learning outcome:</strong> {m.outcome}</p>
          <div className="grid gap-3 md:grid-cols-2">
            {m.resource?.parts.map((p) => <div key={p.heading} className="rounded-ctl bg-bg p-3 text-[13px]"><div className="font-semibold">{p.heading}</div><p className="mt-1 text-ink/85">{p.text}</p></div>)}
          </div>
          {!resourceDone && <Button className="mt-4" variant="primary" size="sm" disabled={action.pending} onClick={() => action.run(() => p06.completeResource(studentId, m.module_id), "Activity complete. The skill is not demonstrated until it is reviewed.")}>Mark resource complete</Button>}
          <p className="mt-2 text-[12px] text-muted">Finishing the reading is recorded as activity only. It never marks the skill as demonstrated.</p>
        </Section>
      </TabsContent>
      <TabsContent value="board"><JiraBoard task={m.task} /></TabsContent>
      <TabsContent value="submit"><EvidenceForm module={m} submission={submission} /></TabsContent>
    </Tabs>
  );
}

const COLUMNS: { key: Board["items"][number]["status"]; label: string }[] = [{ key: "todo", label: "To do" }, { key: "inprogress", label: "In progress" }, { key: "done", label: "Done" }];

function JiraBoard({ task }: { task: string }) {
  const { studentId } = useDemo();
  const board = useQuery({ queryKey: ["p06-board", studentId], queryFn: () => p06.board(studentId) });
  const action = useAction();
  const [moving, setMoving] = useState<{ key: string; to: string } | null>(null);
  const [summary, setSummary] = useState("");
  if (!board.data) return <Loading />;
  const people = board.data.people ?? ["Layla Hassan", "Omar Saleh", "Priya Nair"];
  return (
    <Section icon={<KanbanSquare className="h-4 w-4" />} title="Practice board (simulated Jira)" subtitle={task}>
      <div className="grid gap-3 md:grid-cols-3">
        {COLUMNS.map((col, ci) => (
          <div key={col.key} className="rounded-card bg-bg p-2.5">
            <div className="mb-2 px-1 text-[12px] font-semibold tracking-wide text-muted uppercase">{col.label}</div>
            <div className="space-y-2">
              {board.data.items.filter((i) => i.status === col.key).map((it) => (
                <div key={it.key} className="rounded-ctl border border-line bg-surface p-2.5 text-[13px] shadow-sm">
                  <div className="font-mono text-[11px] text-muted">{it.key}</div>
                  <div className="font-medium">{it.summary}</div>
                  <NativeSelect aria-label={`Owner of ${it.key}`} className="mt-2 h-8 text-[12.5px]" value={it.assignee}
                    onChange={(e) => { const who = e.target.value; action.run(() => p06.assign(studentId, it.key, who), `${it.key} owner: ${who || "unassigned"}`); }}>
                    <option value="">Unassigned</option>{people.map((p) => <option key={p}>{p}</option>)}
                  </NativeSelect>
                  <div className="mt-2 flex gap-1.5">
                    {ci > 0 && <Button size="sm" variant="ghost" onClick={() => setMoving({ key: it.key, to: COLUMNS[ci - 1].key })}>← {COLUMNS[ci - 1].label}</Button>}
                    {ci < 2 && <Button size="sm" variant="secondary" onClick={() => setMoving({ key: it.key, to: COLUMNS[ci + 1].key })}>{COLUMNS[ci + 1].label} →</Button>}
                  </div>
                  {moving?.key === it.key && (
                    <div className="mt-2"><InlineForm label="Why does it move? (3+ words)" button="Move" pending={action.pending}
                      onSubmit={(t) => action.run(() => p06.move(studentId, it.key, moving.to, t), `${it.key} moved`, () => setMoving(null))} /></div>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); action.run(() => p06.addItem(studentId, summary), "Item created. Give it an owner.", () => setSummary("")); }}>
        <Input aria-label="New work item summary" value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="New work item, e.g. Check missing gate-time values" />
        <Button type="submit" size="md" disabled={action.pending}><Plus className="h-4 w-4" />Add</Button>
      </form>
      {board.data.log.length > 0 && (
        <details className="mt-3 text-[13px]"><summary className="cursor-pointer text-muted">Move log ({board.data.log.length})</summary>
          <div className="mt-2"><MoveList log={board.data.log} /></div>
        </details>
      )}
    </Section>
  );
}

function EvidenceForm({ module: m, submission }: { module: Module; submission?: Submission }) {
  const { studentId } = useDemo();
  const canSubmit = !submission || ["revision", "not_yet"].includes(submission.status);
  // A revision starts from the last version, so the student changes what the reviewer asked about.
  const [text, setText] = useState(() => (submission && canSubmit ? submission.versions.at(-1)!.explanation : ""));
  const action = useAction();
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  const lastReview = submission?.reviews.at(-1);
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Section icon={<ClipboardCheck className="h-4 w-4" />} title="What the reviewer checks" subtitle={m.module_id}>
        <ul className="space-y-1.5 text-[13px]">{m.checklist.map((c) => <li key={c} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-ok" aria-hidden />{c}</li>)}</ul>
        {canSubmit ? (
          <div className="mt-4 space-y-2">
            {submission && lastReview && <Notice tone="warn"><strong>{lastReview.by}:</strong> {lastReview.comment} Your last version is filled in below: change it to answer this.</Notice>}
            <Field label="Explain your board" hint={`${words} of at least 25 words. A snapshot of your board is attached.`}><TextArea rows={5} value={text} onChange={(e) => setText(e.target.value)} /></Field>
            <Button variant="primary" size="sm" disabled={action.pending} onClick={() => action.run(() => p06.submit(studentId, m.module_id, text), "Sent for review", () => setText(""))}>
              {submission ? `Submit version ${submission.versions.length + 1}` : "Submit for review"}
            </Button>
          </div>
        ) : <Notice tone={submission?.status === "demonstrated" ? "ok" : "blue"}>{submission?.status === "demonstrated" ? "Demonstrated: sent to your profile as reviewed evidence." : "With the reviewer."}</Notice>}
      </Section>
      <Section title="Submission history" subtitle={submission ? `${submission.evidence_id} · ${submission.status_label}` : "Nothing submitted yet"}>
        {submission ? <SubmissionHistory s={submission} /> : <p className="text-[13px] text-muted">Your versions and the reviewer's comments will appear here.</p>}
      </Section>
    </div>
  );
}

function SubmissionHistory({ s }: { s: Submission }) {
  // Versions and reviews alternate (a review needs a submitted version, a new version needs a decision), so pair
  // them by position: a same-day history keeps the order it happened in.
  const items = s.versions.flatMap((v, i) => {
    const r = s.reviews[i];
    return [
      { at: v.at, title: `Version ${v.v} submitted`, body: v.explanation, tone: undefined },
      ...(r ? [{ at: r.at, title: `${r.by}: ${statusLabel(r.decision).toLowerCase()}`, body: `${r.comment} (${r.checklist.filter(Boolean).length}/${r.checklist.length} criteria)`, tone: SKILL_TONES[r.decision] }] : []),
    ];
  });
  return <Timeline items={items.map((i) => ({ title: i.title, meta: fmtDate(i.at), body: i.body, tone: i.tone }))} />;
}

/** Each status move on the practice board: from → to, who owned the item, the reason and the date (P06 AC3). */
function MoveList({ log }: { log: Board["log"] }) {
  if (log.length === 0) return <p className="text-[13px] text-muted">No status moves yet.</p>;
  return (
    <ol className="space-y-1 text-[13px]">
      {log.map((l, i) => (
        <li key={i}>
          <span className="font-mono text-[11.5px]">{l.key}</span> {statusLabel(l.from)} → {statusLabel(l.to)}{l.owner && <span className="text-muted"> · owner {l.owner}</span>}
          <span className="block text-ink/85">“{l.reason}” <span className="text-muted">({fmtDate(l.at)})</span></span>
        </li>
      ))}
    </ol>
  );
}

function ReviewerPage() {
  const q = useQuery({ queryKey: ["p06-queue"], queryFn: p06.queue });
  return (
    <Tabs defaultValue="waiting" className="space-y-4">
      <TabsList className="flex-wrap">
        <TabsTrigger value="waiting">Waiting for review{q.data ? ` (${q.data.length})` : ""}</TabsTrigger>
        <TabsTrigger value="all">All submissions</TabsTrigger>
      </TabsList>
      <TabsContent value="waiting"><ReviewQueue q={q} /></TabsContent>
      <TabsContent value="all"><AllSubmissions /></TabsContent>
    </Tabs>
  );
}

function ReviewQueue({ q }: { q: UseQueryResult<Submission[]> }) {
  if (q.isError) return <ErrorNote error={`Couldn't load the review queue: ${q.error instanceof Error ? q.error.message : String(q.error)}`} />;
  if (!q.data) return <Loading />;
  if (!q.data.length) return <Card><EmptyState icon={<ClipboardCheck className="h-6 w-6" />} title="No evidence waiting for review">Decided submissions are under All submissions.</EmptyState></Card>;
  return <div className="space-y-4">{q.data.map((s) => <ReviewCard key={s.evidence_id} s={s} />)}</div>;
}

/** Decided submissions stay findable, with every version, board move and review (P06 AC4). */
function AllSubmissions() {
  const q = useQuery({ queryKey: ["p06-submissions"], queryFn: () => p06.submissions() });
  if (q.isError) return <ErrorNote error={`Couldn't load the submissions: ${q.error instanceof Error ? q.error.message : String(q.error)}`} />;
  if (!q.data) return <Loading />;
  if (!q.data.length) return <Card><EmptyState icon={<ClipboardCheck className="h-6 w-6" />} title="No submissions yet" /></Card>;
  return (
    <div className="space-y-4">
      {q.data.map((s) => {
        const latest = s.versions.at(-1)!;
        return (
          <Card key={s.evidence_id} className="p-4">
            <SubmissionHeading s={s} meta={`${s.versions.length} version${s.versions.length === 1 ? "" : "s"}`} />
            <div className="mt-3 grid gap-4 text-[13px] lg:grid-cols-2">
              <div><div className={SUBHEAD}>History</div><SubmissionHistory s={s} /></div>
              <div><div className={SUBHEAD}>Board moves in version {latest.v}</div><MoveList log={latest.board.log} /></div>
            </div>
          </Card>
        );
      })}
    </div>
  );
}

const SUBHEAD = "mb-1.5 text-[11.5px] font-semibold tracking-wide text-muted uppercase";

/** The top of a submission card, laid out like the Applications and Opportunities cards: the module as the title with
 * the evidence ID small beside it, the student first in the line below, and the status on the right. */
function SubmissionHeading({ s, meta }: { s: Submission; meta: string }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-[15px] font-semibold">{s.module?.title ?? s.module_id}</h3>
          <span className="font-mono text-[11.5px] text-muted">{s.evidence_id}</span>
        </div>
        <p className="text-[13px] text-muted"><strong className="text-ink">{s.display_name ?? s.student_id}</strong> · {meta}</p>
      </div>
      <SkillBadge status={s.status} label={s.status_label} />
    </div>
  );
}

/** A submission waiting for review. As in the P03 listing queue, the work comes first and the decision form sits in
 * the card's footer. */
function ReviewCard({ s }: { s: Submission }) {
  const m = s.module!;
  const [checks, setChecks] = useState<boolean[]>(m.checklist.map(() => false));
  const [comment, setComment] = useState("");
  const action = useAction();
  const latest = s.versions.at(-1)!;
  const decide = (d: string) => action.run(() => p06.review(s.evidence_id, d, checks, comment),
    d === "demonstrated" ? "Demonstrated: the profile gets reviewed evidence and matching reruns" : d === "revision" ? "Revision requested" : "Recorded as not yet demonstrated");
  return (
    <Card className="p-4">
      <SubmissionHeading s={s} meta={`version ${latest.v} · submitted ${fmtDate(latest.at)}`} />
      <p className="mt-2 rounded-ctl bg-bg px-3 py-2 text-[13px] text-ink/85">{latest.explanation}</p>
      <div className="mt-3 grid gap-4 text-[13px] lg:grid-cols-2">
        <div>
          <div className={SUBHEAD}>Board snapshot</div>
          <ul className="space-y-0.5">{latest.board.items.map((i) => <li key={i.key}><span className="font-mono text-[11.5px]">{i.key}</span> {i.summary} · <em>{i.assignee || "no owner"}</em> · {statusLabel(i.status)}</li>)}</ul>
        </div>
        <div>
          <div className={SUBHEAD}>Status moves ({latest.board.log.length})</div>
          <MoveList log={latest.board.log} />
        </div>
      </div>
      {s.reviews.length > 0 && <div className="mt-3 text-[13px]"><div className={SUBHEAD}>Earlier versions and reviews</div><SubmissionHistory s={s} /></div>}
      <div className="mt-3 space-y-3 border-t border-line pt-3">
        <fieldset>
          <legend className="mb-1 text-[12.5px] font-semibold">Checklist <span className="font-normal text-muted">(all must be met to record demonstrated)</span></legend>
          <div className="grid gap-1 sm:grid-cols-2">
            {m.checklist.map((c, i) => (
              <label key={c} className="flex items-start gap-2 text-[13px]">
                <input type="checkbox" className="mt-1" checked={checks[i]} onChange={() => setChecks(checks.map((x, j) => (j === i ? !x : x)))} />{c}
              </label>
            ))}
          </div>
        </fieldset>
        <Field label="Comment (required for a revision or not yet)"><TextArea value={comment} onChange={(e) => setComment(e.target.value)} /></Field>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" size="sm" disabled={action.pending} onClick={() => decide("demonstrated")}>Demonstrated</Button>
          <Button size="sm" disabled={action.pending} onClick={() => decide("revision")}>Request revision</Button>
          <Button size="sm" disabled={action.pending} onClick={() => decide("not_yet")} className="text-bad">Not yet</Button>
        </div>
      </div>
    </Card>
  );
}

function StaffGaps() {
  const { role, studentId } = useDemo();
  const gaps = useQuery({ queryKey: ["p06-gaps"], queryFn: () => p06.gaps() });
  const modules = useQuery({ queryKey: ["p06-modules"], queryFn: p06.modules });
  const { data: names } = useSkillNames();
  const action = useAction();
  const [skill, setSkill] = useState("SK-VIZ");
  return (
    <div className="space-y-5">
      {role === "coordinator" && (
        <Section title="Enter a gap by hand" subtitle={`For the selected student (${studentId}). P06 has modules for Jira, SQL and data visualisation.`}>
          <div className="grid gap-3 sm:grid-cols-[200px_1fr] sm:items-end">
            <Field label="Skill"><NativeSelect value={skill} onChange={(e) => setSkill(e.target.value)}>{["SK-JIRA", "SK-SQL", "SK-VIZ"].map((s) => <option key={s} value={s}>{names?.[s] ?? s}</option>)}</NativeSelect></Field>
            <InlineForm label="Why it matters" placeholder="e.g. Desirable for OP-028; self-declared only" button="Add gap" pending={action.pending}
              onSubmit={(t) => action.run(() => p06.addGap(studentId, skill, t), "Gap added to the student's plan")} />
          </div>
        </Section>
      )}
      <Section title="All skill gaps">
        {!gaps.data ? <Loading /> : gaps.data.length === 0 ? <p className="text-[13px] text-muted">No gaps yet.</p> : (
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Table (scrolls sideways on small screens)"><table className="w-full min-w-[560px] text-left text-[13px]">
            <thead className="text-[11.5px] tracking-wide text-muted uppercase"><tr><th className="py-1.5">Gap</th><th>Student</th><th>Skill</th><th>Source</th><th>Reason</th><th>Status</th></tr></thead>
            <tbody>{gaps.data.map((g) => (
              <tr key={g.gap_id} className="border-t border-line"><td className="py-2 font-mono text-[12px]">{g.gap_id}</td><td>{g.display_name}</td><td>{g.skill_name}</td><td>{g.source}</td><td>{g.reason}</td><td><StatusBadge status={g.status} /></td></tr>
            ))}</tbody>
          </table></div>
        )}
      </Section>
      {modules.data && <Catalogue modules={modules.data} />}
    </div>
  );
}
