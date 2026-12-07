/**
 * The "Next step" banner that P06 (preparation) and P07 (placement) share, so the two pages show it the same way:
 * what happens next, whose move it is, and an optional button to where the work is done. Each page decides the text,
 * the roles that act and the tone. Used only by those two pages: no other team's page depends on it.
 */
import type { ReactNode } from "react";
import type { Role } from "@/api/types";
import { Notice } from "@/components/kit";
import { Badge } from "@/components/ui";
import { roleLabel, useDemo } from "@/context/DemoContext";

export function NextStepBanner({ text, owners, done = false, tone = "blue", action }: {
  text: ReactNode;
  /** The roles that act next. The current role sees "Your move"; other roles see who it is waiting for. */
  owners: Role[];
  /** Nothing is left to do: the banner says "Complete" in green. */
  done?: boolean;
  /** "warn" when work was sent back or is overdue. */
  tone?: "blue" | "warn";
  /** For example a button that opens the tab where the step is done. */
  action?: ReactNode;
}) {
  const { role } = useDemo();
  return (
    <Notice tone={done ? "ok" : tone}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="font-semibold">{done ? "Complete" : "Next step"}</span>
        {!done && owners.length > 0 && (owners.includes(role) ? <Badge tone="gold">Your move</Badge>
          : <span>Waiting for: {owners.map(roleLabel).join(", ")}</span>)}
        <span className="min-w-0 basis-full sm:basis-auto sm:flex-1">{text}</span>
        {action}
      </div>
    </Notice>
  );
}
