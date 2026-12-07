import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { ArrowRight, Download, ListChecks, ScrollText, Waypoints } from "lucide-react";
import { useState } from "react";
import { records } from "@/api/modules";
import { ErrorNote, Input, Loading, Section, StatusBadge } from "@/components/kit";
import { Badge, Button, OwnerChip, Tabs, TabsContent, TabsList, TabsTrigger, type Tone } from "@/components/ui";

function download(name: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A failed load says what failed and offers a retry instead of spinning forever. */
function LoadError({ what, query }: { what: string; query: UseQueryResult }) {
  const reason = query.error instanceof Error ? query.error.message : String(query.error);
  return (
    <div className="space-y-2">
      <ErrorNote error={`Couldn't load ${what}: ${reason}`} />
      <Button size="sm" onClick={() => query.refetch()}>Try again</Button>
    </div>
  );
}

type FeatureGroup = { status: string; tone: Tone; about: string; items: { feature: string; owner: string; note: string }[] };

/** What the platform does for real, what it simulates, what people do by hand and what is left for later (Sprint 4
 * brief). Each team keeps its own rows true when its module changes. */
const FEATURES: FeatureGroup[] = [
  {
    status: "Working", tone: "ok", about: "Real rules on the shared backend; handoffs between modules are live calls.",
    items: [
      { feature: "Student profiles", owner: "P01", note: "Edit and submit versions, coordinator review, reviewed evidence badges, export." },
      { feature: "Opportunity submission and publication", owner: "P02/P03", note: "Employer form with versions and returned reasons; coordinator checklist review, publish and close; revising a published listing sends it back for review." },
      { feature: "Applications", owner: "P04", note: "Apply (with an AI draft to edit), employer decisions, interview, offer and acceptance; the coordinator confirms the placement, which reaches P07." },
      { feature: "Matching", owner: "P05", note: "Rules decide eligibility and score; AI insights are labelled and never change them; matching reruns on a new profile version; baseline evaluation for staff." },
      { feature: "Live jobs", owner: "P04", note: "Real postings from public job boards, for discovery only: never matched, applied to here or placed." },
      { feature: "Preparation", owner: "P06", note: "Gaps from matching or the coordinator; Jira module and practice board; evidence versions; the checklist review sends reviewed evidence to the P01 profile." },
      { feature: "Co-op progress", owner: "P07", note: "Placement from P04, advisor, learning agreement, logbook with feedback and revisions, judgements linked to evidence, support actions, employer feedback and final review." },
      { feature: "Assistant", owner: "P06", note: "Answers from approved FAQ entries with their source; anything else goes to the coordinator's queue. Model-written answers only when the server holds the course's key." },
      { feature: "Handoffs and activity log", owner: "Core", note: "Every handoff and state change is recorded on this page and can be exported as JSON." },
    ],
  },
  {
    status: "Simulated", tone: "ai", about: "Stands in for a real system so the demo runs end to end.",
    items: [
      { feature: "Sign-in and roles", owner: "Core", note: "The “Demo as” menu switches between six roles. There is no login." },
      { feature: "Demo date and scenarios", owner: "Core", note: "The date menu sets the business date; scenarios load prepared records through the real endpoints." },
      { feature: "People and records", owner: "Core", note: "Every student, employer, staff member and listing is synthetic." },
      { feature: "Jira", owner: "P06", note: "The practice board is a simulated Jira board inside the platform." },
      { feature: "Learning agreement signatures", owner: "P07", note: "Each party's agreement is a recorded click, not an e-signature." },
    ],
  },
  {
    status: "Manual", tone: "blue", about: "A person does this step; the platform records it or leaves it to university process.",
    items: [
      { feature: "Official grading", owner: "P07", note: "The advisor's final review is an academic judgement, not a grade; grades follow university process." },
      { feature: "New assistant questions", owner: "P06", note: "The coordinator replies or writes an answer; the assistant uses an answer only once it is approved." },
      { feature: "Gaps without a P06 module", owner: "P06", note: "The coordinator follows up by hand." },
      { feature: "Matching evaluation labels", owner: "P05", note: "Drafted by P04/P05; the coordinator confirms or changes them." },
    ],
  },
  {
    status: "Deferred", tone: "neutral", about: "Planned, but not in this release.",
    items: [
      { feature: "SQL and data-visualisation modules", owner: "P06", note: "Outlines only; the content is in development." },
      { feature: "Later placement periods", owner: "P07", note: "Only Period 1 is recorded; later work is shown but never counted for Period 1." },
      { feature: "Live Jira and Moodle", owner: "P06", note: "Not connected; the board and the outcomes stay inside the platform." },
      { feature: "Notifications", owner: "Core", note: "No email or Teams messages; to-dos and badges show what is waiting." },
      { feature: "Creating a profile for a new student (P1-01)", owner: "P01", note: "Open: P01–P03 decide whether the synthetic students are enough." },
      { feature: "Real access control", owner: "Core", note: "Roles are not checked against a login; recorded as a known gap." },
    ],
  },
];

function FeatureStatus() {
  return (
    <Section icon={<ListChecks className="h-4 w-4" />} title="Feature status" subtitle="Working, simulated, manual or deferred, as of Sprint 4 (December 2026)">
      <div className="space-y-5">
        {FEATURES.map((g) => (
          <section key={g.status} aria-labelledby={`fs-${g.status}`}>
            <h3 id={`fs-${g.status}`} className="flex flex-wrap items-center gap-2 text-[13.5px] font-semibold">
              <Badge tone={g.tone}>{g.status}</Badge><span className="font-normal text-muted">{g.about}</span>
            </h3>
            <ul className="mt-2 divide-y divide-line">
              {g.items.map((i) => (
                <li key={i.feature} className="py-2 text-[13px]">
                  <div className="flex flex-wrap items-center gap-1.5"><strong>{i.feature}</strong><OwnerChip owner={i.owner} /></div>
                  <p className="mt-0.5 text-ink/85">{i.note}</p>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Section>
  );
}

export default function RecordsPage() {
  const handoffs = useQuery({ queryKey: ["handoffs"], queryFn: records.handoffs });
  const events = useQuery({ queryKey: ["all-events"], queryFn: () => records.events(500) });
  const [q, setQ] = useState("");
  const shown = (events.data ?? []).filter((e) => !q || `${e.text} ${e.ref} ${e.actor_name} ${e.module}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <Tabs defaultValue="handoffs" className="space-y-4">
      <TabsList className="flex-wrap">
        <TabsTrigger value="handoffs">Cross-team handoffs</TabsTrigger><TabsTrigger value="events">Activity log</TabsTrigger><TabsTrigger value="features">Feature status</TabsTrigger>
      </TabsList>
      <TabsContent value="handoffs">
        <Section icon={<Waypoints className="h-4 w-4" />} title="Handoff records" subtitle="Every live handoff between modules, in the fields the teams agreed (data dictionary v4)"
          action={<Button size="sm" disabled={!handoffs.data} onClick={() => download("coop-handoffs.json", handoffs.data)}><Download className="h-3.5 w-3.5" />Export JSON</Button>}>
          {handoffs.isError ? <LoadError what="the handoff records" query={handoffs} /> : !handoffs.data ? <Loading /> : handoffs.data.length === 0 ? <p className="text-[13px] text-muted">No handoffs yet.</p> : (
            <div className="space-y-2">
              {handoffs.data.map((h) => (
                <details key={h.handoff_id} className="rounded-ctl border border-line px-3 py-2 text-[13px]">
                  <summary className="flex cursor-pointer flex-wrap items-center gap-2">
                    <span className="font-mono text-[12px]">{h.handoff_id}</span><OwnerChip owner={h.from_module} /><ArrowRight className="h-3.5 w-3.5 text-muted" aria-hidden /><OwnerChip owner={h.to_module} />
                    <span>{h.kind.replace(/_/g, " ")}</span><Badge tone="neutral">{h.ref}</Badge><StatusBadge status={h.status} />
                    <span className="ml-auto text-[12px] text-muted">{new Date(h.created_at).toLocaleString("en-GB")}</span>
                  </summary>
                  <pre className="mt-2 overflow-x-auto rounded-ctl bg-navy p-3 text-[12px] text-nav-ink">{JSON.stringify(h.payload, null, 2)}</pre>
                </details>
              ))}
            </div>
          )}
        </Section>
      </TabsContent>
      <TabsContent value="events">
        <Section icon={<ScrollText className="h-4 w-4" />} title="Activity log" subtitle="Who did what, when, to which record"
          action={<Button size="sm" disabled={!events.data} onClick={() => download("coop-activity.json", events.data)}><Download className="h-3.5 w-3.5" />Export JSON</Button>}>
          <Input aria-label="Filter the activity log" placeholder="Filter by text, record ID, person or module" value={q} onChange={(e) => setQ(e.target.value)} className="mb-3 max-w-md" />
          {events.isError ? <LoadError what="the activity log" query={events} /> : !events.data ? <Loading /> : (
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Table (scrolls sideways on small screens)"><table className="w-full text-left text-[13px]">
              <thead className="text-[11.5px] tracking-wide text-muted uppercase"><tr><th className="py-1.5">When</th><th>Module</th><th>Who</th><th>What</th><th>Record</th></tr></thead>
              <tbody>
                {shown.length === 0 && (
                  <tr className="border-t border-line"><td colSpan={5} className="py-3 text-muted">{q ? `No events match “${q}”.` : "No activity yet."}</td></tr>
                )}
                {shown.map((e) => (
                  <tr key={e.id} className="border-t border-line align-top">
                    <td className="py-2 pr-3 whitespace-nowrap text-muted">{new Date(e.at).toLocaleString("en-GB")}</td>
                    <td className="pr-3"><OwnerChip owner={e.module} /></td>
                    <td className="pr-3">{e.actor_name}<div className="text-[11.5px] text-muted">{e.actor_role}</div></td>
                    <td className="pr-3">{e.text}</td>
                    <td className="font-mono text-[12px]">{e.ref}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
        </Section>
      </TabsContent>
      <TabsContent value="features"><FeatureStatus /></TabsContent>
    </Tabs>
  );
}
