import { Button, Collapsible, CollapsibleContent, CollapsibleTrigger, Icon, StatusDot } from "@unicron/ui";
import { crewIn, type CrewMember, type ToolCall } from "@warpcore/contracts";
import { StreamingText } from "./streaming-text";

/**
 * Who the thread's expert brought in for this reply, and how far each one is (agent roles canvas, "Experts at work").
 * Any of them opens in place to what it was asked and what it made. `ended`: the reply is over, so nobody's at work.
 */
export function Crew({ call, ended = false }: { call: ToolCall; ended?: boolean }) {
  const crew = crewIn(call.arguments);
  if (!crew) return null;
  return (
    <ul aria-label="Brought in" data-crew="" className="rule-box mt-2 flex flex-col rounded-lg">
      {crew.map((it) => (
        <li key={it.name}>
          <Member it={it} state={ended && it.state === "working" ? "failed" : it.state} />
        </li>
      ))}
    </ul>
  );
}

const STATES: Record<CrewMember["state"], string> = { working: "Working", done: "Done", failed: "Didn't finish" };

function Member({ it, state }: { it: CrewMember; state: CrewMember["state"] }) {
  return (
    <Collapsible>
      <CollapsibleTrigger render={<Button variant="ghost-muted" size="sm" block />}>
        <span className="flex min-w-0 flex-1 items-center gap-2 text-start">
          <span className="shrink-0 text-text-body">{it.name}</span>
          <span className="min-w-0 flex-1 truncate">{it.job}</span>
          <span className="flex shrink-0 items-center gap-2 type-caption">
            {state === "working" ? <StatusDot kind="working" /> : <Icon name={state === "done" ? "checkmark" : "warning"} size="sm" />}
            <span className={state === "failed" ? undefined : "sr-only"}>{STATES[state]}</span>
          </span>
        </span>
        <Icon name="chevron--down" size="sm" />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="flex flex-col gap-3 px-3 pt-1 pb-3">
          <p className="rule-l ps-2 type-ui whitespace-pre-wrap wrap-anywhere text-text-secondary">{it.job}</p>
          {it.made && <StreamingText text={it.made} />}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
