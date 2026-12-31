import { useId, useState } from "react";
import { Button, Icon } from "@unicron/ui";
import { expertOf, type ExpertReview } from "@warpcore/contracts";

const nameOf = (it: ExpertReview) => expertOf(it.by)?.name ?? "Another expert";
const listed = (reviews: ExpertReview[]) => new Intl.ListFormat("en-US").format(reviews.map(nameOf));

const things = (count: number) => (count === 1 ? "one small thing" : `${count} small things`);

/** One review in the work's history, with all it said. */
export const reviewLine = (it: ExpertReview) => `${nameOf(it)} ${it.passes ? `passed it${it.fixed ? `, and fixed ${things(it.fixed.length)}` : ""}` : it.passes === false ? "found problems" : "couldn't review it"}${it.words ? `: ${it.words}` : ""}`;

/** Which experts read the changes before you (agent roles canvas). What they found opens in place. */
export function ExpertReviews({ reviews }: { reviews: ExpertReview[] }) {
  const [shown, setShown] = useState(false);
  const [polish, setPolish] = useState(false);
  const [found, small] = [useId(), useId()];
  const passed = reviews.filter((it) => it.passes);
  const fixed = reviews.flatMap((it) => it.fixed ?? []);
  const open = reviews.filter((it) => it.passes === false);
  const missed = reviews.filter((it) => it.passes === null);
  return (
    <ul aria-label="Reviews" className="flex flex-col gap-1 type-ui">
      {open.length > 0 && (
        <li className="flex flex-col gap-2">
          <span className="flex items-center gap-2">
            <span className="flex shrink-0 text-warning-text">
              <Icon name="warning" size="sm" />
            </span>
            <Button variant="link" size="inline" aria-expanded={shown} aria-controls={found} onClick={() => setShown(!shown)}>
              {`${listed(open)} found problems`}
            </Button>
          </span>
          <div id={found} hidden={!shown} className={shown ? "flex flex-col gap-2 ps-6 pb-1" : undefined}>
            {open.map((it) => (
              <p key={it.by} className="whitespace-pre-wrap wrap-anywhere text-text-secondary">
                {open.length > 1 ? `${nameOf(it)}: ${it.words}` : it.words}
              </p>
            ))}
          </div>
        </li>
      )}
      {passed.length > 0 && (
        <li className="flex items-center gap-2">
          <span className="flex shrink-0 text-text-secondary">
            <Icon name="checkmark" size="sm" />
          </span>
          <span className="min-w-0 wrap-anywhere">{`${listed(passed)} passed it`}</span>
        </li>
      )}
      {fixed.length > 0 && (
        <li className="flex flex-col gap-2">
          <span className="flex items-center gap-2">
            <span className="flex shrink-0 text-text-secondary">
              <Icon name="edit" size="sm" />
            </span>
            <Button variant="link" size="inline" aria-expanded={polish} aria-controls={small} onClick={() => setPolish(!polish)}>
              {`${listed(reviews.filter((it) => it.fixed))} fixed ${things(fixed.length)}`}
            </Button>
          </span>
          <div id={small} hidden={!polish} className={polish ? "flex flex-col gap-2 ps-6 pb-1" : undefined}>
            {fixed.map((it) => (
              <p key={`${it.path} ${it.was}`} className="wrap-anywhere">
                <del className="text-text-secondary">{it.was}</del> <ins className="no-underline">{it.now}</ins>
              </p>
            ))}
          </div>
        </li>
      )}
      {missed.length > 0 && (
        <li className="flex items-center gap-2 text-text-secondary">
          <span className="flex shrink-0">
            <Icon name="information" size="sm" />
          </span>
          <span className="min-w-0 wrap-anywhere">{`Not reviewed by ${listed(missed)}`}</span>
        </li>
      )}
    </ul>
  );
}
