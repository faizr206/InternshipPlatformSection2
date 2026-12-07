# Data dictionary v4: integrated Coop Platform (P01–P07)

Version 4, 29 Nov 2026. It replaces the per-team documents:
- P04/P05 v3: `legacy/p04-p05-coop/docs/data-dictionary.md`
- P01–P03 shared data contract: `legacy/p01-p03-ipp/PROJECT_DESCRIPTION.md`
- P06/P07 handoff formats: `legacy/p06-p07-waypoint/README.md`

Field names follow those agreements (snake_case, Lab 3). Where v4 differs from v3, the change is marked **v4**.

All records are synthetic. Roles are simulated: every mutating endpoint takes `actor_role` (and optional
`actor_name`) in the JSON body and returns `403` for any other role. There is no login.

**Conventions:**
- IDs use a prefix and a zero-padded number: `OP-040`, `APP-0001`, `GAP-0001`, `EV-0001`, `PL-0001`.
- Nothing is overwritten. A change creates a new version, and earlier versions stay queryable.
- Errors:
  - `409` for an invalid state change, with the allowed next steps in the message;
  - `422` for missing or invalid input. Field errors come as `{"detail": {"message", "errors": {field: text}}}`.
- Two kinds of time:
  - `created_at` / `*_at` are real UTC timestamps.
  - P06/P07 business dates (log dates, due dates, review periods) use the **demo date** (`GET /api/demo/settings`).

## Shared vocabulary

| Item | Values |
|---|---|
| Skill IDs (`seed/fixtures/skills.json`) | `SK-JIRA`, `SK-SQL`, `SK-VIZ` (data visualisation incl. Tableau), `SK-PY`, `SK-EXCEL`, `SK-FIGMA`, `SK-COMM`, `SK-DMKT` |
| Evidence status | `self_declared` (reviewer, date and evidence ID are null), `reviewed` |
| Roles | `student`, `employer` (HR + application reviewer), `coordinator`, `reviewer` (learning/faculty reviewer; `faculty` still accepted), `supervisor`, `advisor` |
| Learning outcomes (P07) | `LO1` Apply data analysis to an operational problem · `LO2` Communicate findings to non-specialists · `LO3` Work effectively in a professional team · `LO4` Reflect on professional growth and ethics |

---

## P01 Student profile (owner P01–P03)

| Field | Type | Meaning |
|---|---|---|
| student_id | string | `COOP-B001` (Layla Hassan) … |
| profile_version | int | Version read by P04/P05; +1 on every submitted change |
| profile_status | string | Records read by other modules are always `submitted`; drafts are separate |
| display_name | string | Required, ≤ 60 characters |
| goals **v4** | string or null | What the student hopes to learn (≤ 400) |
| interests | string[] | Sectors or roles; empty = not provided (never guessed) |
| preferred_location **v4** | string or null | |
| availability_start / availability_end | date or null | Both required to submit; start ≤ end |
| skills | `{skill_id, evidence_status, reviewed_by, reviewed_at, evidence_id}`[] | Only P06 (or the reviewer role) turns a skill `reviewed` |

**Storage:**
- `students` holds the P01–P03 export, reloaded on every start.
- `profile_revisions` holds every later version, with a `source`:
  - `P01:student-submission`
  - `P06:reviewed_skill:<EV-id>`
  - `correction:<CR-id>`
  - `profile-update:*`
- `profile_drafts` holds one working draft per student.

**Review status** (`profile_reviews`): `submitted` → `clarification_requested` (a comment is required) or
`reviewed`. A revision submitted after a clarification request becomes a new version, back at `submitted`.

**Export** (`GET /api/students/{id}/profile/export`, format `p01-profile-export-v1`): student ID, version,
goals, availability, skills with evidence status, reviewer, date and evidence ID, plus the version history.

## P02/P03 Listing (owners: P02 submission, P03 review and publication)

| Field | Type | Meaning |
|---|---|---|
| opportunity_id | string | Stable across versions (`OP-028`; new ones continue after the seed, e.g. `OP-040`) |
| version / submission_version | int | +1 on each resubmission or revision |
| employer_name, title, description, location | string | Required; limits 80 / 100 / 600 / 80 |
| sector, duration | string | Optional |
| work_mode | string | `on-site`, `hybrid`, `remote` (unknown → `hybrid`) |
| start_date / end_date | date or null | start ≤ end |
| required_skills / desirable_skills | skill_id[] | Shared vocabulary only |
| supervisor_name / supervisor_contact | string or null | Passed to P07; **never in a student view** |
| publication_status | string | `unpublished` / `published` |
| listing_status | string | `open` / `closed` |
| review_status **v4** | string or null | `pending`, `approved`, `returned`, `declined` (null on seed listings) |
| review_reason, reviewed_by, reviewed_at | | Set by P03 decisions |
| status (derived) | string | `Pending review`, `Approved`, `Published`, `Closed`, `Returned for revision`, `Declined` |

**Transitions:**
- **Submit** (employer, HR authorisation required) → version 1, `unpublished`, `pending`.
- **Decide** (coordinator):
  - **approve**;
  - **return**: reason required, ≤ 300 characters;
  - **decline**: reason required; declined is final.
- **Publish** (coordinator): only an `approved`, current version can be published.
- **Close** (coordinator): only a `published` listing; no new applications afterwards.
- **Resubmit** (employer): only `returned` listings. The old version is archived in `listing_versions`.
- **Revise a published listing (v4)** (employer): a material change creates the next version. It goes back to
  `unpublished`/`pending` and is hidden from students until it is published again. Existing applications keep
  their `opportunity_version`.

**Review checklist (P3-03)**, recorded with each decision. Ticking items never approves by itself.
1. Complete: all required details are filled in
2. On-site placement (remote roles are not approved)
3. Suitable duration and dates
4. Named workplace supervisor
5. Clear learning value
6. Reliable employer
7. Safe workplace

Storage:
- `opportunities` holds the seed listings.
- `listings` holds platform copies. A platform copy wins when its version is ≥ the seed's.
- `listing_versions` holds archived versions; `listing_decisions` holds every decision.

### External live job (owner P04/P05, discovery only)

Real postings from public job boards (Canonical via Greenhouse, Remotive, Arbeitnow, Remote OK, Jobicy), from
`GET /api/external-opportunities`. They appear only on the student's **Live jobs** tab, apart from the synthetic
listings above.

| Field | Meaning |
|---|---|
| `opportunity_id` | Provider prefix + provider id: `CAN-`, `REM-`, `ARB-`, `ROK-`, `JOB-`. Never an `OP-` id. |
| `title`, `employer_name`, `location`, `work_mode`, `sector`, `description` | As the provider gives them (HTML stripped; `unknown` / "Location not specified" when missing). |
| `job_type` | `full-time`, `part-time`, `internship`, `contract`, `freelance` or `unknown`. |
| `mentioned_skills` | Shared skill IDs found in the description (`SK-PY`, `SK-SQL`, `SK-EXCEL`). A hint, not a requirement. |
| `required_skills`, `desirable_skills` | Always empty: no one has reviewed the posting. |
| `external` | Always `true`. |
| `source`, `source_url` | Provider name and the HTTPS link on the provider's own host (checked against an allow-list). |
| `published_at`, `salary`, `content_hash` | As given; hash of the description. |

Feed envelope: `{jobs, status, fetched_at, message, sources: [{source, status, fetched_at, job_count}]}`.
`status` is `current`, `stale` (last good copy kept after a failed refresh), `unavailable` or `off`.

Rules (from `legacy/p04-p05-coop/docs/business-rules.md`):
- Each board is refreshed at most every 6 hours (table `external_job_cache`).
- Live jobs are never matched (P05), applied to, tracked in Applications or confirmed as a placement.
- Students apply on the provider's site. Opening the link creates no record.
- Samples are never labelled as live jobs.
- `LIVE_JOBS=off` (set in tests and the e2e server) returns `status: "off"` without contacting any board.

## P04 Application (owner P04/P05)

| Field | Meaning |
|---|---|
| application_id | `APP-0001` |
| student_id, profile_version | Profile version at submission |
| opportunity_id, opportunity_version | Listing version applied to |
| application_status | `Draft`, `Submitted`, `Under review`, `Shortlisted`, `Interview scheduled`, `Interview completed`, `Offered`, `Offer accepted`, `Offer declined`, `Declined`, `Withdrawn` |
| placement_status | `Not placed`, `Awaiting university confirmation`, `Confirmed` |
| statement | Required to submit |
| history (`application_events`) | action, actor_role, actor_name, reason (required for declines), next_action, created_at |
| interview (`interviews`) | starts_at (future, with time zone), duration_minutes 15–240, mode `online`/`in-person`, location, completed_at |

**Rules:**
- Only `published` + `open` listings accept applications.
- One active application per student and listing. Active means Submitted through Offer accepted.
- Employer transitions:
  - Submitted → Under review
  - Under review → Shortlisted or Declined
  - Shortlisted → Interview scheduled, Offered or Declined
  - Interview completed → Offered or Declined
- A Declined application can never receive an offer.
- Withdrawable states: Submitted, Under review, Shortlisted, Interview scheduled, Interview completed.
- Accepting an offer sets `Awaiting university confirmation`. Only the coordinator confirms.
- Confirming creates one placement (`PL-0001`, table `placements`) and the P04 → P07 handoff. Confirming
  again creates nothing new.

## P05 Recommendation (owner P04/P05)

| Field | Meaning |
|---|---|
| recommendation_id, run_id | One run = one matching pass for one profile version |
| profile_version, opportunity_id, opportunity_version, method_version | Inputs and method (`rules-v3`), kept for traceability |
| eligibility | `eligible`, `unknown` (missing dates, shown as "Eligibility needs checking"), `ineligible` |
| score | interest +3, each required skill held +2, each desirable skill held +1 (`rules.json`) |
| reasons, gaps, unknowns | string[]; a self-declared required skill is also a gap (rules-v3) |
| ai_method_version, ai_matches, ai_insights | Bounded AI (`ai-termmatch-v1`, `ai-insights-v1`). It never changes eligibility, score, gaps or unknowns |

**Ranking:** eligible first, then unknown, then ineligible; then score, descending. The UI shows the
**top three** (P5-01), with the rest one click away.

**Reruns:**
- After a P06 review (P06 → P01 handoff).
- After a P01 profile submission, for students who already have a run (P5-02).
- After an accepted correction.

Earlier runs are kept (`GET /api/students/{id}/recommendation-runs`).

**Corrections** (`correction_requests`): `flagged` (student, reason required) → `recorded` (coordinator, for
the owning module) → `accepted` (P01 fields only; the result is a new profile version).

**Evaluation** (`GET /api/p05/evaluation`, P05-08): compares the rules baseline with the AI relevance ranking
on the labelled set in `seed/p05/evaluation_labels.json`. Labels are `suitable` / `possible` / `not_suitable`.
The report gives mean NDCG, top-1 hits, not-suitable listings ranked first, disagreements, findings, edge
cases, how a result is challenged, and limitations.

## P06 Preparation (owner P06/P07)

| Record | Fields |
|---|---|
| Module (`seed/p06/catalogue.json`) | module_id (`MOD-JIRA-101` full; `MOD-SQL-101`, `MOD-VIZ-101` outline), skill_id, status, title, outcome, minutes, resource {title, minutes, parts}, task, checklist[] |
| Gap (`prep_gaps`) | gap_id, student_id, skill_id, opportunity_id/version, recommendation_id, profile_version, source `P05`/`manual`, reason, created_at (demo date), created_by, status `open`/`closed` |
| Resource completion (`prep_resources`) | student_id, module_id, completed_at. Recorded as activity only; never demonstrates a skill |
| Practice board (`prep_boards`) | items {key `OPS-104`…, summary ≥ 8 characters, assignee, status `todo`/`inprogress`/`done`}; log {key, from, to, reason ≥ 3 words, at, owner (the item's owner at the time of the move; older moves lack it)} |
| Submission (`prep_submissions`) | evidence_id `EV-0001`, student_id, skill_id, module_id, status `submitted`/`revision`/`not_yet`/`demonstrated`, versions {v, at, explanation ≥ 25 words, board snapshot}, reviews {at, by, decision, comment, checklist[bool]}. Versions and reviews alternate: review *n* answers version *n* |
| Submission list (`GET /api/p06/submissions?status=`) | every submission (or one status) with status_label, display_name and module: decided submissions stay findable with their whole history. `/review-queue` is the same list for `submitted` |

**Rules:**
- One open gap per student and skill.
- A board item needs an owner before it moves. Adding, assigning and moving an item are logged
  (`board_item_added`, `board_item_assigned`, `board_item_moved`; ref = student_id).
- `demonstrated` requires every checklist item; `revision` and `not_yet` require a comment.
- A demonstrated skill closes the gap.

## P07 Co-op progress (owner P06/P07)

| Record | Fields |
|---|---|
| Placement (`p07_placements`) | placement_id, student_id, opportunity_id/version, application_id, employer_name, location, role, period_start/end, supervisor_name, supervisor_contact (staff only), academic_advisor, advisor_assigned_by/at, status `university_confirmed`, confirmed_by/at, received_at |
| Learning agreement (`p07_agreements`) | goals [{goal_id `G1`–`G3`, text ≥ 10 characters, outcomes[]}] (exactly 3), status `draft`/`agreed`, signoffs {student, supervisor, advisor: date or null} (simulated: no e-signature) |
| Log entry (`p07_logs`) | log_id `LOG-01`, week, date, goal_id, status `submitted`/`feedback`/`revised`/`acknowledged`, period `P1`/`P2`, versions {v, seq, at, text ≥ 8 words, evidence[]}, feedback {seq, at, by, type `note`/`request`, text}. `seq` numbers versions and feedback together in recording order (1, 2, 3 …), so a history from one day still reads in the order it happened |
| Evidence (`p07_evidence`) | evidence_id `EV-0101`…, title, date, source (`Student`, `Supervisor`, `Peer`). Reviewed P06 evidence is listed too, with source `P06`. In the student record each item also has `in_period` (dated inside the placement period) and `usable` (can support a Period 1 judgement: `in_period` and not after the demo date, or source `P06`) |
| Judgement (`p07_judgements`) | outcome_id, level `none`/`developing`/`achieved`, evidence[] (required unless `none`; usable evidence only), by, at |
| Milestone (`p07_milestones`) | milestone_id `MS-1`, text, done, done_at. Never demonstrates an outcome |
| Action (`p07_actions`) | action_id `ACT-01`, text ≥ 8 characters, owner (`student`/`supervisor`/`advisor`/`coordinator`), due, status `open`/`closed`, closure ≥ 5 characters, closed_at, overdue (derived from the demo date) |
| Final review (`p07_final_reviews`) | employer {by, at, text ≥ 10 words, would_host}; advisor {by, at, outcomes {LO: level}, summary ≥ 10 words, next_goal, period `P1`} |
| Next step (worked out, not stored) | next_step {status, text, owners[]} in the student record and in each placement summary. owners are the roles that act now (empty when complete). Statuses in order: `advisor_needed`, `goals_needed`, `agreement_signoff`, `log_revision`, `log_acknowledgement`, `action_overdue`, `complete`, `period_upcoming`, `period_in_progress`, `period_ended`. Period 2 logs are not part of Period 1's steps |
| Placement summary (`GET /api/p07/placements`) | the placement fields plus display_name, agreement_status, counts {logs_awaiting_supervisor, overdue_actions}, next_step. `?advisor=` keeps one advisor's placements (P7-02). supervisor_contact is left out unless `viewer_role` is a staff role (default `student`) |

**Rules:**
- Placements:
  - only `university_confirmed`, received once;
  - one active placement per student;
  - the listing must be published;
  - the period must be a valid date range.
- The advisor signs only after being assigned. The agreement locks when all three have signed.
- Adding or removing a goal resets the sign-offs and is logged (`goal_added`, `goal_removed`).
- A revision must change the log text.
- A judgement accepts only usable evidence. Evidence from another period, or dated after the demo date, returns
  `422` with `errors.evidence_ids` naming it.
- An outcome can be `achieved` in the final review only with evidence dated inside the period, or reviewed
  P06 evidence. Period 2 logs and evidence never count for Period 1.

## Assistant (owner P06/P07; merges the P01–P03 FAQ bot)

| Record | Fields |
|---|---|
| Approved entry (`seed/assistant/faq.json` + `assistant_entries`) | faq_id `FAQ-01`…, topic, question, alternatives[], keywords[], answer, source, team; coordinator entries have status `pending`/`approved` and are used only once approved |
| Handed-over question (`assistant_questions`) | question_id `Q-001`, question, asked_by_role, student_id, reason, count, status `open`/`answered`/`dismissed`, reply, replied_by/at. One record per question and student: the same student asking again adds 1 to count; another student gets a record of their own, so the reply reaches them. Only an `open` question can be answered or dismissed (else 409) |
| Answer (`POST /api/assistant/ask`) | kind `answer`/`handoff`/`refused`/`chat`, mode `retrieval`/`llm`, basis `approved`/`general`/`none`, answer, faq_id(s), source, guard (`privacy`/`pii`/`policy`/`confidence`), question_id (set only when the question really was handed over), approved_text, model, reason |
| Status (`GET /api/assistant/status`) | mode, model, approved_entries, llm_enabled, llm_calls_today, daily_cap, per_minute, note (for everyone, follows the mode), setup_hint (for the coordinator: how to switch the model on; null in model mode). **Never the key.** |

**Guards, in order:**
1. Personal information: refused and not stored.
2. Another named student: the privacy answer.
3. A policy topic (pay, GPA, visas, credits, deadlines, …) that the closest confident approved entry does not
   cover: handed to the coordinator. Once the coordinator approves an entry that covers it, that entry is the
   answer, and approving it closes the open questions it answers.
4. A score below 0.45, or fewer than 2 shared terms: handed to the coordinator.

The optional model (OpenRouter) sees only the question and the closest approved entries. It never sees
privacy questions, and its citations are limited to the entries it was sent.

**Answer rule (Team P6/P7, Sprint 4: hybrid, leaning flexible):**
- An approved entry that fits is the answer, with its source: `basis: approved`. In model mode the approved text
  is returned in `approved_text`. When retrieval is confident but the model cites nothing, that entry is still returned.
- When no entry fits, the model may still give friendly general guidance, labelled `basis: general`. It is never
  presented as a programme rule, and the UI says "General guidance — not an approved programme answer".
- A policy topic no approved entry covers always goes to the coordinator, even if the model did not ask for it.
  Otherwise the model's `needs_coordinator` decides.
- No bare "I don't know". A hand-over is warm and says where the reply will appear: students see the
  coordinator's replies under "Your questions" in the chat and on the Assistant page.
- Greetings, thanks and goodbyes get a short reply (`kind: chat`) and are never handed over.

**Model key and limits:**
- The key is the school's and is read on the server only, from the first place that sets it:
  1. the environment;
  2. `backend/.env`;
  3. the repo `.env`;
  4. (recommended) a secrets file outside the repo: `$COOP_SECRETS_FILE`, or by default `~/.config/coop-platform/secrets.env` with `chmod 600`.
- Blank values in files are skipped. An empty environment variable still wins; the e2e tests use this to force retrieval mode.
- Model calls are capped:
  - per visitor per minute: `ASSISTANT_LLM_PER_MINUTE`, default 8;
  - per day for the whole site: `ASSISTANT_LLM_DAILY_CAP`, default 300, reset at local midnight on the real date.
- `ASSISTANT_LLM=off` switches the model off.
- A capped call falls back to the approved text, and `reason` says why. Retrieval answers are never capped.
- Behind the tunnel, a visitor is identified by `CF-Connecting-IP` or the right-most `X-Forwarded-For` entry. These headers are trusted only on requests from the loopback address.

---

## Handoffs between modules (live calls; each one writes a `handoffs` record)

| From → To | kind | Payload (agreed fields) | Trigger |
|---|---|---|---|
| P05 → P06 | `skill_gap` | gap_id, student_id, skill_id, opportunity_id, reason, recommendation_id, opportunity_version, profile_version | Student presses **Prepare →** on a gap. Status `no_p06_module` if P06 has no module for the skill |
| P06 → P01 | `reviewed_skill` | student_id, skill_id, evidence_id, outcome (`demonstrated` / `needs_more_evidence` / `not_demonstrated`), reviewer, review_date | Every reviewer decision; `demonstrated` also creates the new profile version and reruns matching |
| P06 → P07 | `readiness_summary` | student_id, demonstrated [{skill_id, evidence_id, review_date}], in_progress [skill_id] | A skill is demonstrated |
| P04 → P07 | `confirmed_placement` | placement_id, status `university_confirmed`, student_id, opportunity_id, employer_name, location, role, period_start, period_end, supervisor_name, supervisor_contact, academic_advisor (null), application_id, opportunity_version, confirmed_by, confirmed_at | Coordinator confirms a placement (also stored in `p07_handoffs` with P07's receipt result) |

`GET /api/handoffs?to_module=&student_id=` lists them; the Records page exports them as JSON.
`POST /api/p07/placements/import` still accepts the v3 file format as a fallback.

## Platform records

| Record | Fields |
|---|---|
| Event (`events`, `GET /api/events`) | event_id (`id`), at, module (`owner`), actor_role (`role`), actor_name (`actor`), action, ref, text |
| Demo settings (`demo_settings`) | `today` (demo date), `scenario` (`fresh`, `reviewed`, `midpoint`, `end`) |

## API overview

Full, typed list: http://127.0.0.1:8000/docs (FastAPI OpenAPI).

| Module | Endpoints |
|---|---|
| P01 | `GET /api/students`, `GET /api/students/{id}`, `GET /api/students/{id}/profile`, `PUT …/profile/draft`, `POST …/profile/submit`, `POST …/profile/review`, `GET …/profile/export`, `GET …/profile-versions`, `POST …/profile-updates` |
| P02/P03 | `GET/POST /api/submissions`, `POST /api/submissions/{id}/resubmit`, `POST …/revise`, `GET …/versions`, `POST …/decision`, `GET /api/review-queue`, `GET /api/review/checklist`, `POST /api/opportunities/{id}/publish`, `POST …/close`, `GET …/decisions` |
| P04 | `GET /api/opportunities`, `POST /api/applications`, `POST /api/applications/draft`, `PUT/POST /api/applications/{id}[/submit]`, `POST …/decisions`, `POST …/interview[/complete]`, `POST …/offer-response`, `POST …/withdraw`, `POST …/confirm-placement`, `GET /api/applications`, `GET /api/students/{id}/applications`, `GET /api/placements` |
| P05 | `POST/GET /api/students/{id}/recommendations`, `GET …/recommendation-runs`, `POST /api/recommendations/{id}/gaps/{skill}/handoff`, `POST …/flags`, `GET /api/corrections`, `POST /api/corrections/{id}/record|accept`, `POST /api/ai/statement-draft`, `GET /api/p05/evaluation` |
| P06 | `/api/p06/modules`, `/students/{id}/plan`, `/students/{id}/gaps`, `/resources/{module}/complete`, `/board[/items…]`, `/submissions`, `/review-queue`, `GET /api/p06/submissions[?status=]` (all students, for reviewers), `/submissions/{ev}/review`, `/students/{id}/readiness`, `/gaps` |
| P07 | `/api/p07/students/{id}`, `/placements[/import]`, `/placements/{id}/advisor`, `/agreement/goals[/{g}/remove]`, `/agreement/sign`, `/logs`, `/logs/{id}/revise|acknowledge|request-detail`, `/milestones`, `/judgements/{lo}`, `/actions`, `/actions/{id}/close`, `/employer-feedback`, `/final-review` |
| Assistant | `/api/assistant/ask`, `/status`, `/faq`, `/questions[/{id}/reply|dismiss]`, `/entries[/{id}/approve|discard]` |
| Shared | `/api/home/journey/{id}`, `/api/home/todos`, `/api/home/counts`, `/api/events`, `/api/handoffs`, `/api/people`, `/api/demo/settings`, `/api/demo/today`, `/api/demo/reset` |
