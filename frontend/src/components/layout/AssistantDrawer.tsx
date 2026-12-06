import { useQuery } from "@tanstack/react-query";
import { ArrowUp, BookOpen, Sparkles } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "@/api/endpoints";
import { assistant, type AssistantQuestion } from "@/api/modules";
import type { AssistantAnswer } from "@/api/types";
import { useDemo, roleLabel } from "@/context/DemoContext";
import { ErrorNote, StatusBadge, useAction } from "@/components/kit";
import { Badge, OwnerChip, Sheet, SheetClose } from "@/components/ui";
import { cn } from "@/lib/cn";

type Msg =
  | { id: number; from: "user"; text: string }
  | { id: number; from: "bot"; answer: AssistantAnswer }
  | { id: number; from: "error"; question: string; message: string };

const SUGGESTIONS = [
  "Are placements on site?",
  "Does applying mean I got the placement?",
  "How is an opportunity approved?",
  "Who enters my final grade?",
];

let lastId = 0;
const newId = () => ++lastId;

/** A student's questions for the coordinator, with the replies (the drawer and the Assistant page). */
export const useMyQuestions = (studentId: string, enabled = true) =>
  useQuery({ queryKey: ["assistant-mine", studentId], queryFn: () => assistant.questions("", studentId), enabled });

const QUESTION_LABELS: Record<string, string> = { open: "Waiting for the coordinator", answered: "Answered", dismissed: "Closed without a reply" };

export function QuestionList({ items }: { items: AssistantQuestion[] }) {
  return (
    <ul className="space-y-3">
      {[...items].reverse().map((q) => (
        <li key={q.question_id} className="text-[13px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusBadge status={q.status} label={QUESTION_LABELS[q.status]} />
            <span className="font-mono text-[11.5px] text-muted">{q.question_id}</span>
          </div>
          <p className="mt-1">“{q.question}”</p>
          {q.reply && (
            <p className="mt-1.5 rounded-ctl border border-ok/20 bg-ok-50 px-2.5 py-1.5 text-ink">
              {q.reply} <span className="font-semibold">— {q.replied_by ?? "Co-op coordinator"}</span>
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}

function MyQuestions({ studentId }: { studentId: string }) {
  const mine = useMyQuestions(studentId);
  if (mine.isError) return <ErrorNote error={`Couldn't load your questions: ${(mine.error as Error).message}`} onRetry={() => mine.refetch()} />;
  const items = mine.data ?? [];
  if (!items.length) return null;
  const answered = items.filter((q) => q.reply).length;
  return (
    <details className="rounded-card border border-line bg-surface p-3" open={answered > 0}>
      <summary className="cursor-pointer text-[13px] font-semibold">
        Your questions for the coordinator ({items.length}){answered > 0 && ` · ${answered} answered`}
      </summary>
      <div className="mt-2.5">
        <QuestionList items={items} />
      </div>
    </details>
  );
}

/** What the answer rests on, said plainly: an approved source, general guidance, or a hand-over. */
function BotAnswer({ answer: a }: { answer: AssistantAnswer }) {
  const basis = a.basis ?? (a.source ? "approved" : "none");
  const approved = a.mode === "llm" ? (a.approved_text ?? []) : [];
  return (
    <div className="mr-6 rounded-2xl rounded-bl-md border border-line bg-surface px-3.5 py-3 text-sm shadow-sm">
      <p>{a.answer}</p>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {a.kind === "refused" && <Badge tone="bad">Not stored · remove personal details</Badge>}
        {basis === "approved" && a.source && (
          <Badge tone="blue" className="max-w-full rounded-lg whitespace-normal">
            <BookOpen className="h-3 w-3 shrink-0" aria-hidden />
            {a.source}
          </Badge>
        )}
        {basis === "general" && (
          <Badge tone="neutral" className="max-w-full rounded-lg whitespace-normal">General guidance — not an approved programme answer</Badge>
        )}
        {a.question_id && <Badge tone="warn">Sent to coordinator · {a.question_id}</Badge>}
        {a.mode === "llm" && <Badge tone="ai">{basis === "approved" ? "AI-written from approved text" : "AI-written"}</Badge>}
      </div>
      {approved.length > 0 && (
        <details className="mt-2 text-[12.5px]">
          <summary className="cursor-pointer font-medium text-blue">Show the approved answer</summary>
          {approved.map((t) => (
            <p key={t.faq_id} className="mt-1.5 rounded-ctl border border-line bg-bg px-2.5 py-1.5 text-ink">
              <span className="font-semibold">{t.faq_id}:</span> {t.answer}
            </p>
          ))}
        </details>
      )}
    </div>
  );
}

export function AssistantDrawer({
  open,
  onOpenChange,
  seed,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  seed?: string;
}) {
  const { role, studentId } = useDemo();
  const isStudent = role === "student";
  const action = useAction();
  const status = useQuery({ queryKey: ["assistant-status"], queryFn: assistant.status, enabled: open });
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [thinking, setThinking] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  // Asking goes through useAction (a hand-over creates a coordinator question, so every query is refetched), with
  // no toast: the answer shows as soon as it arrives, and a failure stays in the chat with "Try again".
  const ask = (question: string) => {
    setThinking(true);
    action.run(async () => {
      try {
        const answer = await api.askAssistant(question, role, isStudent ? studentId : undefined);
        setMsgs((m) => [...m, { id: newId(), from: "bot", answer }]);
      } catch (error) {
        setMsgs((m) => [...m, { id: newId(), from: "error", question, message: error instanceof Error ? error.message : String(error) }]);
      } finally {
        setThinking(false);
      }
    });
  };

  const send = (q: string) => {
    const question = q.trim();
    if (!question || thinking) return;
    setMsgs((m) => [...m, { id: newId(), from: "user", text: question }]);
    setText("");
    ask(question);
  };

  const retry = (id: number, question: string) => {
    if (thinking) return;
    setMsgs((m) => m.filter((x) => x.id !== id));
    ask(question);
  };

  useEffect(() => {
    if (open && seed) send(seed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, seed]);

  useEffect(() => {
    // Braces matter: newer browsers return a Promise from scrollIntoView, and an
    // effect must not return anything but a cleanup function.
    endRef.current?.scrollIntoView?.({ block: "end" });
  }, [msgs, thinking]);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    send(text);
  };

  const llm = status.data?.mode === "llm";

  return (
    <Sheet open={open} onOpenChange={onOpenChange} side="right" title="Assistant" description="Answers from the approved programme FAQ">
      <div className="flex items-center gap-3 border-b border-line px-5 py-4">
        <div className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-ai to-[#8a5cf6] text-white shadow-sm">
          <Sparkles className="h-[18px] w-[18px]" aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h2 className="text-[15px] font-semibold">Assistant</h2>
            <OwnerChip owner="P06" />
          </div>
          <p className="text-[12.5px] text-muted">Approved FAQ answers first · asking as {roleLabel(role)}</p>
        </div>
        <SheetClose label="Close assistant" />
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto bg-bg/60 px-5 py-5">
        {isStudent && <MyQuestions studentId={studentId} />}
        {msgs.length === 0 && (
          <div className="rounded-card border border-ai-line bg-ai-50 p-4">
            <p className="text-sm font-semibold text-ai">Ask about placements, reviews or grading</p>
            <p className="mt-1 text-[13px] text-ink">
              I answer from the coordinator-approved FAQ and show the source.{" "}
              {llm
                ? "When no approved answer fits, I'll still help with general guidance, marked as such, and pass programme questions to the co-op coordinator."
                : "When no approved answer fits, I'll pass your question to the co-op coordinator."}
              {isStudent && " Their replies appear under “Your questions”."}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  onClick={() => send(s)}
                  className="rounded-full border border-ai-line bg-surface px-3 py-1 text-[12.5px] font-medium text-ai hover:bg-ai hover:text-white"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {msgs.map((m) =>
          m.from === "user" ? (
            <div key={m.id} className="ml-10 rounded-2xl rounded-br-md bg-blue px-3.5 py-2.5 text-sm text-white">
              {m.text}
            </div>
          ) : m.from === "bot" ? (
            <BotAnswer key={m.id} answer={m.answer} />
          ) : (
            <div key={m.id} className="mr-6">
              <ErrorNote error={`Couldn't get an answer: ${m.message}`} onRetry={() => retry(m.id, m.question)} />
            </div>
          ),
        )}
        {thinking && (
          <div className="mr-6 inline-flex gap-1 rounded-2xl rounded-bl-md border border-line bg-surface px-4 py-3" role="status" aria-label="Assistant is typing">
            {[0, 1, 2].map((i) => (
              <span key={i} className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted" style={{ animationDelay: `${i * 120}ms` }} />
            ))}
          </div>
        )}
        <div ref={endRef} />
      </div>

      <form onSubmit={onSubmit} className="border-t border-line bg-surface p-3">
        <div className="flex items-end gap-2 rounded-card border border-line bg-surface p-1.5 focus-within:border-blue">
          <label htmlFor="assistant-input" className="sr-only">
            Your question
          </label>
          <input
            id="assistant-input"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Ask a question…"
            autoComplete="off"
            className="h-9 min-w-0 flex-1 bg-transparent px-2 text-sm outline-none placeholder:text-muted"
          />
          <button
            type="submit"
            disabled={!text.trim() || thinking}
            aria-label="Send question"
            className={cn("grid h-9 w-9 place-items-center rounded-ctl bg-ai text-white transition-opacity disabled:opacity-40")}
          >
            <ArrowUp className="h-4 w-4" aria-hidden />
          </button>
        </div>
        <p className="mt-1.5 px-1 text-[11.5px] text-muted">Answers show their source · never share personal details here.</p>
      </form>
    </Sheet>
  );
}
