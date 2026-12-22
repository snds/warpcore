import { useEffect, useState } from "react";
import { IconTile, ListRow, useAppFrame } from "@unicron/ui";
import { RecentResponse, type RecentItem } from "@warpcore/contracts";
import { apiRequest, Offline } from "../chat/api";
import { useOnline } from "../chat/connection";
import { offlineNotes } from "../notes/offline-notes";
import { docPath, notesPath } from "../chat/route";
import { useProjectNames } from "../shell/projects";
import { RowChevron, RowGroup } from "../shell/row-group";
import { metaLine, When } from "../shell/when";

/** Kept between visits, so Home doesn't redraw when it comes back. */
let kept: RecentItem[] = [];

/** Home's "Recently changed": the last few notes and docs that changed, across projects. Nothing yet, or a failed read, draws nothing. */
export function RecentOnHome() {
  const [items, setItems] = useState(kept);
  const names = useProjectNames();
  const { phone } = useAppFrame();
  const online = useOnline();
  useEffect(() => {
    let live = true;
    apiRequest(RecentResponse, "/recent").then(
      (r) => {
        kept = r.items;
        void offlineNotes.keepRecent(r.items);
        if (live) setItems(r.items);
      },
      async (err) => {
        const here = err instanceof Offline ? await offlineNotes.recent() : undefined;
        if (live && here) setItems(here);
      },
    );
    return () => {
      live = false;
    };
  }, [online]);
  if (items.length === 0) return null;
  return (
    <RowGroup label="Recently changed" title="Recently changed" data-slot="home-recent">
      {items.map((item) => (
        <ListRow
          key={item.docId ?? item.itemId}
          role="listitem"
          metaStyle="plain"
          href={item.docId ? docPath(item.docId) : notesPath(item.projectId ?? "me", { item: item.itemId! })}
          leading={<IconTile icon={item.docId ? "document" : "notebook"} size="m" />}
          title={item.title}
          meta={metaLine(item.projectId ? names.get(item.projectId) : "Your notes", phone && <When at={item.changedAt} />)}
          status={phone ? undefined : <When at={item.changedAt} />}
          action={phone ? <RowChevron /> : undefined}
        />
      ))}
    </RowGroup>
  );
}
