import type { ReactNode } from "react";
import { Button } from "@unicron/ui";

/** One step's page: what it asks, the choices, and the way on at the foot. */
export function StepPage({
  title,
  line,
  children,
  next,
  onBack,
  aside,
}: {
  title: string;
  line: string;
  children: ReactNode;
  next: { label: string; onClick: () => void; disabled?: boolean; busy?: boolean };
  onBack?: () => void;
  /** At the start of the foot: another way through ("Skip for now"). */
  aside?: ReactNode;
}) {
  return (
    <main className="flex h-full min-w-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto px-8 pt-10 pb-6 pointer-fine:fade-y">
        <div className="flex max-w-xl flex-col gap-5">
          <div className="flex flex-col gap-1.5">
            {/* Focused when the step changes, so a screen reader starts from the new page. */}
            <h1 tabIndex={-1} data-step-title="" className="type-title outline-none">
              {title}
            </h1>
            <p className="type-body text-text-secondary">{line}</p>
          </div>
          {children}
        </div>
      </div>
      <div className="px-8">
        <div className="flex h-18 max-w-xl items-center gap-2 rule-t">
          {aside}
          <span className="flex-1" />
          {onBack && (
            <Button variant="secondary" onClick={onBack}>
              Back
            </Button>
          )}
          <Button onClick={next.onClick} disabled={next.disabled || next.busy} aria-busy={next.busy || undefined}>
            {next.label}
          </Button>
        </div>
      </div>
    </main>
  );
}
