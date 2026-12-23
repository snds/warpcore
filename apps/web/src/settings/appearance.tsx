import { FieldRow, FilterChip, FilterChipGroup, useAppFrame } from "@unicron/ui";
import type { Theme } from "../theme";

/**
 * The three choices, in the words people know (Sean, 2026-12-22; they were the grounds' names, Stone and
 * Graphite). The same words are stored in `warpcore.theme`.
 */
export const THEME_CHOICES: { value: Theme; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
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
        {THEME_CHOICES.map((choice) => (
          <FilterChip key={choice.value} value={choice.value}>
            {choice.label}
          </FilterChip>
        ))}
      </FilterChipGroup>
    </FieldRow>
  );
}
