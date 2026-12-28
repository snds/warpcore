import { useState } from "react";
import { AdaptiveDialog, Button, Icon, IconButton, ListRow } from "@unicron/ui";
import { isLocalModel, tryOrder, type AliasInfo, type ProvidersResponse } from "@warpcore/contracts";
import { api } from "../../chat/api";
import { aliasLabel } from "../../chat/auto-alias";
import { modelName } from "../../chat/provenance";
import { applyProviders } from "./providers-store";
import { wordsFor } from "./words";

export const ORDER_CAPTION = "Warpcore tries them in this order. Free plans that may learn from what you send always come after the others.";

/**
 * The providers a person can move in a job group: each connected one that stands in for the group's
 * model, in the order the gateway tries them. Claude's own last answer and the desktop's model stay put.
 */
export function movable(data: ProvidersResponse, info: AliasInfo) {
  const standIns = data.providers.filter((p) => p.connected && p.aliases.some((a) => a.alias === info.alias && a.model !== info.fallback));
  return tryOrder(standIns, info.alias, data.order?.[info.alias] ?? []);
}

/**
 * Reorder a job group (held-back item, 2026-11-30): who answers first when the desktop can't. Up and
 * down buttons rather than dragging, so it works the same with a finger, a mouse and a keyboard. Each
 * move saves at once; the gateway moves its deployments and keeps their keys.
 */
export function JobGroupOrder({ info, data, onClose, onSaved }: { info: AliasInfo; data: ProvidersResponse; onClose: () => void; onSaved: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rows = movable(data, info);
  const last = data.providers.find((p) => p.connected && p.aliases.some((a) => a.alias === info.alias && a.model === info.fallback));

  const move = (from: number, to: number) => {
    const next = rows.map((p) => p.id);
    const [id] = next.splice(from, 1);
    next.splice(to, 0, id!);
    save(next);
  };

  /** An empty order is the default: free before paid. */
  const save = (next: string[]) => {
    setBusy(true);
    setError(null);
    api.reorderJobGroup(info.alias, next).then(
      (fresh) => {
        applyProviders(fresh);
        onSaved();
        setBusy(false);
      },
      (err: unknown) => {
        setError(wordsFor(err));
        setBusy(false);
      },
    );
  };

  // A plan that may train always sits after the rest in the gateway, so a move across that line does nothing.
  const canSwap = (a: number, b: number) => b >= 0 && b < rows.length && rows[a]!.trains === rows[b]!.trains;

  return (
    <AdaptiveDialog
      open
      size="form"
      title={aliasLabel(info.alias)}
      description={ORDER_CAPTION}
      onOpenChange={(open) => !open && onClose()}
      footer={
        <>
          {data.canEdit && (data.order?.[info.alias]?.length ?? 0) > 0 && (
            <Button type="button" variant="ghost" disabled={busy} onClick={() => save([])}>
              Reset to default
            </Button>
          )}
          <Button type="button" variant="secondary" onClick={onClose}>
            Done
          </Button>
        </>
      }
    >
      <ul role="list" aria-label={`Who answers ${aliasLabel(info.alias)}, in order`} className="row-group" data-job-group-order={info.alias}>
        {isLocalModel(info.model) && <ListRow render={<li />} leading={<Icon name="laptop" />} title="Your desktop" meta={modelName(info.model)} />}
        {rows.map((p, i) => {
          const model = p.aliases.find((a) => a.alias === info.alias)?.model ?? "";
          return (
            <ListRow
              key={p.id}
              render={<li />}
              data-order-row={p.id}
              title={p.label}
              meta={modelName(model)}
              action={
                data.canEdit ? (
                  <span className="flex items-center gap-1">
                    <IconButton icon="arrow--up" size="icon-sm" label={`Try ${p.label} sooner`} disabled={busy || !canSwap(i, i - 1)} onClick={() => move(i, i - 1)} />
                    <IconButton icon="arrow--down" size="icon-sm" label={`Try ${p.label} later`} disabled={busy || !canSwap(i, i + 1)} onClick={() => move(i, i + 1)} />
                  </span>
                ) : undefined
              }
            />
          );
        })}
        <ListRow render={<li />} title={last ? `${last.label}, last` : "Last answer"} meta={modelName(info.fallback)} />
      </ul>
      {error && (
        <p role="alert" className="type-caption pt-2 text-critical-text">
          {error}
        </p>
      )}
    </AdaptiveDialog>
  );
}
