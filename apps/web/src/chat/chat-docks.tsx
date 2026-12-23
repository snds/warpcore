import { useEffect, useState } from "react";
import {
  AdaptivePopover,
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  FilterChip,
  Icon,
  MetaItem,
  MetaList,
  Progress,
} from "@unicron/ui";
import type { ChatContext, ChecklistItem } from "@warpcore/contracts";
import { usd } from "./provenance";
import { api } from "./api";
import { useConversation } from "./conversation-state";
import { expiryWords, useConnectorExpiry } from "../shell/connector-expiry";

const NUMBER = new Intl.NumberFormat();

/**
 * pi-desktop's agent checklist, docked above the composer: the plan the chat's model keeps, as one quiet line
 * (`Plan · 2 of 5`) that opens to each step. It scrolls inside its own box, so a long plan never pushes the chat.
 */
export function ChecklistDock() {
  const { checklist } = useConversation();
  if (!checklist?.length) return null;
  return <Checklist items={checklist} />;
}

export function Checklist({ items }: { items: ChecklistItem[] }) {
  const done = items.filter((i) => i.done).length;
  const current = items.find((i) => !i.done);
  const line =
    done === items.length
      ? `Plan · all ${items.length} done`
      : `Plan · ${done} of ${items.length} · ${current!.text}`;
  return (
    <div data-checklist-dock="" className="rule-box rounded-lg">
      <Collapsible>
        <CollapsibleTrigger
          render={<Button variant="ghost-muted" size="sm" block />}
        >
          <Icon
            name={
              done === items.length ? "checkmark--outline" : "list--checked"
            }
            size="sm"
          />
          <span className="min-w-0 flex-1 truncate text-start">{line}</span>
          <Icon name="chevron--down" size="sm" />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <ul
            aria-label="Plan"
            className="flex max-h-40 flex-col gap-1 overflow-y-auto px-3 pb-2 pointer-fine:fade-y"
          >
            {items.map((item, i) => (
              <li
                key={i}
                className={`flex items-start gap-2 type-caption ${item.done ? "text-text-secondary" : "text-text-body"}`}
              >
                <Icon
                  name={item.done ? "checkmark--outline" : "radio-button"}
                  size="sm"
                />
                <span className="min-w-0 flex-1">
                  {item.text}
                  <span className="sr-only">
                    {item.done ? ", done" : ", to do"}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}

/**
 * pi-desktop's suggested next steps, under the newest reply: up to three chips. A tap fills the box and never
 * sends, so nothing happens without the person. Gone once they type or send.
 */
export function NextSteps({
  messageId,
  stored,
}: {
  messageId: string;
  stored: string[] | null | undefined;
}) {
  const { session, draft, setDraft, live } = useConversation();
  const [steps, setSteps] = useState<string[]>(stored ?? []);
  const sessionId = session?.id ?? null;
  useEffect(() => {
    if (stored?.length) return setSteps(stored);
    if (!sessionId) return;
    let current = true;
    api.nextSteps(sessionId, messageId).then(
      (found) => current && setSteps(found),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [messageId, sessionId, stored]);
  if (steps.length === 0 || draft.trim() || live) return null;
  return (
    <div
      role="group"
      aria-label="Suggested next messages"
      data-next-steps=""
      className="flex flex-wrap gap-1"
    >
      {steps.map((step) => (
        <FilterChip
          key={step}
          kind="button"
          keepCase
          onClick={() => {
            setDraft(step);
            requestAnimationFrame(() =>
              document
                .querySelector<HTMLElement>('[data-slot="composer-field"]')
                ?.focus(),
            );
          }}
        >
          {step}
        </FilterChip>
      ))}
    </div>
  );
}

/** How full, as the chip says it: `12%`. An estimate, and the panel says so. */
export const fillPercent = (fill: number) =>
  `${Math.min(100, Math.round(fill * 100))}%`;

/**
 * pi-desktop's context meter, a quiet chip among the composer's: how full the chat's memory is. It opens to the
 * detail: the estimate, when older turns are summarised, and what the last reply used. State only on the chip.
 */
export function ContextMeter() {
  const { session, live, messages } = useConversation();
  const [context, setContext] = useState<ChatContext | null>(null);
  const [open, setOpen] = useState(false);
  const sessionId = session?.id ?? null;
  const newest = messages.at(-1)?.id;
  useEffect(() => {
    if (!sessionId || live) return;
    let current = true;
    api.chatContext(sessionId).then(
      (c) => current && setContext(c),
      () => current && setContext(null),
    );
    return () => {
      current = false;
    };
  }, [sessionId, live, newest]);
  if (!context || context.turns === 0) return null;
  const percent = fillPercent(context.fill);
  return (
    <AdaptivePopover
      open={open}
      onOpenChange={setOpen}
      overline="Chat"
      title="Memory"
      side="top"
      align="start"
      trigger={
        <FilterChip
          kind="button"
          data-context-meter=""
          aria-label={`Chat memory about ${percent} full. Show details`}
        >
          <span className="inline-flex items-center gap-1">
            <Icon name="dashboard" size="sm" />
            {percent}
          </span>
        </FilterChip>
      }
    >
      <div className="flex flex-col gap-3">
        <Progress
          value={Math.min(100, context.fill * 100)}
          aria-label={`About ${percent} full`}
          tone={context.fill >= context.summariseAt ? "warning" : "neutral"}
        />
        <MetaList>
          <MetaItem label="Full">{`About ${percent} (an estimate)`}</MetaItem>
          <MetaItem label="Older turns">
            {context.summarised
              ? "Summarised into one note"
              : `Summarised past ${fillPercent(context.summariseAt)}`}
          </MetaItem>
          {context.last?.inputTokens != null &&
            context.last.outputTokens != null && (
              <MetaItem label="Last reply">{`${NUMBER.format(context.last.inputTokens)} in, ${NUMBER.format(context.last.outputTokens)} out`}</MetaItem>
            )}
          {context.last?.costUsd != null && (
            <MetaItem label="Its cost">
              {usd(Number(context.last.costUsd))}
            </MetaItem>
          )}
        </MetaList>
      </div>
    </AdaptivePopover>
  );
}

/**
 * Failover (2026-11-28): a connector whose sign-in has run out, said where the chat uses it, as one chip
 * above the composer. Its popover says how to reconnect: the sign-in runs again on the Synapse computer.
 */
export function ConnectorDown() {
  const { connector } = useConnectorExpiry(true);
  if (connector?.state !== "needs_signin") return null;
  return (
    <AdaptivePopover
      overline="Connector"
      title={`${connector.name} unavailable`}
      side="top"
      align="start"
      trigger={
        <FilterChip kind="button" data-connector-down="" aria-label={`${connector.name} unavailable. How to reconnect`}>
          <span className="inline-flex items-center gap-1">
            <Icon name="warning" size="sm" />
            {`${connector.name} unavailable`}
          </span>
        </FilterChip>
      }
    >
      <p className="type-body">{expiryWords(connector)}</p>
      <p className="type-caption text-muted-foreground">To reconnect, run its sign-in again on the Synapse computer.</p>
    </AdaptivePopover>
  );
}
