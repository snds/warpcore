import type { ReactNode } from "react";
import { Icon, type IconName } from "@unicron/ui";

/** One part of an About tab: its name, then what's known, over a rule. */
export function Part({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="-mx-4 flex flex-col gap-1 px-4 py-4 rule-b first:pt-2">
      <div className="flex min-h-8 items-center justify-between gap-2">
        <h3 className="type-ui-emphasis">{title}</h3>
        {action && <div className="type-ui">{action}</div>}
      </div>
      {children}
    </section>
  );
}

/** One thing about it: what it is, then what it's set to. */
export function Fact({ label, action, children }: { label: string; action?: ReactNode; children: ReactNode }) {
  return (
    <div className="grid min-h-8 grid-cols-[--spacing(24)_minmax(0,1fr)] items-center gap-x-2 type-ui">
      <dt className="text-text-secondary">{label}</dt>
      <dd className="flex min-w-0 items-center gap-2">
        <div className="flex min-w-0 flex-1 items-center">{children}</div>
        {action && <div className="type-ui">{action}</div>}
      </dd>
    </div>
  );
}

/** A quiet line that leads somewhere, or only names something: its icon, what it is, and one more word about it. */
export function Line({ icon, mark, name, detail, action, href, onClick }: { icon?: IconName; mark?: ReactNode; name: string; detail?: ReactNode; /** A control at the end of the line. */ action?: ReactNode; href?: string; onClick?: (event: React.MouseEvent) => void }) {
  const body = (
    <>
      {mark ?? (icon && <Icon name={icon} size="sm" />)}
      <span className="min-w-0 truncate type-ui">{name}</span>
      {detail && <span className="shrink-0 type-caption text-text-secondary">{detail}</span>}
    </>
  );
  const look = "flex min-h-8 min-w-0 flex-1 items-center gap-2 pointer-coarse:min-h-11";
  return (
    <li className="flex items-center gap-2">
      {href ? (
        <a href={href} onClick={onClick} className={`${look} -mx-2 rounded-md px-2 hover:bg-state-hover active:bg-state-pressed`} {...(/^https?:/.test(href) ? { target: "_blank", rel: "noreferrer" } : undefined)}>
          {body}
        </a>
      ) : (
        <span className={look}>{body}</span>
      )}
      {action}
    </li>
  );
}
