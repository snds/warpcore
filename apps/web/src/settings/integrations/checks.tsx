import { useCallback, useEffect, useRef, useState } from "react";
import { Button, CodeBlock, Icon, ListRow } from "@unicron/ui";
import type { Issue, Look, Noticed, SourceCheck } from "@warpcore/contracts/integrations";
import { counted } from "../../shell/format";
import { RowGroup } from "../../shell/row-group";
import { readCheck } from "./store";
import { REACHES } from "./words";

/** The check goes on by itself, so a screen that shows it asks how it's going. */
const EVERY_MS = 3_000;
export const goingOn = (check: SourceCheck | undefined) => check !== undefined && ["waiting", "now", "getting", "stuck"].includes(check.state);

/** How the helper's check of what was looked at is going, while the dialog that shows it is open. */
export function useSourceCheck(look: Look | null): { check: SourceCheck | undefined; first: () => void } {
  const [check, setCheck] = useState<SourceCheck>();
  const at = look && { location: look.location, ...(look.commit && { commit: look.commit }) };
  const [location, commit] = [at?.location, at?.commit];
  const ask = useCallback(
    // Without an answer there's nothing to say about it, and adding goes on as before.
    (first: boolean) => (location ? readCheck({ location, commit, first }).then(setCheck, () => undefined) : Promise.resolve()),
    [location, commit],
  );
  useEffect(() => void ask(false), [ask]);
  const going = goingOn(check);
  useEffect(() => {
    if (!going) return;
    const timer = setInterval(() => void ask(false), EVERY_MS);
    return () => clearInterval(timer);
  }, [going, ask]);
  return { check, first: () => void ask(true) };
}

/** Where the helper's check is, and Check now to move it to the front. Once it's done, only for whoever saw it wait. */
export function CheckRow({ check, onFirst }: { check: SourceCheck; onFirst: () => void }) {
  const waited = useRef(false);
  const [asked, setAsked] = useState(false);
  if (goingOn(check)) waited.current = true;
  const now = (label: string) => (
    <Button
      size="sm"
      variant="secondary"
      loading={asked && check.state === "failed"}
      onClick={() => {
        setAsked(true);
        onFirst();
      }}
    >
      {label}
    </Button>
  );
  const row = (icon: "time" | "checkmark" | "warning--alt" | "renew", title: string, meta?: string, action?: ReturnType<typeof now>) => (
    <ListRow role="listitem" size="compact" metaStyle="plain" leading={<Icon name={icon} tone="muted" />} title={title} meta={meta} action={action} />
  );
  const who = check.by === "claude" ? "Claude" : "The helper";
  const yet = `${who} hasn't checked this yet`;
  switch (check.state) {
    case "now":
      return row("renew", `${who} is checking it now`);
    case "waiting":
      return row("time", yet, check.ahead ? `${counted(check.ahead, "source")} ${check.ahead === 1 ? "is" : "are"} ahead of it` : "It's next", check.ahead ? now("Check now") : undefined);
    case "getting":
      return row("time", yet, check.got === null ? "It's still downloading" : `It's still downloading, ${Math.floor(check.got * 100)}% done`);
    case "stuck":
      return row("time", yet, "There isn't enough free space to download it");
    case "failed":
      return row("warning--alt", `${who} couldn't check this`, undefined, now("Try again"));
    case "done":
      return waited.current && !check.noticed.length ? row("checkmark", `${who} found nothing to point out`) : null;
    default:
      return null;
  }
}

const place = (file: string, line: number | undefined) => (line === undefined ? file : `${file}, line ${line}`);

/** What a part says it does, beside what else it does. */
export function Compared({ found }: { found: Pick<Noticed | Issue, "by" | "what" | "says" | "file" | "lines"> }) {
  const title = REACHES[found.what] ?? "Does something it doesn't mention";
  const hit = found.lines.find((l) => l.hit)?.line;
  if (!found.says) return <CodeBlock label={place(found.file, hit)} codeLabel={`${title}, in ${found.file}`} code={found.lines.map((l) => `${l.line}  ${l.text}`).join("\n")} copy={false} wrap />;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <RowGroup label="It says" title="It says">
          <ListRow role="listitem" size="compact" metaStyle="plain" title={<span className="line-clamp-4 whitespace-normal">{found.says.text || "Nothing about what it does"}</span>} meta={found.says.at && place(found.says.at.file, found.says.at.line)} />
        </RowGroup>
        <RowGroup label="It also does" title="It also does">
          <ListRow role="listitem" size="compact" metaStyle="plain" title={<span className="whitespace-normal">{title}</span>} meta={place(found.file, hit)} />
        </RowGroup>
      </div>
      <p className="flex items-center gap-2 type-caption text-text-secondary">
        <Icon name="machine-learning-model" />
        {`Noticed by ${found.by === "claude" ? "Claude" : "the helper"}. It can be wrong.`}
      </p>
    </div>
  );
}
