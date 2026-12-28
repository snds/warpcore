import type { Project } from "@warpcore/contracts";
import { ProjectLinksResponse, type AskEachOther, type ChangeLinkRequest, type ProjectLink } from "@warpcore/contracts/project-asks";
import { Banner, EmptyState, IconTile, NativeSelect, NativeSelectOption, Skeleton, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, useAppFrame } from "@unicron/ui";
import { useEffect, useState } from "react";
import { apiRequest } from "../chat/api";
import { useConversation } from "../chat/conversation-state";
import { projectMark, useProjects } from "../shell/projects";
import { wordsFor } from "../tasks/task-block";

const ASKS: { value: AskEachOther; label: string }[] = [
  { value: "always", label: "Without asking me" },
  { value: "ask", label: "Ask me first" },
  { value: "never", label: "Never" },
];

/**
 * Linked projects (coordination canvas, "Links"). Asking holds for both directions; reading is its own choice, one
 * direction at a time. Every project on the same side of the privacy line is here, so there's nothing to link first.
 */
export function ProjectLinks({ project }: { project: Project }) {
  const { phone } = useAppFrame();
  const { sessions } = useConversation();
  const projects = useProjects(sessions);
  const [links, setLinks] = useState<ProjectLink[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    apiRequest(ProjectLinksResponse, `/projects/${project.id}/links`).then(
      (r) => live && setLinks(r.links),
      (err) => live && setProblem(wordsFor(err)),
    );
    return () => {
      live = false;
    };
  }, [project.id]);

  const change = async (link: ProjectLink, to: ChangeLinkRequest) => {
    const put = (next: ProjectLink) => setLinks((all) => all?.map((it) => (it.project.id === link.project.id ? next : it)) ?? null);
    setProblem(null);
    put({ ...link, ...to });
    try {
      await apiRequest(ProjectLinksResponse, `/projects/${project.id}/links/${link.project.id}`, to, "PUT");
    } catch (err) {
      put(link);
      setProblem(wordsFor(err));
    }
  };

  const name = (link: ProjectLink) => {
    const mark = projectMark(projects.find((it) => it.id === link.project.id) ?? { id: link.project.id });
    return (
      <span className="flex min-w-0 items-center gap-2 type-ui-emphasis">
        <IconTile icon={mark.icon} swatch={mark.swatch} size="s" />
        <span className="truncate">{link.project.name}</span>
      </span>
    );
  };
  const asks = (link: ProjectLink) => (
    <NativeSelect aria-label={`${project.name} and ${link.project.name} ask each other`} value={link.asks} onChange={(event) => void change(link, { asks: event.target.value as AskEachOther })}>
      {ASKS.map((it) => (
        <NativeSelectOption key={it.value} value={it.value}>
          {it.label}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  );
  const reads = (link: ProjectLink) => (
    <NativeSelect aria-label={`What ${link.project.name} reads here`} value={link.reads ? "notes" : "nothing"} onChange={(event) => void change(link, { reads: event.target.value === "notes" })}>
      <NativeSelectOption value="nothing">Nothing</NativeSelectOption>
      <NativeSelectOption value="notes">Notes</NativeSelectOption>
    </NativeSelect>
  );
  const readsHere = `It reads ${project.name}`;

  return (
    <div className="flex flex-col gap-3">
      {problem && <Banner tone="critical" size="compact" body={problem} />}
      {links === null ? (
        !problem && <Skeleton variant="row" />
      ) : links.length === 0 ? (
        <EmptyState title="No other projects yet" />
      ) : phone ? (
        <ul role="list" aria-label="Linked projects" className="flex flex-col gap-3">
          {links.map((link) => (
            <li key={link.project.id} className="rule-box flex flex-col gap-3 rounded-lg p-3">
              {name(link)}
              <div className="flex items-center justify-between gap-3 type-ui">
                <span>Ask each other</span>
                {asks(link)}
              </div>
              <div className="flex items-center justify-between gap-3 type-ui">
                <span className="min-w-0 truncate">{readsHere}</span>
                {reads(link)}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <Table label="Linked projects">
          <TableHeader>
            <TableRow>
              <TableHead>Project</TableHead>
              <TableHead>Ask each other</TableHead>
              <TableHead>{readsHere}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {links.map((link) => (
              <TableRow key={link.project.id}>
                <TableCell>{name(link)}</TableCell>
                <TableCell>{asks(link)}</TableCell>
                <TableCell>{reads(link)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
