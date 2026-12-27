import { BranchMark, buttonVariants, HoverCardTitle, StatusDot, StatusStack, statusStackWords } from "@unicron/ui";
import { together, type Place } from "./place-status";

/** Most lines a card holds: past this it's a page, and the place itself is that. */
const MOST = 4;

/** A row's card: its whole name, then what's going on there, each with the one thing to do about it. */
export function PlaceCard({ title, place, quiet }: { title: string; place: Place | undefined; /** Said when nothing's going on. */ quiet: string }) {
  const lines = place?.lines.slice(0, MOST) ?? [];
  return (
    <div className="flex flex-col gap-3">
      <HoverCardTitle>{title}</HoverCardTitle>
      {lines.length === 0 && <p className="text-text-secondary">{quiet}</p>}
      {lines.length > 0 && (
        <ul className="flex flex-col gap-3">
          {lines.map((it, at) => (
            <li key={at} className="flex items-start gap-2">
              <span className="flex h-5 w-4 shrink-0 items-center justify-center">{it.kind === "pull" ? <BranchMark state={it.pull!} size="sm" aria-hidden /> : <StatusDot kind={it.kind} />}</span>
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 type-ui text-text-body">{it.title}</span>
                {it.detail && <span className="line-clamp-1 type-caption text-text-secondary">{it.detail}</span>}
              </span>
              <a href={it.href} aria-label={`${it.act}: ${it.title}`} className={buttonVariants({ variant: it.act === "Answer" ? "default" : it.kind === "scheduled" ? "ghost" : "secondary", size: "sm" })} {...(it.kind === "pull" ? { target: "_blank", rel: "noreferrer" } : undefined)}>
                {it.act}
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** A folded list's rows, said on its heading. */
export function FoldedStatus({ places }: { places: readonly (Place | undefined)[] }) {
  const { status, pulls } = together(places);
  const words = statusStackWords({ items: status, pulls });
  if (words.length === 0) return null;
  return (
    <span className="flex items-center">
      <StatusStack items={status} pulls={pulls} />
      <span className="sr-only">{words.join(", ")}</span>
    </span>
  );
}
