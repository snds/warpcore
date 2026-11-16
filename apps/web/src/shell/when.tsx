import { Fragment, type ReactNode } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@unicron/ui";
import { ageWords, rowTime } from "./format";

/**
 * A time in a row, by the rule the four apps share (Warpcore 32): the clock time today, the weekday this week, the
 * date before that, with how long ago as its tooltip, which a screen reader hears as the time's description.
 * `prefix` goes before the time in the same words ("edited").
 */
export function When({ at, prefix, now }: { at: string; prefix?: string; now?: number }) {
  const shown = rowTime(at, now);
  const ago = ageWords(at, now);
  return (
    <Tooltip>
      <TooltipTrigger render={<time dateTime={at} aria-description={ago} />}>{prefix ? `${prefix} ${shown}` : shown}</TooltipTrigger>
      <TooltipContent>{ago}</TooltipContent>
    </Tooltip>
  );
}

/** A meta line with parts that aren't only words (a `When`): ` // ` between them, a missing part left out with its separator. */
export function metaLine(...facts: (ReactNode | null | undefined | false)[]): ReactNode {
  const kept = facts.filter((fact) => fact !== null && fact !== undefined && fact !== false && fact !== "");
  return kept.map((fact, at) => (
    <Fragment key={at}>
      {at > 0 && " // "}
      {fact}
    </Fragment>
  ));
}
