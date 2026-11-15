import { Badge, Icon } from "@unicron/ui";
import type { TaskView } from "@warpcore/contracts";

/**
 * inf-10, w6-02: what a game did to a task, at a glance. A controller while it's held for one; a controller and
 * the alias it moved to once it has moved off the desktop's model. The sentence is its name, for screen readers
 * and on hover.
 */
export function gamingWords(gaming: NonNullable<TaskView["gaming"]>, alias: string): string {
  return gaming.how === "paused" ? "Paused while the desktop games. It goes on when the game ends." : `Moved from ${gaming.fromAlias} to ${alias} for a game. It finishes there.`;
}

export function GamingMark({ task }: { task: Pick<TaskView, "gaming" | "alias"> }) {
  const gaming = task.gaming;
  if (!gaming) return null;
  const words = gamingWords(gaming, task.alias);
  return (
    <span className="flex shrink-0" data-gaming={gaming.how}>
      <Badge variant="outline" role="img" aria-label={words} title={words}>
        <Icon name="game--console" data-icon="inline-start" aria-hidden />
        {gaming.how === "migrated" && (
          <>
            <Icon name="arrow--right" aria-hidden />
            <span aria-hidden>{task.alias}</span>
          </>
        )}
      </Badge>
    </span>
  );
}

/** The badge's word: what the game did, in two or three words (Warpcore U-14). */
export function gamingBadgeWord(gaming: NonNullable<TaskView["gaming"]>, alias: string): string {
  return gaming.how === "paused" ? "Paused for a game" : `Moved to ${alias}`;
}

/**
 * The run row's badge for a game (Warpcore U-14): neutral, never the live colour (a hold is not
 * agent activity), with the controller and the full sentence as its name.
 */
export function GamingBadge({ task }: { task: Pick<TaskView, "gaming" | "alias"> }) {
  const gaming = task.gaming;
  if (!gaming) return null;
  const words = gamingWords(gaming, task.alias);
  return (
    <Badge tone="neutral" role="img" aria-label={words} title={words} data-gaming={gaming.how}>
      <Icon name="game--console" data-icon="inline-start" aria-hidden />
      <span aria-hidden>{gamingBadgeWord(gaming, task.alias)}</span>
    </Badge>
  );
}
