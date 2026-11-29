import { useQuery } from "@tanstack/react-query";
import { Building2, CalendarDays, ClipboardCheck, ExternalLink, Globe, MapPin, Search, Send } from "lucide-react";
import { useMemo, useState } from "react";
import { listings, p01, p04, type FeedStatus, type Listing, type LiveJob } from "@/api/modules";
import { Field, Input, InlineForm, Loading, NativeSelect, Notice, Section, SkillChip, StatusBadge, TextArea, Timeline, fmtDate, useAction, useSkillNames } from "@/components/kit";
import { Badge, Button, Card, EmptyState, OwnerChip, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui";
import { useDemo } from "@/context/DemoContext";

export default function OpportunitiesPage() {
  const { role } = useDemo();
  if (role === "employer") return <EmployerView />;
  if (role === "coordinator") return <CoordinatorView />;
  return <StudentCatalogue />;
}

function ListingCard({ o, children, names }: { o: Listing; children?: React.ReactNode; names?: Record<string, string> }) {
  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-start gap-3">
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blue-50 text-blue"><Building2 className="h-5 w-5" aria-hidden /></div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[15px] font-semibold">{o.title}</h3>
            {o.status && <StatusBadge status={o.status} />}
            <span className="font-mono text-[11.5px] text-muted">{o.opportunity_id} · v{o.version}</span>
          </div>
          <p className="text-[13px] text-muted">{o.employer_name}</p>
          <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-muted">
            <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" aria-hidden />{o.location} · {o.work_mode}</span>
            <span className="inline-flex items-center gap-1"><CalendarDays className="h-3.5 w-3.5" aria-hidden />{o.start_date ? `${fmtDate(o.start_date)} – ${fmtDate(o.end_date)}` : "Dates not set"}</span>
            {o.sector && <span>Sector: {o.sector}</span>}
          </div>
          {o.description && <p className="mt-2 text-[13px] text-ink/85">{o.description}</p>}
          {(o.required_skills.length > 0 || o.desirable_skills.length > 0) && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[12px]">
              {o.required_skills.map((s) => <SkillChip key={s} id={s} names={names} />)}
              {o.desirable_skills.map((s) => <Badge key={s} tone="neutral">{names?.[s] ?? s} · desirable</Badge>)}
            </div>
          )}
          {o.review_reason && <Notice tone="warn"><strong>Coordinator:</strong> {o.review_reason}</Notice>}
        </div>
      </div>
      {children && <div className="mt-3 border-t border-line pt-3">{children}</div>}
    </Card>
  );
}

// ---------------- Student (P04 discovery) ----------------
function StudentCatalogue() {
  const [tab, setTab] = useState("demo");
  return (
    <Tabs value={tab} onValueChange={setTab} className="space-y-4">
      <TabsList>
        <TabsTrigger value="demo">University listings (demo)</TabsTrigger>
        <TabsTrigger value="live">Live jobs</TabsTrigger>
      </TabsList>
      <TabsContent value="demo"><DemoListings /></TabsContent>
      <TabsContent value="live">{tab === "live" && <LiveJobs />}</TabsContent>
    </Tabs>
  );
}

function DemoListings() {
  const { studentId } = useDemo();
  const [q, setQ] = useState("");
  const open = useQuery({ queryKey: ["open-listings", q], queryFn: () => listings.open(q) });
  const mine = useQuery({ queryKey: ["p04-mine", studentId], queryFn: () => p04.mine(studentId) });
  const { data: names } = useSkillNames();
  const [applying, setApplying] = useState<string | null>(null);
  const applied = new Map((mine.data ?? []).map((a) => [a.opportunity_id, a.application_status]));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-muted" aria-hidden />
          <Input aria-label="Search opportunities" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title or employer" className="pl-9" />
        </div>
        <p className="text-[13px] text-muted">Synthetic listings that P03 has published and opened. You apply to these here, and Matching ranks them.</p>
      </div>
      {!open.data ? <Loading /> : open.data.length === 0 ? (
        <Card><EmptyState icon={<Building2 className="h-6 w-6" />} title="No open listings match" /></Card>
      ) : open.data.map((o) => (
        <ListingCard key={o.opportunity_id} o={o} names={names}>
          {applied.has(o.opportunity_id) ? (
            <p className="text-[13px]">Your application: <StatusBadge status={applied.get(o.opportunity_id)!} /></p>
          ) : applying === o.opportunity_id ? (
            <ApplyForm opportunityId={o.opportunity_id} onDone={() => setApplying(null)} />
          ) : (
            <Button variant="primary" size="sm" onClick={() => setApplying(o.opportunity_id)}><Send className="h-3.5 w-3.5" />Apply</Button>
          )}
        </ListingCard>
      ))}
    </div>
  );
}

const FEED_TONE: Record<FeedStatus, "ok" | "warn" | "bad" | "neutral"> = { current: "ok", stale: "warn", unavailable: "bad", off: "neutral" };
const JOB_TYPES: Record<string, string> = { "full-time": "Full-time", "part-time": "Part-time", internship: "Internship", contract: "Contract", freelance: "Freelance", unknown: "Type not stated" };

/** Real postings from public job boards: discovery only, apply on the provider's site (legacy P04/P05 business rules). */
function LiveJobs() {
  const { studentId } = useDemo();
  const live = useQuery({ queryKey: ["live-jobs"], queryFn: listings.live, staleTime: 10 * 60_000 });
  const profile = useQuery({ queryKey: ["p01", studentId], queryFn: () => p01.state(studentId) });
  const { data: names } = useSkillNames();
  const [q, setQ] = useState("");
  const [source, setSource] = useState("");
  const [type, setType] = useState("");
  const mySkills = new Set((profile.data?.profile.skills ?? []).map((s) => s.skill_id));
  const jobs = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (live.data?.jobs ?? []).filter((j) => (!source || j.source === source) && (!type || j.job_type === type)
      && (!term || `${j.title} ${j.employer_name} ${j.location}`.toLowerCase().includes(term)));
  }, [live.data, q, source, type]);

  if (live.isPending) return <Loading />;
  if (live.isError || !live.data) return <Notice tone="warn">Live jobs could not be loaded. University listings are not affected.</Notice>;
  const data = live.data;
  const types = [...new Set(data.jobs.map((j) => j.job_type))].sort();

  return (
    <div className="space-y-4">
      <Notice tone="blue">
        <strong>Real postings from public job boards.</strong> P03 has not reviewed them, so they are not matched, cannot be applied to here
        and never become a placement. You apply on the provider's own site. Opening a link does not submit anything.
      </Notice>
      {data.status === "off" ? (
        <Card><EmptyState icon={<Globe className="h-6 w-6" />} title="Live jobs are switched off">{data.message}</EmptyState></Card>
      ) : (
        <>
          <div className="flex flex-wrap gap-2 text-[12px]" aria-label="Feed status">
            {data.sources.map((f) => (
              <Badge key={f.source} tone={FEED_TONE[f.status]} title={f.fetched_at ? `Fetched ${fmtDate(f.fetched_at)}` : "Never fetched"}>
                {f.source}: {f.job_count} · {f.status}
              </Badge>
            ))}
            {data.fetched_at && <span className="self-center text-muted">Oldest refresh {fmtDate(data.fetched_at)} · refreshed at most every 6 hours</span>}
          </div>
          {data.status !== "current" && data.message && <Notice tone="warn">{data.message}</Notice>}
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_180px_180px]">
            <Field label="Search live jobs"><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Title, company or location" /></Field>
            <Field label="Source">
              <NativeSelect value={source} onChange={(e) => setSource(e.target.value)}>
                <option value="">All sources</option>
                {data.sources.map((f) => <option key={f.source} value={f.source}>{f.source}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Job type">
              <NativeSelect value={type} onChange={(e) => setType(e.target.value)}>
                <option value="">All types</option>
                {types.map((t) => <option key={t} value={t}>{JOB_TYPES[t] ?? t}</option>)}
              </NativeSelect>
            </Field>
          </div>
          <p className="text-[12.5px] text-muted">{jobs.length} of {data.jobs.length} live jobs</p>
          {jobs.length === 0 ? (
            <Card><EmptyState icon={<Globe className="h-6 w-6" />} title="No live jobs match" /></Card>
          ) : jobs.map((j) => <LiveJobCard key={j.opportunity_id} j={j} mySkills={mySkills} names={names} />)}
        </>
      )}
    </div>
  );
}

function LiveJobCard({ j, mySkills, names }: { j: LiveJob; mySkills: Set<string>; names?: Record<string, string> }) {
  const short = j.description.length > 320 ? `${j.description.slice(0, 320).trimEnd()}…` : j.description;
  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-start gap-3">
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gold-50 text-gold-ink"><Globe className="h-5 w-5" aria-hidden /></div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[15px] font-semibold">{j.title}</h3>
            <Badge tone="gold">Live job · {j.source}</Badge>
            <span className="font-mono text-[11.5px] text-muted">{j.opportunity_id}</span>
          </div>
          <p className="text-[13px] text-muted">{j.employer_name}</p>
          <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-muted">
            <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" aria-hidden />{j.location} · {j.work_mode}</span>
            <span>{JOB_TYPES[j.job_type] ?? j.job_type}</span>
            {j.salary && <span>Salary: {j.salary}</span>}
            {j.published_at && <span>Posted {fmtDate(j.published_at)}</span>}
          </div>
          {short && <p className="mt-2 text-[13px] break-words text-ink/85">{short}</p>}
          {j.mentioned_skills.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[12px]">
              <span className="text-muted">Mentions:</span>
              {j.mentioned_skills.map((s) => (
                <Badge key={s} tone={mySkills.has(s) ? "ok" : "neutral"}>{names?.[s] ?? s}{mySkills.has(s) ? " · on your profile" : ""}</Badge>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-line pt-3">
        <a href={j.source_url} target="_blank" rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-[13px] font-medium text-blue hover:bg-blue-50">
          Apply on {j.source}<ExternalLink className="h-3.5 w-3.5" aria-hidden /><span className="sr-only"> (opens in a new tab)</span>
        </a>
        <span className="text-[12px] text-muted">External: not tracked in Applications</span>
      </div>
    </Card>
  );
}

export function ApplyForm({ opportunityId, onDone }: { opportunityId: string; onDone: () => void }) {
  const { studentId } = useDemo();
  const [statement, setStatement] = useState("");
  const action = useAction();
  return (
    <div className="space-y-2">
      <Field label="Why this role fits you" hint="Required to submit. Your latest submitted profile version is attached.">
        <TextArea value={statement} onChange={(e) => setStatement(e.target.value)} />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" size="sm" disabled={action.pending} onClick={() => action.run(() => p04.apply(studentId, opportunityId, statement), "Application submitted", onDone)}>Submit application</Button>
        <Button size="sm" disabled={action.pending} onClick={() => action.run(() => p04.draft(studentId, opportunityId, statement), "Draft saved (not submitted)", onDone)}>Save draft</Button>
        <Button variant="ai" size="sm" disabled={action.pending} onClick={() => action.run(async () => setStatement((await p04.statementDraft(studentId, opportunityId)).statement))}>Draft with AI</Button>
        <Button variant="ghost" size="sm" onClick={onDone}>Cancel</Button>
      </div>
      <p className="text-[11.5px] text-muted">The AI draft cites only skills already on your profile. Edit it before submitting.</p>
    </div>
  );
}

// ---------------- Employer (P02 submission) ----------------
const EMPTY = { organization_name: "Emirates Group (fictional)", title: "", description: "", location: "Dubai", work_mode: "on-site", sector: "", start_date: "", end_date: "", duration: "", required_skills: [] as string[], desirable_skills: [] as string[], supervisor_name: "", supervisor_contact: "" };

function ListingForm({ initial, submitLabel, onSubmit, pending }: { initial: typeof EMPTY; submitLabel: string; onSubmit: (v: typeof EMPTY) => void; pending: boolean }) {
  const [v, setV] = useState(initial);
  const { data: names } = useSkillNames();
  const set = (k: keyof typeof EMPTY) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const toggle = (k: "required_skills" | "desirable_skills", id: string) => setV({ ...v, [k]: v[k].includes(id) ? v[k].filter((s) => s !== id) : [...v[k], id] });
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); onSubmit(v); }}>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Organization"><Input value={v.organization_name} onChange={set("organization_name")} maxLength={80} /></Field>
        <Field label="Role title"><Input value={v.title} onChange={set("title")} maxLength={100} placeholder="e.g. Network Planning Intern" /></Field>
        <Field label="Description" className="md:col-span-2" hint="Tasks and learning opportunities (max 600 characters)"><TextArea value={v.description} onChange={set("description")} maxLength={600} /></Field>
        <Field label="Location"><Input value={v.location} onChange={set("location")} /></Field>
        <Field label="Work mode"><NativeSelect value={v.work_mode} onChange={set("work_mode")}><option value="on-site">On-site</option><option value="hybrid">Hybrid</option><option value="remote">Remote</option></NativeSelect></Field>
        <Field label="Start date"><Input type="date" value={v.start_date} onChange={set("start_date")} /></Field>
        <Field label="End date"><Input type="date" value={v.end_date} onChange={set("end_date")} /></Field>
        <Field label="Sector"><Input value={v.sector} onChange={set("sector")} placeholder="e.g. aviation" /></Field>
        <Field label="Duration"><Input value={v.duration} onChange={set("duration")} placeholder="e.g. 4 months" /></Field>
        <Field label="Workplace supervisor" hint="Sent to P07 with a confirmed placement; never shown to students"><Input value={v.supervisor_name} onChange={set("supervisor_name")} /></Field>
        <Field label="Supervisor contact"><Input value={v.supervisor_contact} onChange={set("supervisor_contact")} /></Field>
      </div>
      {(["required_skills", "desirable_skills"] as const).map((k) => (
        <fieldset key={k}>
          <legend className="mb-1.5 text-[12.5px] font-semibold">{k === "required_skills" ? "Required skills" : "Desirable skills"}</legend>
          <div className="flex flex-wrap gap-2">
            {Object.entries(names ?? {}).map(([id, name]) => (
              <label key={id} className="inline-flex items-center gap-1.5 rounded-full border border-line px-2.5 py-1 text-[12.5px]">
                <input type="checkbox" checked={v[k].includes(id)} onChange={() => toggle(k, id)} /> {name}
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      <Button type="submit" variant="primary" disabled={pending}><Send className="h-4 w-4" />{submitLabel}</Button>
    </form>
  );
}

function EmployerView() {
  const all = useQuery({ queryKey: ["listings"], queryFn: listings.all });
  const action = useAction();
  const { data: names } = useSkillNames();
  const [revising, setRevising] = useState<string | null>(null);
  const own = all.data ?? []; // one synthetic employer in the demo: every listing is theirs
  return (
    <Tabs defaultValue="mine" className="space-y-4">
      <TabsList><TabsTrigger value="mine">My listings</TabsTrigger><TabsTrigger value="new">Submit a listing</TabsTrigger></TabsList>
      <TabsContent value="new">
        <Section title="New opportunity" subtitle={<>Submitting creates an ID and version 1. It is <strong>not public</strong> until the university approves and publishes it. <OwnerChip owner="P02" /></>}>
          <ListingForm initial={EMPTY} submitLabel="Submit for review" pending={action.pending} onSubmit={(v) => action.run(() => listings.submit(v), "Submitted for university review")} />
        </Section>
      </TabsContent>
      <TabsContent value="mine" className="space-y-3">
        {!all.data ? <Loading /> : own.map((o) => (
          <ListingCard key={o.opportunity_id} o={o} names={names}>
            {(o.status === "Returned for revision" || o.status === "Published") && (revising === o.opportunity_id ? (
              <div className="space-y-2">
                {o.status === "Published" && (
                  <Notice tone="warn">Changing a published listing sends it back to the coordinator as version {o.version + 1}. Students won't see it until it is approved and published again; existing applications keep the version they applied to.</Notice>
                )}
                <ListingForm initial={{ ...EMPTY, ...Object.fromEntries(Object.entries(o).filter(([, x]) => x !== null)), organization_name: o.employer_name } as typeof EMPTY}
                  submitLabel={o.status === "Published" ? `Send version ${o.version + 1} for review` : `Resubmit as version ${o.version + 1}`} pending={action.pending}
                  onSubmit={(v) => action.run(() => (o.status === "Published" ? listings.revise(o.opportunity_id, v) : listings.resubmit(o.opportunity_id, v)),
                    o.status === "Published" ? "Revision sent for review" : "Resubmitted as a new version", () => setRevising(null))} />
                <Button variant="ghost" size="sm" onClick={() => setRevising(null)}>Cancel</Button>
              </div>
            ) : (
              <Button variant={o.status === "Published" ? "secondary" : "primary"} size="sm" onClick={() => setRevising(o.opportunity_id)}>
                {o.status === "Published" ? "Revise listing" : "Revise and resubmit"}
              </Button>
            ))}
            <Versions id={o.opportunity_id} />
          </ListingCard>
        ))}
      </TabsContent>
    </Tabs>
  );
}

function Versions({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const d = useQuery({ queryKey: ["decisions", id], queryFn: () => listings.decisions(id), enabled: open });
  return (
    <details className="mt-2 text-[13px]" onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary className="cursor-pointer text-muted">Decision history</summary>
      <div className="mt-2">
        {d.data?.length ? <Timeline items={d.data.map((x) => ({ title: `${x.decision} · v${x.version}`, meta: `${x.actor_name} · ${fmtDate(x.created_at)}`, body: x.reason, tone: x.decision === "declined" ? "bad" : x.decision === "returned" ? "warn" : "ok" }))} />
          : <p className="text-muted">No decisions yet.</p>}
      </div>
    </details>
  );
}

// ---------------- Coordinator (P03 review and publication) ----------------
function CoordinatorView() {
  const all = useQuery({ queryKey: ["listings"], queryFn: listings.all });
  const checklist = useQuery({ queryKey: ["checklist"], queryFn: listings.checklist });
  const { data: names } = useSkillNames();
  const by = (s: string) => (all.data ?? []).filter((o) => o.status === s);
  if (!all.data) return <Loading />;
  return (
    <Tabs defaultValue="queue" className="space-y-4">
      <TabsList>
        <TabsTrigger value="queue">Review queue ({by("Pending review").length})</TabsTrigger>
        <TabsTrigger value="approved">Approved ({by("Approved").length})</TabsTrigger>
        <TabsTrigger value="published">Published ({by("Published").length})</TabsTrigger>
        <TabsTrigger value="other">Returned, declined, closed</TabsTrigger>
      </TabsList>
      <TabsContent value="queue" className="space-y-3">
        {by("Pending review").length === 0 && <Card><EmptyState icon={<ClipboardCheck className="h-6 w-6" />} title="Nothing waiting for review" /></Card>}
        {by("Pending review").map((o) => (
          <ListingCard key={o.opportunity_id} o={o} names={names}><ReviewForm o={o} checklist={checklist.data ?? []} /></ListingCard>
        ))}
      </TabsContent>
      <TabsContent value="approved" className="space-y-3">
        {by("Approved").map((o) => <ListingCard key={o.opportunity_id} o={o} names={names}><PublishButtons o={o} /></ListingCard>)}
        {by("Approved").length === 0 && <p className="text-[13px] text-muted">Approved listings wait here until published. Approval and publication are separate decisions.</p>}
      </TabsContent>
      <TabsContent value="published" className="space-y-3">
        {by("Published").map((o) => <ListingCard key={o.opportunity_id} o={o} names={names}><PublishButtons o={o} /></ListingCard>)}
      </TabsContent>
      <TabsContent value="other" className="space-y-3">
        {[...by("Returned for revision"), ...by("Declined"), ...by("Closed")].map((o) => <ListingCard key={o.opportunity_id} o={o} names={names}><Versions id={o.opportunity_id} /></ListingCard>)}
      </TabsContent>
    </Tabs>
  );
}

function ReviewForm({ o, checklist }: { o: Listing; checklist: string[] }) {
  const [checked, setChecked] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const action = useAction();
  const decide = (d: string) => action.run(() => listings.decide(o.opportunity_id, d, reason, checked),
    d === "approve" ? "Approved (publish it when ready)" : d === "return" ? "Returned to the employer" : "Declined");
  return (
    <div className="space-y-3">
      <fieldset>
        <legend className="mb-1 text-[12.5px] font-semibold">Review checklist <span className="font-normal text-muted">(recorded with the decision; ticking alone never approves)</span></legend>
        <div className="grid gap-1 sm:grid-cols-2">
          {checklist.map((c) => (
            <label key={c} className="flex items-center gap-2 text-[13px]">
              <input type="checkbox" checked={checked.includes(c)} onChange={() => setChecked(checked.includes(c) ? checked.filter((x) => x !== c) : [...checked, c])} />{c}
            </label>
          ))}
        </div>
      </fieldset>
      <Field label="Reason (required to return or decline, max 300 characters)"><Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} /></Field>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" size="sm" disabled={action.pending} onClick={() => decide("approve")}>Approve</Button>
        <Button size="sm" disabled={action.pending} onClick={() => decide("return")}>Return for revision</Button>
        <Button size="sm" disabled={action.pending} onClick={() => decide("decline")} className="text-bad">Decline</Button>
      </div>
    </div>
  );
}

function PublishButtons({ o }: { o: Listing }) {
  const action = useAction();
  const [closing, setClosing] = useState(false);
  if (o.status === "Approved")
    return <Button variant="primary" size="sm" disabled={action.pending} onClick={() => action.run(() => listings.publish(o.opportunity_id), `${o.opportunity_id} is now visible to students`)}>Publish v{o.version}</Button>;
  return closing ? (
    <InlineForm label="Why close it? (optional)" button="Close listing" variant="secondary" pending={action.pending}
      onSubmit={(t) => action.run(() => listings.close(o.opportunity_id, t), "Listing closed: no new applications")} />
  ) : (
    <div className="flex items-center gap-2">
      <Button size="sm" onClick={() => setClosing(true)}>Close listing</Button>
      <Versions id={o.opportunity_id} />
    </div>
  );
}
