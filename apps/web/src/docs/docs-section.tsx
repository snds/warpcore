import { AppFrameColumn } from "@unicron/ui";
import type { Route } from "../chat/route";
import { ShellNotices } from "../shell/notices";
import { DocReader } from "./doc-reader";
import { DocsList } from "./docs-list";

/**
 * The Docs section: every canvas and note, from every chat, and one of them open at its own
 * address, `/docs/<id>?chat=<chat>`. The doc opens here, in Docs, and no longer in its chat's panel.
 */
export function DocsSection({ route }: { route: Route }) {
  return (
    <AppFrameColumn>
      <div className="flex h-full min-h-0 min-w-0 flex-col">
        <ShellNotices />
        <div className="flex min-h-0 min-w-0 flex-1">{route.kind === "doc" ? <DocReader key={route.id} docId={route.id} layout="page" /> : <DocsList />}</div>
      </div>
    </AppFrameColumn>
  );
}
