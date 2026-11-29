"""P05-08: compare the rules baseline and the bounded AI ranking against a coordinator-labelled test set.

Binder P05 acceptance 4: "A small coordinator-labelled test set supports comparison with the baseline. Report
observed results and limitations without claiming general hiring accuracy."

- Test set: app/seed/p05/evaluation_labels.json (6 synthetic students x the 4 published, open fixture listings).
  Labels are written from availability, interests and evidence, not from either engine's output.
- Rules baseline: matching.recommend (rules-v3): eligibility first, then score.
- AI ranking: ai.relevance_scores (TF-IDF relevance, ai-insights-v1), the view-only "order by AI relevance" option.
  It ignores mandatory conditions by design; that is exactly what the comparison is meant to show.
- Measures (gain: suitable 2, possible 1, not_suitable 0), chosen for a set this small (4 listings each):
  NDCG over each student's 4 listings; top-1 hit (the first result is suitable or possible, for students who
  have such an option); not-suitable first (a not-suitable listing ranked #1 although a better one exists);
  and every student where the two methods disagree on the #1 listing, with the label of each.
Pure and deterministic: the same files give the same report.
"""
import json
import math
from pathlib import Path

from app import db
from app.modules.matching.ai import INSIGHTS_VERSION, relevance_scores
from app.modules.matching.matching import RULES, is_eligible_listing, recommend

LABELS_FILE = Path(db.__file__).parent / "seed" / "p05" / "evaluation_labels.json"
GAIN = {"suitable": 2, "possible": 1, "not_suitable": 0}


def _dcg(gains: list[int]) -> float:
    return sum(g / math.log2(i + 2) for i, g in enumerate(gains))


def _ndcg(ranked_gains: list[int]) -> float:
    ideal = _dcg(sorted(ranked_gains, reverse=True))
    return round(_dcg(ranked_gains) / ideal, 3) if ideal else 1.0


def _summary(rows: list[dict], key: str) -> dict:
    with_good = [r for r in rows if r["has_good_option"]]
    return {
        "mean_ndcg": round(sum(r[key]["ndcg"] for r in rows) / len(rows), 3),
        "top1_hits": sum(r[key]["top1_hit"] for r in with_good),
        "students_with_a_good_option": len(with_good),
        "not_suitable_first": sum(not r[key]["top1_hit"] for r in with_good),
        "best_label_first": sum(r[key]["best_first"] for r in with_good),
    }


def evaluate() -> dict:
    labelled = json.loads(LABELS_FILE.read_text())
    students = {s["student_id"]: s for s in json.loads((db.FIXTURES / "students.json").read_text())}
    listings = [o for o in json.loads((db.FIXTURES / "opportunities.json").read_text()) if is_eligible_listing(o)]
    skills = db.skill_names()
    labels: dict[str, dict[str, dict]] = {}
    for item in labelled["labels"]:
        labels.setdefault(item["student_id"], {})[item["opportunity_id"]] = item

    rows, disagreements, findings = [], [], []
    for sid, student in students.items():
        mine = labels.get(sid, {})
        rules_results = recommend(student, listings, skills)
        rules_order = [r["opportunity_id"] for r in rules_results]
        relevance = relevance_scores(student, listings, skills)
        ai_order = sorted(relevance, key=lambda oid: (-relevance[oid]["relevance"], oid))
        by_id = {r["opportunity_id"]: r for r in rules_results}

        def scored(order: list[str]) -> dict:
            gains = [GAIN[mine[o]["label"]] for o in order]
            return {"order": order, "ndcg": _ndcg(gains), "top1_hit": gains[0] > 0, "best_first": gains[0] == max(gains)}

        row = {"student_id": sid, "display_name": student["display_name"],
               "has_good_option": any(GAIN[l["label"]] > 0 for l in mine.values()),
               "labels": {o: l["label"] for o, l in mine.items()},
               "rules": scored(rules_order), "ai": scored(ai_order),
               "rules_detail": {o: {"eligibility": by_id[o]["eligibility"], "score": by_id[o]["score"]} for o in rules_order},
               "ai_relevance": {o: relevance[o]["relevance"] for o in ai_order}}
        rows.append(row)
        if rules_order[0] != ai_order[0]:
            def first(order, method):
                oid = order[0]
                detail = (f"{by_id[oid]['eligibility']}, score {by_id[oid]['score']}" if method == "rules"
                          else f"relevance {relevance[oid]['relevance']}%")
                return {"opportunity_id": oid, "label": mine[oid]["label"], "detail": detail}
            r1, a1 = first(rules_order, "rules"), first(ai_order, "ai")
            closer = ("rules" if GAIN[r1["label"]] > GAIN[a1["label"]] else "ai" if GAIN[a1["label"]] > GAIN[r1["label"]]
                      else "tie")
            disagreements.append({"student_id": sid, "display_name": student["display_name"], "rules_first": r1,
                                  "ai_first": a1, "closer_to_label": closer,
                                  "why_labels": {o: mine[o]["why"] for o in {r1["opportunity_id"], a1["opportunity_id"]}}})
        best = max(GAIN[l["label"]] for l in mine.values())
        if row["has_good_option"] and GAIN[mine[rules_order[0]]["label"]] < best:
            findings.append(f"Rules ranked {rules_order[0]} ({mine[rules_order[0]]['label']}) first for "
                            f"{student['display_name']}, above a listing labelled {[k for k, v in GAIN.items() if v == best][0]}: "
                            f"{'; '.join(by_id[rules_order[0]]['reasons'][:3])}.")
        ai_first = ai_order[0]
        if row["has_good_option"] and GAIN[mine[ai_first]["label"]] < best:
            cannot = by_id[ai_first]["eligibility"] == "ineligible"
            findings.append(f"AI relevance ranked {ai_first} ({mine[ai_first]['label']}) first for {student['display_name']} "
                            f"({relevance[ai_first]['relevance']}% text similarity)"
                            + (", although a mandatory date condition fails: the student cannot take it."
                               if cannot else ", above a better-labelled listing."))

    edge_cases = [
        {"case": "Mandatory condition fails but skills and interest fit",
         "example": "Omar (COOP-B002) and OP-033: perfect Python/software match, dates outside his availability.",
         "how_handled": "Rules mark it ineligible and rank it last; the AI ranking alone would push it up. Eligibility always comes from the rules."},
        {"case": "Missing availability and missing listing dates",
         "example": "Mei (COOP-B003) and OP-032.",
         "how_handled": "Eligibility is 'unknown' (shown as 'Eligibility needs checking'), never treated as satisfied."},
        {"case": "Empty profile",
         "example": "Ravi (COOP-B006): no interests or skills.",
         "how_handled": "Every result scores 0 with 'Interests: not provided' as an unknown; no qualification is invented."},
        {"case": "Self-declared required skill",
         "example": "Sara (COOP-B005) and OP-033: Python only self-declared.",
         "how_handled": "It scores, but is listed as a gap until reviewed evidence exists (rules-v3)."},
    ]
    return {
        "methods": {"rules": RULES["version"], "ai": INSIGHTS_VERSION},
        "test_set": {"students": len(rows), "listings": len(listings), "pairs": sum(len(r["labels"]) for r in rows),
                     "labelled_by": labelled["labelled_by"], "labelled_on": labelled["labelled_on"],
                     "label_counts": {k: sum(1 for l in labelled["labels"] if l["label"] == k) for k in GAIN}},
        "summary": {"rules": _summary(rows, "rules"), "ai": _summary(rows, "ai")},
        "students": rows,
        "disagreements": disagreements,
        "findings": findings,
        "edge_cases": edge_cases,
        "how_to_challenge": "A student uses 'Something looks wrong' on a recommendation; the coordinator records it for "
                            "the owning module (P01/P03), and an accepted correction creates a new input version "
                            "that is rematched, with the earlier run kept.",
        "limitations": [
            "24 synthetic pairs labelled by one team as a draft for the coordinator; too small to estimate accuracy.",
            "The labels encode the same programme rules the baseline uses (dates, required skills), so the baseline "
            "is expected to agree with them; the test shows consistency, not real-world hiring quality.",
            "The AI ranking is text similarity only and deliberately ignores mandatory conditions, so it is shown "
            "beside the rules result as an explanation aid, never as the decision.",
            "No protected attributes are used or measured; no claim of predictive employment success is made.",
        ],
    }
