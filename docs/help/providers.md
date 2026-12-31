# Providers

Your desktop answers first and costs nothing. When it can't, a reply goes to a connected provider, then
to Claude. Nothing calls a provider until you connect it.

## Where

Settings → **Models** (`/settings/models`). Each provider is a row: its name, its plan and the models it
runs for each alias, and **Connected** or **Not connected**. Open a row to connect it or change it; each
one has its own address, `/settings/models/<id>`. On a phone it opens as its own screen.

## Connect one

- **OpenRouter:** open it and press **Sign in with OpenRouter**. You approve on OpenRouter's site and
  come straight back to Models, connected. No key to copy. **Paste a key** shows a key box instead.
- **Claude:** open it, paste a key from console.anthropic.com › API keys and press **Connect**. Claude
  answers last for General and Coding (Haiku and Sonnet), and first for Strongest (Opus), on the paid
  plan, priced from the gateway's own price list. Disconnect it and nothing goes to Claude at all.
- **Everything else:** open it, paste the key from the provider's key page (**Get a key from …**, above
  the box) and press **Connect**. Cloudflare also needs your account ID (32 characters, from the
  dashboard's sidebar). If the provider refuses the key, it stays in the box with the reason, to fix.

Keys go to the gateway only. They're never shown again, logged, or stored on your device. Closing a form
with a key typed in asks **Discard changes?** first.

## What a row says

| On the row | Meaning |
|---|---|
| Connected / Not connected | Whether it has a key. |
| Free / Paid | Which plan it runs on. Free stays under the provider's free limits and costs nothing. Paid counts towards your spend caps. Where a provider has both, switch with the **Plan** chips in its detail; the change applies at once. |
| Rate-limited | It refused a call for its limits in the last few minutes. Calls go to the next provider meanwhile. |
| May learn from what you send. Never used for work in your repos. | Its terms let it train on your prompts. Chat may use it. **Work in your repos never does**, since it carries your code. |

## Order and limits

On one computer, Settings → **Providers** lists your agents in the order work uses them, for General,
Coding, and Strongest. Drag a row, or use **Move up** and **Move down** in its menu. When one stops, work
goes on with the next.

| On the row | Meaning |
|---|---|
| 61% left | What the plan says is left, wherever you used it. |
| About $3.80/$5 | What's left of a limit in dollars. **About**: worked out from public prices, not from a bill. |
| *Unavailable* | The agent doesn't share it. Open the row for a link to its own usage page. |

Open an agent to set where it stops: for everything, or with **Add a limit** for automations, helpers,
chats, or one project. The closest limit counts: a project's own, then one for a kind of work, then the
agent's. **Past the plan** is what you pay once a plan is used up. It has its own limit and its own row.
Work spends up to a paid limit without asking, unless you turn on **Ask before moving on to it**.

The chat box shows who answers and what they have left. Pick another there for that chat. When a limit
stops a chat, your message is kept, and a card offers the agents that can go on.

## Your server's agents

Signed in to your own Warpcore server (Settings → **Profile**)? Each provider connected there is in the list too, marked
**On your server**. It has its own place in the order and its own limits, and answers chats. The keys stay on the
server, and its daily cap shows as what's left on a paid provider. Work in your repos uses the agents on your computer.

- **A key of your own for the same provider:** connect it on your computer, and that one is used instead.
- **OpenRouter says Unavailable:** open it on your server's page and press **Sign in again** once.
- **Groq** says what's left after it answers a chat. **Google AI Studio** and **Cloudflare** never say.

## Change, remove, restore

In a connected provider's detail:

- **Disconnect** (beside Status): drops the key and keeps it listed. It asks first.
- **Replace key** (beside Key), or **Sign in again** for OpenRouter.
- **Name**, and one box per alias with the model it runs. Empty a box to turn that alias off. **Save**
  (with nothing changed it just closes). A provider that isn't connected yet has **Change name and
  models** for the same boxes. Adding an alias back to a connected provider needs its key again.
- **Remove** (at the bottom left): takes it off the list too. It asks first. It then shows under
  **Removed**, with **Add back**. **Restore defaults**, under the list, brings back every one.

**Look for computers**, in **Add provider**: the server looks on your home network for Ollama (port
11434) and LM Studio (port 1234) and lists what answered, with its models. Pick one, and the form below
opens with its name and address filled in and its models offered for each alias. It looks around the
desktop's address and the computers you added; `LAN_SCAN` in `deploy/gateway/.env` adds more networks
(comma-separated, an address or `a.b.c.0/24` each). Nothing found? The model server has to take
connections from the network, not only from its own computer.

**Add endpoint**, under the list: any OpenAI-compatible server — a name, its base URL (ending in `/v1`
usually), an optional key, and a model ID for each alias. Public `https` addresses only, unless you turn
on **Allow local network** (for a server on your LAN or Tailscale). **May learn from what you send** starts on, so
work in your repos won't use it until you turn it off.

Only owners (`WARPCORE_OWNERS`) can change providers. Everyone else can open each one to read it, and
Models says "Only owners can change providers."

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
| Claude | Paid | Spend caps | No (API data isn't used for training) | anthropic.com/legal/commercial-terms |

Gemini's free tier can't serve people in the EEA, Switzerland or the UK.

Not included: **Cerebras** (no free tier now: a 30-day trial that needs a card) and **Mistral** (its API
needs billing turned on). Resellers, shared-credit gateways, trial-only or non-commercial keys, and anything
needing Chinese real-name verification are left out on purpose, and keys are never pooled across accounts.

FreeLLMAPI (MIT) was a cross-check; see `NOTICE`.

## The helper

Warpcore's own small model. It names chats, sorts imports, and checks integrations, on your computer. Open **Helper
model** in Providers to turn it off, or to see what it learned.

It learns from what you correct:

- **Chat names.** Rename two chats the same way, such as leaving the project's name out or changing "variables" to
  "tokens", and new names follow. If you change one back, the lesson goes.
- **Integrations.** Add a part the helper pointed out, and it stops pointing out the same thing in tools like it. It
  never learns to accept a tool that takes your keys, looks for a wallet, or records what you type.

**Forget** removes a lesson. Lessons stay on the computer or server where you made the correction.
