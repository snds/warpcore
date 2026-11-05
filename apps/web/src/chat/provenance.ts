/** "ollama_chat/qwen3-coder:30b" and "anthropic/claude-sonnet-5-5", without the gateway's provider prefix. */
export const modelName = (model: string) => model.slice(model.indexOf("/") + 1);

/** Enough digits for a fraction of a cent to show as something other than nothing. */
export function usd(amount: number) {
  if (amount === 0) return "$0";
  return amount < 0.01 ? `$${amount.toFixed(4)}` : `$${amount.toFixed(2)}`;
}
