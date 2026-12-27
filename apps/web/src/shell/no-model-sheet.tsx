import { useEffect } from "react";
import { AdaptiveDialog, Button, IconTile, ListRow, Skeleton } from "@unicron/ui";
import type { ProviderInfo } from "@warpcore/contracts";
import { settingsPath } from "../chat/route";
import { loadProviders, useProviders } from "../settings/models/providers-store";
import { navigate } from "./navigation";
import { RowChevron } from "./row-group";

const FEW = 3;

/** The quickest to connect from a phone: a sign-in first, then a free one, whose key is one paste. */
export function quickest(providers: readonly ProviderInfo[]): ProviderInfo[] {
  const rank = (it: ProviderInfo) => (it.signIn ? 0 : it.plan === "free" && !it.needsAccountId ? 1 : 2);
  return providers.filter((it) => !it.custom && !it.connected && rank(it) < 2).sort((a, b) => rank(a) - rank(b)).slice(0, FEW);
}

/** The first run on a phone (setup canvas, board P): a sheet over Home, so the app is already there behind it. */
export function NoModelSheet({ onLater, onLeave }: { onLater: () => void; onLeave: () => void }) {
  const { data, failed } = useProviders();
  useEffect(() => void loadProviders(), []);
  const go = (id?: string) => {
    onLeave();
    navigate(settingsPath("models", id));
  };
  return (
    <AdaptiveDialog
      open
      onOpenChange={(next) => !next && onLater()}
      title="No model yet"
      description="Your server is set up, but nothing can answer chats yet."
      footer={
        <>
          <Button variant="secondary" onClick={onLater}>
            Later
          </Button>
          <Button onClick={() => go()}>See all providers</Button>
        </>
      }
    >
      {data ? (
        <div role="list" aria-label="Connect one" className="row-group">
          {quickest(data.providers).map((it) => (
            <ListRow
              key={it.id}
              role="listitem"
              metaStyle="plain"
              title={it.label}
              meta={it.signIn ? "Sign in" : "Free, with limits"}
              leading={<IconTile icon={it.signIn ? "login" : "cloud"} size="m" />}
              onClick={() => go(it.id)}
              action={<RowChevron />}
            />
          ))}
        </div>
      ) : failed ? null : (
        <Skeleton variant="row" />
      )}
    </AdaptiveDialog>
  );
}
