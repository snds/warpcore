import { useCallback, useEffect, useState, type ReactNode } from "react";
import { resetClock } from "./reset";
import { RowGroup } from "../shell/row-group";
import { AppFrameColumn, AppFrameInset, StatusLabel, Banner, Button, EmptyState, FieldRow, FieldRowAction, ListRow, Metric, Progress, SectionHeader, Skeleton, Tooltip, TooltipContent, TooltipTrigger, useAppFrame, type ProgressTone } from "@unicron/ui";
import { SPEND_WARN_AT, type AliasSpend, type Spend, type SpendCaps, type SpendState } from "@warpcore/contracts";
import { api, ApiFailure } from "../chat/api";
import { settingsPath } from "../chat/route";
import { navigate } from "../shell/navigation";
import { aliasLabel } from "../chat/auto-alias";
import { useAppStatus } from "../chat/conversation-state";
import { clockTime, meta } from "../shell/format";
import { ShellNotices } from "../shell/notices";
import { CAPS_UNAVAILABLE, CapsLayer, type CapsField } from "./caps-layer";

export const usd = (value: number) => `$${value.toFixed(2)}`;

/** Ok is the app's own colour, as drawn; near the cap it warns; at the cap it is critical. */
const BAR_TONE: Record<SpendState, ProgressTone> = { ok: "primary", warning: "warning", paused: "critical" };
/** An alias's own bar: ink while there's room, so the page's one primary shape stays the day's bar. */
const ROW_TONE: Record<SpendState, ProgressTone> = { ok: "neutral", warning: "warning", paused: "critical" };

/** The day's state. An older server sends only `warning`, which then says "near cap". */
export const stateOf = (spend: Spend): SpendState => (spend.state !== "ok" ? spend.state : spend.warning ? "warning" : "ok");

/**
 * The day the cap counts, in plain words: `Today` (page review issue 9: no Swiss dates, no UTC). The
 * cap's day ends at 00:00 UTC, so the reset time beside it says when "today" ends on this device.
 */
export const dayWords = (): string => "Today";

/** When the cap resets, on this device's clock: `Resets at 4:00 PM` (the next 00:00 UTC). */
export function resetWords(now = new Date()): string {
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  return `Resets at ${clockTime(next)}`;
}

/** The day's overline, with when it resets as its tooltip, which a screen reader hears as its description. */
function DayLabel() {
  const reset = resetWords();
  return (
    <Tooltip>
      <TooltipTrigger render={<span aria-description={reset} />}>{meta("Spend", dayWords())}</TooltipTrigger>
      <TooltipContent>{reset}</TooltipContent>
    </Tooltip>
  );
}

/** A bar's value and range: the share spent, full at a $0 cap. */
const bar = (todayUsd: number, capUsd: number) => (capUsd > 0 ? { value: Math.min(todayUsd, capUsd), max: capUsd } : { value: 1, max: 1 });

function stateBadge(state: SpendState): ReactNode {
  // One style for status: the mark and a word (page review, 2026-11-28). Purple stays for Needs you.
  if (state === "paused") return <StatusLabel state="paused">Paused</StatusLabel>;
  if (state === "warning") return <StatusLabel state="idle">Near cap</StatusLabel>;
  return null;
}

/** The hero and its bar: today's spend against the day's cap. */
function Today({ spend, hero }: { spend: Spend; hero: boolean }) {
  const state = stateOf(spend);
  const { value, max } = bar(spend.todayUsd, spend.capUsd);
  return (
    <div className="flex max-w-(--c-app-frame-reading) flex-col gap-4" data-state={state}>
      {/* Mobile 14 draws the hero (no rule, the cap beside the amount), but Unicron's hero doesn't shrink and "$3.40"
          runs off a 390 px screen in it: the phone keeps the default size until Unicron has a phone hero (a gap). */}
      <Metric size={hero ? "hero" : "default"} label={<DayLabel />} value={usd(spend.todayUsd)} delta={`of ${usd(spend.capUsd)} today`} badge={stateBadge(state)}>
        <Progress
          variant="segmented"
          segments={hero ? 64 : 32}
          // 8 tall, as the Spend frames draw the day's bar (Unicron 49).
          size={8}
          tone={BAR_TONE[state]}
          value={value}
          max={max}
          tick={spend.capUsd > 0 ? spend.capUsd * SPEND_WARN_AT : undefined}
          aria-label="Today"
          getAriaValueText={() => `${usd(spend.todayUsd)} of ${usd(spend.capUsd)}${state === "paused" ? ", paused" : ""}`}
        />
      </Metric>
      {state === "paused" && <p className="type-body text-muted-foreground">{`Paid models wait until ${resetClock()}. Free local models still answer.`}</p>}
    </div>
  );
}

function AliasRow({ alias }: { alias: AliasSpend }) {
  const { value, max } = bar(alias.todayUsd, alias.capUsd);
  return (
    <ListRow
      render={<li />}
      data-alias={alias.alias}
      data-state={alias.state}
      title={aliasLabel(alias.alias)}
      metaStyle="plain"
      meta={meta(`of ${usd(alias.capUsd)}`, alias.state === "warning" && "near cap", alias.state === "paused" && "paused")}
      status={usd(alias.todayUsd)}
      progress={{ value, max, tone: ROW_TONE[alias.state] }}
    />
  );
}

function ByAlias({ aliases, inset }: { aliases: AliasSpend[]; inset: boolean }) {
  return (
    <section aria-label="By alias" className="flex flex-col">
      <SectionHeader title="By alias" level={2} inset={inset} />
      <ul aria-label="By alias">
        {aliases.map((alias) => (
          <AliasRow key={alias.alias} alias={alias} />
        ))}
      </ul>
    </section>
  );
}

function Caps({ caps, failed, phone, onChange }: { caps: SpendCaps | null; failed: boolean; phone: boolean; onChange: (field: CapsField) => void }) {
  const size = phone ? "stacked" : "default";
  return (
    <section aria-label="Caps" className="flex flex-col">
      <SectionHeader title="Caps" level={2} inset={phone} />
      {failed ? (
        <AppFrameInset>
          <p className="pt-4 type-body text-muted-foreground">{CAPS_UNAVAILABLE}</p>
        </AppFrameInset>
      ) : caps === null ? (
        <AppFrameInset>
          <div className="flex flex-col" aria-busy>
            <Skeleton variant="row" />
            <Skeleton variant="row" />
          </div>
        </AppFrameInset>
      ) : (
        <>
          <FieldRow size={size} inset={phone} label="Daily cap" action={<FieldRowAction onClick={() => onChange("daily")}>Change</FieldRowAction>}>
            {usd(caps.dailyUsd)}
          </FieldRow>
          <FieldRow size={size} inset={phone} label="Each piece of work" rule="both" action={<FieldRowAction onClick={() => onChange("task")}>Change</FieldRowAction>}>
            {usd(caps.taskUsd)}
          </FieldRow>
          <AppFrameInset>
            <p className="pt-3 type-caption text-muted-foreground">{`Warns at 80%. Paid models wait at 100% until ${resetClock()}.`}</p>
          </AppFrameInset>
        </>
      )}
    </section>
  );
}

/** The phone's Today card: the amount against the day's cap, and its bar. */
function PhoneToday({ spend }: { spend: Spend }) {
  const state = stateOf(spend);
  const { value, max } = bar(spend.todayUsd, spend.capUsd);
  return (
    <div data-state={state} className="flex flex-col gap-3 rounded-xl bg-surface-sunken px-4 py-4">
      <p className="flex items-baseline gap-2">
        <span className="type-title text-text-body">{usd(spend.todayUsd)}</span>
        <span className="type-caption text-text-secondary">{`of ${usd(spend.capUsd)} today`}</span>
        {stateBadge(state)}
      </p>
      <Progress variant="bar" tone={BAR_TONE[state]} value={value} max={max} aria-label="Today" getAriaValueText={() => `${usd(spend.todayUsd)} of ${usd(spend.capUsd)}${state === "paused" ? ", paused" : ""}`} />
      {state === "paused" && <p className="type-caption text-text-secondary">{`Paid models wait until ${resetClock()}. Free local models still answer.`}</p>}
    </div>
  );
}

/** The Today card's shape while the first read is on its way, so the cards don't jump when it lands. */
function PhoneTodayLoading() {
  return (
    <div aria-busy aria-label="Loading spend" className="flex flex-col gap-3 rounded-xl bg-surface-sunken px-4 py-4">
      <div className="grid h-8 w-40">
        <Skeleton />
      </div>
      <div className="grid h-1 w-full">
        <Skeleton />
      </div>
    </div>
  );
}

/**
 * A phone's Spending (page review, Spending on a phone): today in one card, the amount in plain type and one
 * solid bar; then By job and Caps as rounded groups, each cap a row with its Change button. No overline, no
 * mono figures, no bars per job.
 */
function PhoneSpend({ spend, caps, capsFailed, onChange }: { spend: Spend | null; caps: SpendCaps | null; capsFailed: boolean; onChange: (field: CapsField) => void }) {
  const change = (field: CapsField, label: string) => (
    <Button variant="secondary" size="sm" aria-label={`Change ${label}`} onClick={() => onChange(field)}>
      Change
    </Button>
  );
  return (
    <div className="flex flex-col gap-6 px-4">
      {spend === null ? <PhoneTodayLoading /> : <PhoneToday spend={spend} />}
      {spend !== null && spend.aliases.length > 0 && (
        <RowGroup label="By job" title="By job">
          {spend.aliases.map((alias) => (
            <ListRow
              key={alias.alias}
              role="listitem"
              data-alias={alias.alias}
              data-state={alias.state}
              metaStyle="plain"
              title={aliasLabel(alias.alias)}
              meta={meta(usd(alias.todayUsd), alias.state === "warning" && "near cap", alias.state === "paused" && "paused")}
            />
          ))}
        </RowGroup>
      )}
      {capsFailed ? (
        <p className="type-body text-text-secondary">{CAPS_UNAVAILABLE}</p>
      ) : caps === null ? (
        <div className="row-group" aria-busy>
          <Skeleton variant="row" />
          <Skeleton variant="row" />
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <RowGroup label="Caps" title="Caps">
            <ListRow role="listitem" data-cap="daily" metaStyle="plain" title="Each day" meta={usd(caps.dailyUsd)} action={change("daily", "the daily cap")} />
            <ListRow role="listitem" data-cap="task" metaStyle="plain" title="Each piece of work" meta={usd(caps.taskUsd)} action={change("task", "the cap for each piece of work")} />
          </RowGroup>
          <p className="px-1 type-caption text-text-secondary">{`Warns at 80%. Paid models wait at 100% until ${resetClock()}.`}</p>
        </div>
      )}
    </div>
  );
}

/** While the first read is on its way: the hero's label and number, and the bar. */
function TodayLoading({ hero }: { hero: boolean }) {
  return (
    <div className="flex max-w-(--c-app-frame-reading) flex-col gap-4" aria-busy aria-label="Loading spend">
      <div className="grid h-4 w-48">
        <Skeleton />
      </div>
      <div className={hero ? "grid h-36 w-96" : "grid h-11 w-32"}>
        <Skeleton />
      </div>
      <div className="grid h-1 w-full">
        <Skeleton />
      </div>
    </div>
  );
}

/**
 * Spend (Warpcore U-20; Mobile 14, Desktop 11): what was spent today against the day's cap, each
 * alias against its own, and the two caps. Only the blocks the server has numbers for: no month,
 * no per-task lists. The top bar's status is the way in on a desktop (it carries `aria-current`
 * here; no tab is active), the first row of Settings on a phone. A saved cap closes its layer
 * silently and the page and the top bar read spend again.
 */
export function SpendPage() {
  const { refreshSpend } = useAppStatus();
  const { layout, phone } = useAppFrame();
  const [spend, setSpend] = useState<Spend | null>(null);
  const [failed, setFailed] = useState(false);
  /** A Warpcore on one computer counts no spending: nothing failed, and there are no caps to set. */
  const [untracked, setUntracked] = useState(false);
  const [caps, setCaps] = useState<SpendCaps | null>(null);
  const [capsFailed, setCapsFailed] = useState(false);
  const [changing, setChanging] = useState<CapsField | null>(null);
  const [checking, setChecking] = useState(false);

  const readSpend = useCallback(() => {
    setChecking(true);
    return api.spend().then(
      (read) => {
        setSpend(read);
        setFailed(false);
      },
      (err) => (err instanceof ApiFailure && err.status === 404 ? setUntracked(true) : setFailed(true)),
    ).finally(() => setChecking(false));
  }, []);

  useEffect(() => {
    void readSpend();
    api.spendCaps().then(setCaps, () => setCapsFailed(true));
  }, [readSpend]);

  const hero = !phone;
  const aliases = spend?.aliases ?? [];
  const twoColumns = layout === "expanded";
  const retry = (
    <Button variant="secondary" size="sm" loading={checking} onClick={() => void readSpend()}>
      Try again
    </Button>
  );

  const today =
    spend !== null ? (
      <Today spend={spend} hero={hero} />
    ) : failed ? null : (
      <TodayLoading hero={hero} />
    );

  if (untracked)
    return (
      <AppFrameColumn id="settings-spend" aria-label="Spend" list={!phone}>
        <ShellNotices align="start" />
        <h1 className="sr-only">Spend</h1>
        <EmptyState icon="money" title="Spending isn't tracked here" body="Your plans and keys have their own limits." actionLabel="Open Providers" onAction={() => navigate(settingsPath("models"))} />
      </AppFrameColumn>
    );

  return (
    <AppFrameColumn id="settings-spend" aria-label="Spend" list={!phone}>
      <ShellNotices align="start" />
      {phone && (spend !== null || !failed) ? (
        <div className="flex flex-col gap-4 pb-6">
          {/* A phone names the page in the top bar, as every pushed screen does (phone review G1); wider screens name it in the shell. */}
          <h1 className="sr-only">Spend</h1>
          {failed && (
            <AppFrameInset>
              <Banner tone="critical" size="compact" title="Spend couldn't be loaded." action={retry} />
            </AppFrameInset>
          )}
          <PhoneSpend spend={spend} caps={caps} capsFailed={capsFailed} onChange={setChanging} />
        </div>
      ) : (
      <div className="flex flex-col gap-6 pb-6">
        <h1 className="sr-only">Spend</h1>
        {spend === null && failed ? (
          <EmptyState tone="critical" title="Spend couldn't be loaded" body="Check your connection and try again." actionLabel="Try again" onAction={() => void readSpend()} />
        ) : (
          <AppFrameInset>
            <div className="flex flex-col gap-4">
              {failed && <Banner tone="critical" size="compact" title="Spend couldn't be loaded." action={retry} />}
              {today}
            </div>
          </AppFrameInset>
        )}
        {/* One box either way, so Caps stays mounted when the aliases arrive. With none, Caps keeps the hero's width. */}
        <div
          className={
            aliases.length === 0
              ? phone
                ? "flex flex-col"
                : "flex max-w-(--c-app-frame-reading) flex-col pt-6"
              : twoColumns
                ? "grid grid-cols-[3fr_2fr] items-start gap-9 pt-6"
                : phone
                  ? "flex flex-col gap-6"
                  : "flex flex-col gap-12 pt-6"
          }
        >
          {aliases.length > 0 && <ByAlias aliases={aliases} inset={phone} />}
          {/* With nothing loaded at all, the page says so once. */}
          {!(spend === null && failed && capsFailed) && <Caps caps={caps} failed={capsFailed} phone={phone} onChange={setChanging} />}
        </div>
      </div>
      )}
      <CapsLayer
        open={changing !== null}
        onOpenChange={(open) => !open && setChanging(null)}
        caps={caps}
        focus={changing ?? undefined}
        onSaved={(kept) => {
          setCaps(kept);
          void readSpend();
        }}
      />
    </AppFrameColumn>
  );
}
