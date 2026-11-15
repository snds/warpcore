import { FieldRow, FilterChip, FilterChipGroup, Tooltip, TooltipContent, TooltipTrigger, useAppFrame } from "@unicron/ui";
import type { Theme } from "../theme";

/**
 * The three choices, named after the grounds (decisions §5, Warpcore U-24). The stored values stay
 * light, dark and system in `warpcore.theme`, so nothing already saved changes; light and dark show
 * only in the tooltips.
 */
export const THEME_CHOICES: { value: Theme; label: string; tip?: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Stone", tip: "Light" },
  { value: "dark", label: "Graphite", tip: "Dark" },
];

const isTheme = (value: string): value is Theme => value === "light" || value === "dark" || value === "system";

/**
 * Appearance (Warpcore U-24): one Field Row, Theme, whose value is a single-choice chip group. A pick
 * applies at once and silently (decisions §5: a saved setting says nothing), and is kept on this
 * device; the phone's status bar follows (theme.ts). The command menu's Theme group sets the same store.
 */
export function AppearanceSettings({ theme, onTheme }: { theme: Theme; onTheme: (theme: Theme) => void }) {
  const { phone } = useAppFrame();
  return (
    <FieldRow size={phone ? "stacked" : "default"} label="Theme">
      <FilterChipGroup type="single" label="Theme" value={theme} onValueChange={(next) => isTheme(next) && onTheme(next)}>
        {THEME_CHOICES.map((choice) =>
          choice.tip ? (
            <Tooltip key={choice.value}>
              <TooltipTrigger render={<FilterChip value={choice.value}>{choice.label}</FilterChip>} />
              <TooltipContent>{choice.tip}</TooltipContent>
            </Tooltip>
          ) : (
            <FilterChip key={choice.value} value={choice.value}>
              {choice.label}
            </FilterChip>
          ),
        )}
      </FilterChipGroup>
    </FieldRow>
  );
}
