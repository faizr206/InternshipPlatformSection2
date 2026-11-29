import { useQuery } from "@tanstack/react-query";
import { FlaskConical } from "lucide-react";
import { p05, type EvalSummary } from "@/api/modules";
import { Loading, Section } from "@/components/kit";
import { Badge } from "@/components/ui";

const LABEL_TONE: Record<string, "ok" | "blue" | "neutral"> = { suitable: "ok", possible: "blue", not_suitable: "neutral" };
const labelText = (l: string) => l.replace("_", " ");

/** P05-08: rules baseline vs AI relevance on the coordinator-labelled test set. */
export default function EvaluationPanel() {
  const ev = useQuery({ queryKey: ["p05-evaluation"], queryFn: p05.evaluation });
  if (!ev.data) return <Loading label="Running the evaluation" />;
  const e = ev.data;
  const row = (label: string, k: keyof EvalSummary, fmt: (v: number) => string = String) => (
    <tr className="border-t border-line"><td className="py-2 pr-3">{label}</td><td className="font-semibold">{fmt(e.summary.rules[k])}</td><td className="font-semibold">{fmt(e.summary.ai[k])}</td></tr>
  );
  return (
    <Section icon={<FlaskConical className="h-4 w-4" />} title="Baseline evaluation (P05-08)"
      subtitle={`${e.test_set.pairs} labelled pairs · ${e.test_set.students} synthetic students × ${e.test_set.listings} open listings · labels: ${e.test_set.labelled_by}, ${e.test_set.labelled_on}`}>
      <div className="grid gap-5 lg:grid-cols-2">
        <div>
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Table (scrolls sideways on small screens)"><table className="w-full text-left text-[13px]">
            <thead className="text-[11.5px] tracking-wide text-muted uppercase"><tr><th className="py-1.5">Measure</th><th>Rules ({e.methods.rules})</th><th>AI relevance ({e.methods.ai})</th></tr></thead>
            <tbody>
              {row("Mean NDCG (1.0 = ranked like the labels)", "mean_ndcg", (v) => v.toFixed(2))}
              {row(`First result is a good fit (of ${e.summary.rules.students_with_a_good_option})`, "top1_hits")}
              {row("Not-suitable listing ranked first", "not_suitable_first")}
              {row("Best-labelled listing ranked first", "best_label_first")}
            </tbody>
          </table></div>
          <p className="mt-2 text-[12px] text-muted">Labels: {Object.entries(e.test_set.label_counts).map(([k, v]) => `${v} ${labelText(k)}`).join(", ")}.</p>
          <h3 className="mt-4 mb-1 text-[13px] font-semibold">Findings</h3>
          <ul className="list-disc space-y-1 pl-5 text-[13px]">{e.findings.map((f) => <li key={f}>{f}</li>)}</ul>
        </div>
        <div>
          <h3 className="mb-1 text-[13px] font-semibold">Where the methods disagree on #1</h3>
          <ul className="space-y-2 text-[13px]">
            {e.disagreements.map((d) => (
              <li key={d.student_id} className="rounded-ctl border border-line p-2.5">
                <strong>{d.display_name}</strong>: rules → {d.rules_first.opportunity_id} <Badge tone={LABEL_TONE[d.rules_first.label]}>{labelText(d.rules_first.label)}</Badge>,
                {" "}AI → {d.ai_first.opportunity_id} <Badge tone={LABEL_TONE[d.ai_first.label]}>{labelText(d.ai_first.label)}</Badge>
                <span className="block text-[12px] text-muted">{d.rules_first.detail} · {d.ai_first.detail} · closer to the label: {d.closer_to_label}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <details className="mt-4 text-[13px]">
        <summary className="cursor-pointer font-semibold">Per-student rankings</summary>
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Table (scrolls sideways on small screens)"><table className="mt-2 w-full text-left text-[12.5px]">
          <thead className="text-[11px] tracking-wide text-muted uppercase"><tr><th className="py-1">Student</th><th>Rules order</th><th>AI order</th></tr></thead>
          <tbody>{e.students.map((s) => (
            <tr key={s.student_id} className="border-t border-line align-top">
              <td className="py-1.5 pr-2">{s.display_name}</td>
              {(["rules", "ai"] as const).map((m) => (
                <td key={m} className="pr-2">{s[m].order.map((o) => <span key={o} className="mr-1.5 inline-flex items-center gap-0.5">{o}<Badge tone={LABEL_TONE[s.labels[o]]}>{labelText(s.labels[o])}</Badge></span>)}
                  <span className="text-muted"> NDCG {s[m].ndcg.toFixed(2)}</span></td>
              ))}
            </tr>))}</tbody>
        </table></div>
        <p className="mt-1 text-[11.5px] text-muted">Each listing shows its coordinator label.</p>
      </details>
      <div className="mt-4 grid gap-4 md:grid-cols-2 text-[13px]">
        <div><h3 className="mb-1 font-semibold">Edge cases recorded</h3><ul className="space-y-1.5">{e.edge_cases.map((c) => <li key={c.case}><strong>{c.case}.</strong> {c.example} <span className="text-muted">{c.how_handled}</span></li>)}</ul>
          <p className="mt-2"><strong>How a result is challenged:</strong> {e.how_to_challenge}</p></div>
        <div><h3 className="mb-1 font-semibold">Limitations</h3><ul className="list-disc space-y-1 pl-5">{e.limitations.map((l) => <li key={l}>{l}</li>)}</ul></div>
      </div>
    </Section>
  );
}
