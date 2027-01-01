import { Chip, Icon } from "@unicron/ui";
import { skillTitle } from "@warpcore/contracts";
import { TOOL_ICONS } from "./tool-kinds";

/** The skills a request is about, by name (combining canvas, 2026-12-31). */
export const SkillChips = ({ skills }: { skills: readonly string[] }) => (
  <span role="group" aria-label="Skills" className="flex min-w-0 flex-wrap items-center gap-2">
    {skills.map((name) => (
      <Chip key={name} variant="secondary" data-skill-chip="">
        <Icon name={TOOL_ICONS.skill} size="sm" />
        {skillTitle(name)}
      </Chip>
    ))}
  </span>
);
