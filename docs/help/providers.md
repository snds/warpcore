# Model providers

Your desktop answers first and costs nothing. When it can't, a reply goes to a connected provider, then
to Claude. Nothing calls a provider until you connect it.

## Connect one

- **OpenRouter:** Settings → Model providers → **Sign in with OpenRouter**. You approve on OpenRouter's
  site and come straight back connected. No key to copy. You can paste a key instead.
- **Everything else:** **Connect**, paste the key from the provider's key page (linked under the
  box), and that's it. Cloudflare also needs your account ID, from the dashboard's sidebar.

Keys go to the gateway only. They're never shown again, logged, or stored on your device.

## The marks

| Mark | Meaning |
|---|---|
| Connected / Not connected | Whether it has a key. |
| Free / Paid | Which plan it runs on. Free stays under the provider's free limits and costs nothing. Paid counts towards your spend caps. Switch with the Free/Paid toggle where a provider has both. |
| Rate-limited | It refused a call for its limits in the last few minutes. Calls go to the next provider meanwhile. |
| May train | Its terms let it train on your prompts. Chat may use it. **Tasks never do**, since they carry your code. |

## Change, remove, restore

- **Edit** (pencil): rename it, or change which model it runs for each alias. Empty an alias to turn it
  off. Adding an alias back to a connected provider needs its key again.
- **Disconnect**: drops the key, keeps it listed.
- **Remove** (bin): takes it off the list too. **Add … back** or **Restore defaults** brings it back.
- **Endpoint**: any OpenAI-compatible server — a name, its base URL (ending in `/v1` usually), an
  optional key, and a model for each alias. Public `https` addresses only, unless you turn on **Allow
  local network** (for a server on your LAN or Tailscale). It's marked **May train** unless you turn that
  off, so tasks won't use it until you do.

Only owners (`WARPCORE_OWNERS`) can change providers. Everyone else sees them.

## How calls are routed

For `general` and `coding`: the local model, then providers that don't train (free plans first, then
paid), then ones that may train (chat only), then Claude. A provider that answers 429 is skipped for a
minute and the call moves on — no retry storm.

## The defaults, checked on 2026-11-09

Free limits are what Warpcore holds itself to. Groq and Gemini don't publish free-tier numbers outside
each account's console, so theirs are conservative guesses; check your console and edit if needed.

| Provider | Plan | Limits used | May train | Source |
|---|---|---|---|---|
| Groq | Free | 30 requests/min, 6,000 tokens/min (unverified) | No | console.groq.com/docs/your-data |
| Cloudflare Workers AI | Free | 10,000 Neurons/day (Cloudflare enforces); 60 requests/min | No | developers.cloudflare.com/workers-ai/platform/data-usage |
| OpenRouter | Free (`:free` models) | 20 requests/min; 50/day, or 1,000/day after $10 of credit | Yes (the providers behind free models may) | openrouter.ai/docs/api-reference/limits |
| OpenRouter | Paid | Spend caps | No, by OpenRouter; turn on its training opt-out to keep providers in line | openrouter.ai/privacy |
| Google AI Studio | Free | 10 requests/min, 250,000 tokens/min (unverified) | Yes, and people may read prompts | aistudio.google.com/docs/terms |
| DeepInfra | Paid | Spend caps | No | docs.deepinfra.com/account/data-privacy |

Gemini's free tier can't serve people in the EEA, Switzerland or the UK.

Not included: **Cerebras** (no free tier now: a 30-day trial that needs a card) and **Mistral** (its API
needs billing turned on). Resellers, shared-credit gateways, trial-only or non-commercial keys, and anything
needing Chinese real-name verification are left out on purpose, and keys are never pooled across accounts.

FreeLLMAPI (MIT) was a cross-check; see `NOTICE`.
