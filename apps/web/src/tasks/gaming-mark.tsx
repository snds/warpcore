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
        <Icon name="sports_esports" data-icon="inline-start" aria-hidden />
        {gaming.how === "migrated" && (
          <>
            <Icon name="arrow_forward" aria-hidden />
            <span aria-hidden>{task.alias}</span>
          </>
        )}
      </Badge>
    </span>
  );
}
