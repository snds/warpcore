import { AppFrameDetail, AppFrameList, EmptyState, useAppFrame } from "@unicron/ui";
import { DOCS_PATH, type Route } from "../chat/route";
import { goBack } from "../shell/navigation";
import { PAGE_TOP } from "../layout/measure";
import { ShellNotices } from "../shell/notices";
import { scrollContentToTop, useReselect, useSectionRefresh } from "../shell/refresh";
import { DocReader } from "./doc-reader";
import { docsShape, DocsList, DocsListsReload, useDocsLists } from "./docs-list";

/**
 * The Docs section (Warpcore U-16, U-17): every canvas and note from every chat, and one of them
 * open at its own address, `/docs/<id>` (Warpcore 13).
 *
 * - From 1024 px the list stands at the left and the reader beside it. Nothing opens until the
 *   person picks a doc (decisions §9): the list doesn't put what waits on them first.
 * - Narrower, the list is the screen and a doc is pushed over it; Back returns to the list.
 */
export function DocsSection({ route }: { route: Route }) {
  const { split, phone } = useAppFrame();
  const lists = useDocsLists();
  const refresh = useSectionRefresh(lists.load);
  // A second press on the Docs tab: the list, its top, and every read again (the shell's defaults).
  useReselect("docs", () => scrollContentToTop());
  const id = route.kind === "doc" ? route.id : null;
  const empty = docsShape(lists).empty;
  const reader = id !== null || (split && !empty);

  return (
    <DocsListsReload.Provider value={lists.load}>
      {/* With nothing at all, the empty list has the room: a reader beside it would have nothing to pick. */}
      <AppFrameList size={empty && !id ? "fill" : "default"} onRefresh={refresh.onRefresh}>
        {!reader && <ShellNotices />}
        <DocsList lists={lists} openId={id} />
      </AppFrameList>
      {reader && (
        <AppFrameDetail bleed={id !== null} open={id !== null} size="fill" onBack={() => goBack(DOCS_PATH)} backLabel="Back to Library" aria-label="Doc">
          {id ? (
            <div className={phone ? undefined : `flex h-full min-h-0 flex-col ${PAGE_TOP} ${split ? "" : "ps-4"}`}>
              {/* The wider of the two: a banner keeps the width it has on every other page (Sean, 2026-12-22). */}
              <ShellNotices />
              <DocReader key={id} docId={id} layout="page" />
            </div>
          ) : (
            <>
              <ShellNotices />
              <EmptyState icon="document" title="Nothing open" body="Pick a doc to see it here." />
            </>
          )}
        </AppFrameDetail>
      )}
    </DocsListsReload.Provider>
  );
}
