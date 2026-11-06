import { Button, Icon, Item, ItemContent, ItemDescription, ItemGroup, ItemTitle } from "@unicron/ui";
import { useConversation } from "./conversation-state";
import { UNTITLED } from "./conversation";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "4m", "3h", "2d", then a date: a list row has room for very little. */
export function ago(updatedAt: string, now = Date.now()) {
  const since = now - new Date(updatedAt).getTime();
  if (since < MINUTE) return "now";
  if (since < HOUR) return `${Math.floor(since / MINUTE)}m`;
  if (since < DAY) return `${Math.floor(since / HOUR)}h`;
  if (since < 7 * DAY) return `${Math.floor(since / DAY)}d`;
  return new Date(updatedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** Every conversation, with New at the top. Shown beside the content, or in a sheet where there's no room. */
export function ConversationList({ viewer, onChosen, onCollapse }: { viewer: string | null | undefined; onChosen?: () => void; onCollapse?: () => void }) {
  const { sessions, session, open, startNew } = useConversation();

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 p-2">
      {/* In a sheet, the sheet has its own title and close button. */}
      {onCollapse && (
        <div className="flex shrink-0 items-center justify-between gap-2 px-2 py-1">
          <span className="font-semibold tracking-tight">Warpcore</span>
          <Button variant="ghost" size="icon" aria-label="Hide conversations" aria-expanded onClick={onCollapse}>
            <Icon name="left_panel_close" />
          </Button>
        </div>
      )}

      <div className="shrink-0 *:w-full">
        <Button
          variant="outline"
          onClick={() => {
            startNew();
            onChosen?.();
          }}
        >
          <Icon name="add" data-icon="inline-start" />
          New conversation
        </Button>
      </div>

      <nav aria-label="Conversations" className="min-h-0 flex-1 overflow-y-auto">
        {sessions.length === 0 ? (
          <p className="px-2 py-4 text-center text-sm text-muted-foreground">Your conversations will appear here.</p>
        ) : (
          <ItemGroup>
            {sessions.map((s) => (
              <div key={s.id} role="listitem">
                <Item
                  size="xs"
                  render={<button type="button" />}
                  aria-current={s.id === session?.id ? "page" : undefined}
                  data-selected={s.id === session?.id ? "true" : undefined}
                  onClick={() => {
                    void open(s.id);
                    onChosen?.();
                  }}
                >
                  <ItemContent>
                    <ItemTitle>{s.title ?? UNTITLED}</ItemTitle>
                    <ItemDescription>{ago(s.updatedAt)}</ItemDescription>
                  </ItemContent>
                </Item>
              </div>
            ))}
          </ItemGroup>
        )}
      </nav>

      {viewer !== undefined && <p className="shrink-0 truncate px-2 py-1 text-xs text-muted-foreground">{viewer ?? "Not signed in"}</p>}
    </div>
  );
}
