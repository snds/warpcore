import { SPEND_PATH, settingsPath } from "../chat/route";
import { navigate, signInOutcome } from "../shell/navigation";

/**
 * From when Settings was a sheet, opened by an event. Settings is a page now and Spend is its own,
 * so this only turns the old names into their addresses. New code calls `navigate` with the address.
 */
export type SettingsPlace = "spend" | "providers";

/** Goes to what used to be a place in the Settings sheet: Spend, or the model providers. */
export function openSettings(place: SettingsPlace) {
  navigate(place === "spend" ? SPEND_PATH : settingsPath("models"));
}

/**
 * Coming back from a provider's sign-in page: `/settings/models?signin=connected|failed` (the old
 * `?settings=providers&signin=…` is sent there first). The shell takes the answer out of the address
 * when the app starts; this is where the providers section reads it.
 */
export const takeSignInOutcome = signInOutcome;
