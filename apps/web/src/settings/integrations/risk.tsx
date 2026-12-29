import { Badge, CodeBlock, Icon, ListRow, SectionHeader } from "@unicron/ui";
import type { Look } from "@warpcore/contracts/integrations";
import { RowGroup } from "../../shell/row-group";
import { OpenLink } from "./shared";
import { fileSize, onGitHub, reasonGroups, riskOf, type Risk } from "./words";

/** How risky a part is, in a word. No concern has no badge: it says nothing. */
export const RiskMark = ({ risk, locked = false }: { risk: Risk; locked?: boolean }) =>
  risk === "clear-risk" ? (
    <span className="flex flex-wrap items-center gap-2">
      <Badge tone="critical">
        <Icon name="warning--alt" />
        Clear risk
      </Badge>
      {locked && (
        <Badge tone="neutral">
          <Icon name="locked" />
          Locked
        </Badge>
      )}
    </span>
  ) : (
    <Badge tone="warning">
      <Icon name="view" />
      Worth a look
    </Badge>
  );

/** Why a part has its rating: each reason, with the lines, the file, or the report behind it. */
export function Why({ look, part }: { look: Pick<Look, "location" | "commit">; part: Parameters<typeof reasonGroups>[0] }) {
  const groups = reasonGroups(part);
  const risk = riskOf(part);
  return (
    <div className="flex flex-col gap-4">
      {risk && (
        <div>
          <RiskMark risk={risk} />
        </div>
      )}
      {groups.map((g) => (
        <div key={g.what} className="flex flex-col gap-2">
          <SectionHeader title={g.title} level={3} />
          {g.shown.map((r) => (
            <CodeBlock key={r.file} label={r.file} codeLabel={`${g.title}, in ${r.file}`} code={r.lines.map((l) => `${l.line}  ${l.text}`).join("\n")} copy={false} wrap />
          ))}
          {g.files.length > 0 && (
            <RowGroup label={g.title}>
              {g.files.map((r) => {
                const href = r.report ?? onGitHub(look, part, r.file);
                return (
                  <ListRow
                    key={`${r.file} ${r.report ?? ""}`}
                    role="listitem"
                    size="compact"
                    metaStyle="plain"
                    leading={<Icon name="document" tone="muted" />}
                    title={r.file}
                    meta={r.bytes === undefined ? undefined : fileSize(r.bytes)}
                    action={href && <OpenLink href={href}>{r.report ? "Read the report" : "Open on GitHub"}</OpenLink>}
                  />
                );
              })}
            </RowGroup>
          )}
        </div>
      ))}
    </div>
  );
}
