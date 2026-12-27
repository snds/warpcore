import type { ReactNode } from "react";
import { ListRow } from "@unicron/ui";
import type { LibraryItem } from "@warpcore/contracts";
import { UNTITLED } from "../chat/title";
import { metaLine, When } from "../shell/when";

/** What a doc row needs. A doc listed inside its own chat has no chat title to say. */
export type DocRowDoc = Pick<LibraryItem, "id" | "title" | "kind" | "updatedAt"> & { sessionId?: string | null; sessionTitle?: string | null };

/**
 * One canvas or note, in any list of docs: its title, then `<project> · <chat title> · edited 3h`
 * (the project where the list names it, TH.3). No status: a doc has none. A search passes what it
 * matched as `snippet`. The row is a link to the doc.
 */
export function DocRow({ doc, selected = false, href, snippet, project }: { doc: DocRowDoc; selected?: boolean; href: string; snippet?: ReactNode; project?: string | null }) {
  return (
    <ListRow
      role="listitem"
      data-doc={doc.id}
      data-kind={doc.kind}
      metaStyle="plain"
      selected={selected}
      current="page"
      href={href}
      title={doc.title}
      meta={metaLine(project, doc.sessionTitle === undefined || doc.sessionId === null ? null : (doc.sessionTitle ?? UNTITLED), <When at={doc.updatedAt} prefix="edited" />)}
      detail={snippet}
    />
  );
}
