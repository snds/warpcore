import type { ToolCall } from "@warpcore/contracts";
import { Banner, Button, Icon } from "@unicron/ui";
import { useEffect, useId, useState } from "react";
import { keptIn } from "./card-bits";
import { ExpertEditor, useChangeExperts } from "./expert-editor";
import { OWN_ICON } from "./expert-icons";
import { loadOwnExperts } from "./own-experts";

/** An expert the project's chat added from the person's skills (agent roles canvas, "New experts"): who it is and what it covers, always shown. */
export function ExpertAdded({ call }: { call: ToolCall }) {
  const kept = keptIn(call, "expert", "name");
  const [problem, setProblem] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const { own, put, remove } = useChangeExperts(setProblem);
  const titleId = useId();
  const it = kept && own.find((one) => one.id === kept.expert);
  const missing = Boolean(kept) && !it;
  useEffect(() => {
    // Added a moment ago, so a list read before that doesn't have it.
    if (missing) void loadOwnExperts(true).catch(() => undefined);
  }, [missing]);
  if (!kept) return null;
  return (
    <div data-expert-added="" role="group" aria-labelledby={titleId} className="rule-box mt-2 flex min-w-0 flex-col rounded-lg">
      <div className="flex min-w-0 items-start gap-2 p-3">
        <Icon name={OWN_ICON} size="sm" />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p id={titleId} className="type-ui-emphasis wrap-anywhere text-text-body">{`New expert: ${it?.name ?? kept.name}`}</p>
          {it && <p className="type-ui wrap-anywhere text-text-secondary">{it.covers}</p>}
        </div>
        {it?.removed && <span className="shrink-0 type-caption text-text-secondary">Removed</span>}
      </div>
      {it && !it.removed && (
        <div className="rule-t flex flex-wrap items-center gap-2 p-3">
          <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
            Change
          </Button>
          <Button variant="ghost" size="sm" onClick={() => void remove(it)}>
            Remove
          </Button>
        </div>
      )}
      {problem && <Banner tone="critical" size="compact" body={problem} />}
      {open && it && (
        <ExpertEditor
          expert={it}
          onClose={() => setOpen(false)}
          onSaved={(saved) => {
            put(saved);
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}
