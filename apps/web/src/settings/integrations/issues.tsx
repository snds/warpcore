import { useState } from "react";
import { AdaptiveDialog, Badge, Button, Checkbox, HoverCard, HoverCardContent, HoverCardTitle, HoverCardTrigger, Icon, ListRow, useAppFrame } from "@unicron/ui";
import type { Integration, Issue } from "@warpcore/contracts/integrations";
import { settingsPath } from "../../chat/route";
import { counted } from "../../shell/format";
import { navigate } from "../../shell/navigation";
import { RowChevron, RowGroup } from "../../shell/row-group";
import { Compared, goingOn } from "./checks";
import { RiskMark, Reasons } from "./risk";
import { hideIssues } from "./store";
import { issueWords, openIssues, SHOWN_ISSUES } from "./words";

const Mark = ({ issue }: { issue: Issue }) => <Icon name={issue.rating === "clear-risk" ? "warning--alt" : "view"} className={issue.rating === "clear-risk" ? "text-critical-text" : "text-warning-text"} />;

/** On the list: how many there are, and on hover or focus what they are. Red when one is a clear risk. */
export function IssueCount({ i }: { i: Integration }) {
  const { phone } = useAppFrame();
  const open = openIssues(i);
  if (open.length === 0)
    return i.on && goingOn(i.check) ? (
      <Badge>
        <Icon name="time" />
        Not checked yet
      </Badge>
    ) : null;
  const badge = (
    <Badge tone={open.some((it) => it.rating === "clear-risk") ? "critical" : "warning"}>
      <Icon name={open.some((it) => it.rating === "clear-risk") ? "warning--alt" : "view"} />
      {counted(open.length, "issue")}
    </Badge>
  );
  // A tap opens the page, which has them all.
  if (phone) return badge;
  return (
    <HoverCard>
      <HoverCardTrigger
        delay={0}
        render={
          <button type="button" aria-label={`${counted(open.length, "issue")} in ${i.name}`} className="flex rounded-full outline-none focus-visible:ring-2 focus-visible:ring-(--line-focus)" onClick={() => navigate(settingsPath("integrations", i.id))}>
            {badge}
          </button>
        }
      />
      <HoverCardContent align="end">
        <HoverCardTitle>{counted(open.length, "issue")}</HoverCardTitle>
        <ul className="flex flex-col gap-2">
          {open.slice(0, SHOWN_ISSUES).map((it) => (
            <li key={it.id} className="flex items-start gap-2">
              <span className="flex h-5 items-center">
                <Mark issue={it} />
              </span>
              <span>{issueWords(it)}</span>
            </li>
          ))}
          {open.length > SHOWN_ISSUES && <li>{`and ${open.length - SHOWN_ISSUES} more`}</li>}
        </ul>
      </HoverCardContent>
    </HoverCard>
  );
}

/** Its page: every issue, the worst first, why, and "Don't show again" for one, several, or all. Hiding changes nothing else. */
export function Issues({ i, onChange }: { i: Integration; onChange: (work: Promise<unknown>) => void }) {
  const { phone } = useAppFrame();
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [showing, setShowing] = useState(false);
  const [why, setWhy] = useState<Issue | null>(null);
  const open = openIssues(i);
  const hidden = i.issues.filter((it) => it.hidden);
  const on = open.filter((it) => picked.has(it.id));
  if (open.length + hidden.length === 0) return null;
  const set = (issues: Issue[], hide: boolean) => {
    setPicked(new Set());
    onChange(hideIssues(i.id, issues.map((it) => it.id), hide));
  };
  const title = open.length ? counted(open.length, "issue") : "Issues";
  return (
    <RowGroup label="Issues" title={title}>
      {open.length > 0 && (
        <ListRow
          role="listitem"
          size="compact"
          metaStyle="plain"
          leading={<Checkbox aria-label="All issues" checked={on.length === open.length} indeterminate={on.length > 0 && on.length < open.length} onCheckedChange={(all) => setPicked(new Set(all ? open.map((it) => it.id) : []))} />}
          title={on.length ? `${on.length} picked` : "All"}
          action={
            <Button size="sm" variant="secondary" disabled={on.length === 0} onClick={() => set(on, true)}>
              Don't show again
            </Button>
          }
        />
      )}
      {open.map((it) => (
        <ListRow
          key={it.id}
          role="listitem"
          size="compact"
          metaStyle="plain"
          leading={
            <span className="flex items-center gap-3">
              <Checkbox
                aria-label={issueWords(it)}
                checked={picked.has(it.id)}
                onCheckedChange={(yes) => {
                  const next = new Set(picked);
                  yes ? next.add(it.id) : next.delete(it.id);
                  setPicked(next);
                }}
              />
              <Mark issue={it} />
            </span>
          }
          title={issueWords(it)}
          meta={it.lines.find((l) => l.hit) ? `${it.file}, line ${it.lines.find((l) => l.hit)!.line}` : it.file}
          onClick={phone ? () => setWhy(it) : undefined}
          action={
            phone ? (
              <RowChevron />
            ) : (
              <Button size="sm" variant="secondary" aria-label={`See why: ${issueWords(it)}`} onClick={() => setWhy(it)}>
                See why
              </Button>
            )
          }
        />
      ))}
      {hidden.length > 0 && (
        <ListRow
          role="listitem"
          size="compact"
          metaStyle="plain"
          leading={<Icon name="view--off" tone="muted" />}
          title={`${hidden.length} hidden`}
          action={
            <Button size="sm" variant="secondary" onClick={() => (showing ? (setShowing(false), set(hidden, false)) : setShowing(true))}>
              {showing ? "Show all again" : "Show"}
            </Button>
          }
        />
      )}
      {showing &&
        hidden.map((it) => (
          <ListRow
            key={it.id}
            role="listitem"
            size="compact"
            metaStyle="plain"
            leading={<Mark issue={it} />}
            title={issueWords(it)}
            action={
              <Button size="sm" variant="secondary" aria-label={`Show again: ${issueWords(it)}`} onClick={() => set([it], false)}>
                Show again
              </Button>
            }
          />
        ))}
      {why && (
        <AdaptiveDialog open size="form" title={issueWords(why)} onOpenChange={(yes) => !yes && setWhy(null)} footer={<Button onClick={() => setWhy(null)}>Done</Button>}>
          <div className="flex flex-col gap-4">
            <div>
              <RiskMark risk={why.rating} />
            </div>
            {why.says === undefined ? <Reasons title={issueWords(why)} reasons={[why]} /> : <Compared found={why} />}
          </div>
        </AdaptiveDialog>
      )}
    </RowGroup>
  );
}
