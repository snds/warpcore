import type { ReactNode } from "react";
import { AppFrameColumn, AppFrameInset, Button, EmptyState, HoverCard, HoverCardContent, HoverCardTitle, HoverCardTrigger, Icon, IconButton, InitialTile, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Skeleton, useAppFrame } from "@unicron/ui";
import { settingsPath } from "../../chat/route";
import { DetailChrome } from "../../shell/detail-chrome";
import { goBack, navigate } from "../../shell/navigation";
import { loadIntegrations, type IntegrationsState } from "./store";
import { agoWords, initials } from "./words";

export const INTEGRATIONS = settingsPath("integrations");

export const Tile = ({ name, size = "s" }: { name: string; size?: "s" | "m" }) => <InitialTile size={size} initials={initials(name)} />;

/** Opens in the browser, in a new tab. */
export const OpenLink = ({ href, children }: { href: string; children: ReactNode }) => (
  <Button size="sm" variant="secondary" nativeButton={false} render={<a href={href} target="_blank" rel="noreferrer noopener" />}>
    <Icon name="launch" />
    {children}
  </Button>
);

/** One of a few words, in a small select at a row's end. */
export function Choice<T extends string>({ label, value, words, does, start, onChange, disabled }: { /** It sits at the left, so its menu opens from there. */ start?: boolean; label: string; value: T; words: Partial<Record<T, string>>; does?: Partial<Record<T, string>>; onChange: (next: T) => void; disabled?: boolean }) {
  return (
    <Select items={words as Record<string, string>} value={value} onValueChange={(next) => next && onChange(next as T)} disabled={disabled}>
      <SelectTrigger size="sm" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent align={start ? "start" : "end"}>
        {(Object.entries(words) as [T, string][]).map(([key, word]) => (
          <SelectItem key={key} value={key}>
            {does?.[key] ? (
              <span className="flex flex-col">
                {word}
                <span className="type-caption text-text-secondary">{does[key]}</span>
              </span>
            ) : (
              word
            )}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** A page of its own under a settings list, Integrations unless it says: its name in the title row on a desktop, the top bar's Back on a phone. */
export function Page({ title, back = { href: INTEGRATIONS, label: "Integrations" }, actions, wide = false, children }: { title: string; back?: { href: string; label: string }; actions?: ReactNode; wide?: boolean; children: ReactNode }) {
  const { phone } = useAppFrame();
  return (
    <>
      {phone && <DetailChrome title={title} back={{ onBack: () => goBack(back.href), label: `Back to ${back.label}` }} actions={actions} />}
      <AppFrameColumn aria-label={title} list={!phone}>
        <AppFrameInset>
          <div className={`flex flex-col gap-6 pb-8 ${wide ? "" : "mx-auto w-full max-w-(--c-app-frame-reading)"}`}>{children}</div>
        </AppFrameInset>
      </AppFrameColumn>
    </>
  );
}

/** What stands in for the list until there is one: loading, a failure, or no engine to ask. Null once it can be drawn. */
export function notReady({ data, failed, ownersOnly }: IntegrationsState): ReactNode {
  if (data?.available) return null;
  if (data) return <EmptyState icon="cube" title="Integrations need Synapse" actionLabel="Open Connectors" onAction={() => navigate(settingsPath("connectors"))} />;
  if (ownersOnly) return <EmptyState icon="locked" title="Only owners can use integrations" />;
  if (failed) return <EmptyState icon="warning--alt" title="Integrations failed to load" body={failed} actionLabel="Try again" onAction={() => void loadIntegrations()} />;
  return (
    <div role="status" aria-label="Loading integrations" className="flex flex-col gap-2">
      <Skeleton variant="row" />
      <Skeleton variant="row" />
      <Skeleton variant="row" />
    </div>
  );
}

/** When a list was last read, always beside the button that reads it again. `failures` say what didn't answer. */
export function LastUpdated({ word = "Last updated", working = "Updating", at, busy, failures = [], label, onRefresh }: { word?: string; working?: string; at: string | null | undefined; busy: boolean; failures?: { name: string; why: string; again: string }[]; label: string; onRefresh: () => void }) {
  const ago = agoWords(at);
  return (
    <span className="flex items-center gap-2 type-caption text-text-secondary">
      {failures.length > 0 && (
        <HoverCard>
          <HoverCardTrigger
            delay={0}
            render={
              <button type="button" className="flex items-center gap-1 rounded-sm text-warning-text underline decoration-dotted underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-(--line-focus)">
                <Icon name="warning--alt" />
                {failures.length === 1 ? `${failures[0]!.name} failed to load` : `${failures.length} sources failed to load`}
              </button>
            }
          />
          <HoverCardContent align="end">
            {failures.map((f) => (
              <div key={f.name} className="flex flex-col">
                <HoverCardTitle>{f.why}</HoverCardTitle>
                <p>{f.again}</p>
              </div>
            ))}
          </HoverCardContent>
        </HoverCard>
      )}
      <span role="status">{busy ? working : ago ? `${word} ${ago}` : null}</span>
      <IconButton size="icon-sm" icon="renew" label={label} disabled={busy} onClick={onRefresh} />
    </span>
  );
}
