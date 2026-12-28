import type { ProviderInfo } from "@warpcore/contracts";

/** Who hands the key out, where that isn't the name on the row. */
const FROM: Record<string, string> = { anthropic: "Anthropic" };

/**
 * The one line above a key field, with the way to get the key in it (Sean, 2026-12-27): a sentence and a link before the
 * field, never help text on it. `open` is for the setup window, whose pages open through the app.
 */
export function KeyLine({ provider, open }: { provider: Pick<ProviderInfo, "id" | "label" | "keysUrl" | "plan" | "needsAccountId">; open?: () => void }) {
  const from = FROM[provider.id] ?? provider.label;
  return (
    <p className="type-body text-text-secondary">
      <a
        className="underline"
        href={provider.keysUrl}
        target="_blank"
        rel="noreferrer noopener"
        onClick={
          open &&
          ((event) => {
            event.preventDefault();
            open();
          })
        }
      >
        {provider.plan === "free" ? "Get a free key" : "Get a key"} from {from}
      </a>
      {provider.needsAccountId ? ", then paste it here with your account ID." : ", then paste it here."}
      {provider.plan === "paid" && ` ${from} bills you for what you use.`}
    </p>
  );
}
