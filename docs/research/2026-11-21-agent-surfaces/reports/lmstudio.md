# LM Studio inventory for Warpcore

**Version inspected:** LM Studio 0.4.28+2, macOS Apple Silicon (`ai.elementlabs.lmstudio`, Electron 38.6.0, minimum macOS 12 in Info.plist; docs say macOS 14+). Inspected on 2026-11-21.

**Download:** `LM-Studio-0.4.28-2-arm64.dmg` (572,548,100 bytes). Source: `https://lmstudio.ai/download/latest/darwin/arm64`, which redirects to `https://installers.lmstudio.ai/darwin/arm64/0.4.28-2/`. The download page publishes no checksum. The CDN does serve a `.sha512` file next to the dmg. The local SHA-512 matches it exactly (`6591ce7a…81582bce`). SHA-256 is `f8be634f…cf884775`. Signed with Team ID `D65G88RHWN`, hardened runtime. The app was unpacked with `7zz` and never installed or run.

**Method:** static inspection of the unpacked bundle (`Contents/Resources/app/.webpack`, no asar), plus REA, plus public docs.
- The main bundle (`main/index.js`, 34 MB) is obfuscated with a string table, so code flow is hard to read. String literals are still good evidence.
- The renderer (`renderer/main_window.js`, 37 MB) embeds the **complete docs site** for this exact version: 181 pages. They were pulled into `scratchpad/rea/lmstudio/docs/`. Rows cite them as `embedded-docs:<route>`.
- REA `inspect-electron-fuses` worked. `analyze-javascript-application` failed on the preloads with `cleanup_incomplete`. On the 34 MB main bundle it finished: a 542k-token semantic graph, saved capped at 20k tokens to `rea/lmstudio/analyze-main.md`. Because of the obfuscation that graph added nothing beyond the strings, so findings come from string evidence.

**Bundle contents:**
- Engines: `llama.cpp` 2.67.0 (Metal) and `mlx-llm` 1.13.1.
- Frameworks: `lmlink-connector` 0.1.3 and `harmony` 0.3.5 (gpt-oss).
- Bundled tools: `deno`, `node` and `esbuild` binaries, plus `libsqlite-vector`.
- Bundled plugins: `rag-v1` and `js-code-sandbox`.
- Bundled model: `nomic-embed-text-v1.5` (embeddings).
- Separate workers for MCP bridging (`lib/mcpbridgeworker.js`) and MCP sign-in (`lib/mcpoauthworker.js`).
- Bionic UI assets and code, for living alongside the separate Bionic app.

Confidence: **High** = seen in the binary or the embedded docs. **Med** = public docs or secondary sources, or a string seen without its behaviour. **Low** = inferred.

---

## 1. Conversations

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Chat threads + folders | Many chats, nested folders, drag and drop, duplicate (copies files too) | embedded-docs:app/basics/chat | High |
| Split view | Two chats side by side, which also sends parallel requests | embedded-docs:app/basics/chat, app/advanced/parallel-requests | High |
| Storage format | Each chat is a JSON file in `~/.lmstudio/conversations/` (Windows: `%USERPROFILE%\.lmstudio\conversations`). Docs say not to rely on the structure | embedded-docs:app/basics/chat | High |
| Export | Export a chat to PDF, Markdown or text | lmstudio.ai/blog/0.4.0 | Med |
| Context overflow policy | When context fills: stop, rolling window, or drop the middle ("Removes messages from the middle…") | config key `llm.prediction.contextOverflowPolicy`; renderer string | High |
| Server-side stateful chats | `/api/v1/chat` stores the thread and returns `response_id`. `previous_response_id` continues or branches. `store:false` turns storage off | embedded-docs:developer/rest/stateful-chats | High |
| Terminal chat | `lms chat` gives an interactive chat in the terminal | embedded-docs:cli/local-models/chat | High |

## 2. Projects / workspaces / folders

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Chat folders only (LM Studio) | LM Studio itself has folders, not projects with a working directory | embedded-docs:app/basics/chat | High |
| Projects + sessions (Bionic) | Bionic, a separate LM Studio app, has projects that hold files or a code folder. Sessions are tasks inside a project, run in the background, can be forked, and open in tabs | embedded-docs:bionic/projects-and-sessions | High |
| Coexistence | LM Studio 0.4.28 ships Bionic tray icons and code, and a `startup_conflict.js` renderer. The Bionic changelog says it works alongside LM Studio 0.4.26+ | bundle files; lmstudio.ai/changelog (Bionic 1.1.8) | High |

## 3. Memory

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| No long-term memory | Docs: "The model doesn't 'learn' from chats". Only the system prompt and chat content apply | embedded-docs:app/basics/chat | High |
| Presets as standing instructions | Save system prompt and parameters, reuse across chats, push and pull through the Hub | embedded-docs:app/presets/* | High |
| Per-model defaults | Default load settings for each model (GPU offload, context) | embedded-docs:app/advanced/per-model | High |
| Bionic skills (memory-like) | SKILL.md (Agent Skills format). It can reuse Claude Code / Codex skills and create skills from a finished task | embedded-docs:bionic/agent/skills | High |

## 4. Models

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Discovery and download | Search Hugging Face in the app, or use `lms get`. REST `/api/v1/models/download` and `/download/status` | embedded-docs:app/basics/download-model, cli/local-models/get; endpoint strings | High |
| Import outside files | `lms import` adds GGUF files you already have | embedded-docs:cli/local-models/import | High |
| Formats / quantization | GGUF (llama.cpp) and MLX safetensors. KV-cache quantization (`kCacheQuantizationType`, `vCacheQuantizationType`, `mlx.kvCacheQuantization`) | config keys | High |
| Engines ("runtimes") | Swappable, versioned engine packs managed with `lms runtime`. The Mac bundle has llama.cpp 2.67.0 and MLX 1.13.1. Engine manifests name CUDA, Vulkan and ROCm (strings: cuda 109, vulkan 62, rocm 21) | `bin/extensions/backends/*/backend-manifest.json`; embedded-docs:cli/runtime/runtime | High (Mac) / Med (others) |
| vLLM engine | Config schema for a vLLM engine: `llm.load.vllm.toolCallParser`, `reasoningParser`, `gpuMemoryUtilization`, `--enable-auto-tool-choice`. UI text: "vLLM Torch SafeTensors load paths" and "load or configure vLLM models over LM Link". Probably Linux/NVIDIA only | main/renderer strings | Med |
| oMLX / Splash engines | Newer Apple Silicon engines, announced on the Bionic changelog | lmstudio.ai/changelog | Med |
| Load parameters | Context length, GPU offload ratio, flash attention, mmap, keep-in-memory, CPU threads, batch sizes, RoPE, seed, MoE expert offload (`numCpuExpertLayersRatio`, `moeCacheMiB`), `maxMemoryBytes`, and `autoFit` (fit to free memory automatically) | 80 `llm.load.*` and `llm.prediction.*` keys in `rea/lmstudio/config-keys.txt` | High |
| Raw llama.cpp args | `llm.load.llama.argumentsOverride` and `engineConfigFileContents` pass raw engine settings | config keys | Med |
| GPU offload CLI | `lms load <key> --gpu 0.5 / max / off`, `--context-length`, `--ttl`, `--identifier`, `--estimate-only` (memory forecast), `--host` (remote instance) | embedded-docs:cli/local-models/load | High |
| Speculative decoding | Draft model, plus MTP / DFlash / DSpark draft variants | config keys `llm.load.speculativeDecoding.*`; embedded-docs:app/advanced/speculative-decoding | High |
| Reasoning controls | Thinking on/off, a thinking budget in tokens, separate `reasoning_content` field | config keys; embedded-docs:developer/api-changelog (0.3.9, 0.3.23) | High |
| Structured output | JSON-schema-enforced replies (OpenAI `response_format`; SDK zod / pydantic) | embedded-docs:developer/openai-compat/structured-output | High |
| Multi-GPU | Split and main-GPU settings exist in code (`tensorSplit/splitStrategy/gpuSplit` 68+151 hits, `mainGpu`). `lms runtime survey` lists GPUs. Docs give no multi-GPU how-to | strings; blog 0.4.0 | Med |
| Model publishing | `model.yaml` spec. `lms push`, `lms clone` and `lms login` for the Hub | embedded-docs:app/modelyaml, cli/develop-and-publish/* | High |

## 5. Tools / MCP / plugins

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| MCP host (app) | Local and remote MCP servers set in `mcp.json` (Cursor format) or added with a deeplink button. Since 0.3.17 | embedded-docs:app/mcp, app/mcp/deeplink | High |
| MCP OAuth | Sign in to remote MCPs through the browser. A dedicated `mcpoauthworker.js` handles it | renderer string "LM Studio now supports MCP with OAuth"; `lib/mcpoauthworker.js` | High |
| Tool-call confirmation | The user approves each tool call, with an "Always allow" option | renderer strings "Tool Call Confirmation", "Always allow" | High |
| MCP via API | `/api/v1/chat` takes `integrations` (mcp.json plugins or ephemeral remote MCPs with custom headers). Both are gated by server switches | embedded-docs:developer/core/mcp, developer/core/server/settings | High |
| Plugins (TypeScript) | Tools providers, prompt preprocessors and generators (custom model back-ends), with custom config. `lms dev` runs them; deno and node are bundled | embedded-docs:typescript/plugins/*; `bin/deno`, `bin/node` | High |
| Bundled plugins | `rag-v1` (document retrieval) and `js-code-sandbox` (runs JS in deno) | `bundled-plugins/bundled-plugins.json` | High |
| OpenAI tool calling | `tools` and `tool_choice`. Tool-call arguments stream as they are generated. Tool names are made snake_case | embedded-docs:developer/openai-compat/tools; api-changelog 0.3.17, 0.3.23 | High |
| Native vs default tool format | Models whose template LM Studio understands get "native" parsing (hammer badge). Other models get a generic system-prompt format. Calls that fail to parse fall back to plain `content` | embedded-docs:developer/openai-compat/tools | High |
| Qwen3-Coder parser | The llama.cpp engine has `common_chat_params_init_qwen3_coder` with a PEG grammar parser for `<tool_call><function=…><parameter=…>`. The JS side also lists `qwen3_coder`/`qwen3coder` | `strings` on `libllm_engine.dylib`, `libllama-common*.dylib`; main string table | High |

## 6. Agent sessions

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| SDK `.act()` | Python and JS SDKs run multi-round tool-use agent loops against local models | embedded-docs:python/agent/act, typescript/agent/act | High |
| External agent harnesses | Official guides for Claude Code (Anthropic endpoint), Codex (`codex --oss`), Hermes Agent and OpenClaw. Advises more than ~25k context | embedded-docs:integrations/* | High |
| Bionic agent | Separate app: coding (search, edit, shell, sub-sessions in parallel), documents, web search, voice input. Uses local, LM Link or "Secure Cloud" models (paid credits, zero data retention) | embedded-docs:bionic/*; lmstudio.ai/changelog | High |
| Headless agent API (beta) | Bionic 1.2.1: an "opt-in beta API for launching assistants headlessly" | lmstudio.ai/changelog | Med |

## 7. Artifacts

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| No chat artifacts in LM Studio | No canvas or artifact panel in LM Studio chat. "Artifact" in LM Studio means a Hub package (preset, plugin, model.yaml) | embedded-docs:cli/develop-and-publish/clone ("Artifact identifier in the form owner/name") | High |
| Bionic Canvas | A board you and the agent both edit. Exports PNG, SVG or Excalidraw. Markdown and source files are editable | lmstudio.ai/changelog (1.1.6–1.1.7) | Med |
| Code editor | Monaco ships in the renderer (used for `mcp.json` and plugin editing) | `renderer/monaco-editor/` | High |

## 8. Input (images / docs, RAG)

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Document attach | .docx, .pdf and .txt. A short file goes in whole; a long one goes through RAG retrieval | embedded-docs:app/basics/rag | High |
| RAG stack | `rag-v1` plugin, bundled nomic-embed-text-v1.5, `libsqlite-vector` | bundle files | High |
| Image input | Vision models through the API and SDK (`libmtmd` multimodal in llama.cpp) | embedded-docs:typescript/llm-prediction/image-input; `libmtmd.dylib` | High |
| Embeddings / rerank / "decisions" | `/v1/embeddings`. Reranker model strings. `/v1/decisions` and Jev `/v1/systemone` for typed-answer "decision models" | endpoint strings; embedded-docs:developer/openai-compat/decisions | High |

## 9. Permissions / security

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Default bind | `127.0.0.1:1234`. "Serve on Local Network" or `lms server start --bind 0.0.0.0` exposes it | embedded-docs:developer/core/server/serve-on-network | High |
| Auth off by default | "By default, LM Studio does not require authentication". A switch enables it (0.4.0+) | embedded-docs:developer/core/authentication | High |
| API tokens with permissions | Named tokens with fine-grained permissions, shown once. Sent as `Authorization: Bearer` or `x-api-key` | embedded-docs:developer/core/authentication, anthropic-compat/messages | High |
| MCP exposure gates | "Allow per-request MCPs" (remote only). "Allow calling servers from mcp.json" requires auth to be on | embedded-docs:developer/core/server/settings | High |
| CORS | Off by default (`--cors`). Docs warn it is a risk | embedded-docs:developer/core/server/settings | High |
| No TLS | No HTTPS option in the server docs. Use a reverse proxy or LM Link | absence in embedded docs | Med |
| Electron fuses | RunAsNode **on**, Node inspect args **honored**, asar integrity **not enforced**, not restricted to asar. These are Electron defaults: a local attacker could run code as the signed app | REA `inspect-electron-fuses` (`rea/lmstudio/fuses.md`) | High |
| Outbound hosts | huggingface.co, lmstudio.ai / updates, an R2 update bucket. Bionic connectors include googleapis (Gmail, Drive), graph.microsoft.com and baseten.co (likely the cloud inference back end) | URL strings in main; `app-update.yml` | Med |

## 10. Git

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| None in LM Studio | No git features in LM Studio chat | absence in docs | Med |
| Bionic shows repo and branch | The Files panel shows the repo and current branch. Inline diffs. Docs say to review your Git diff yourself | embedded-docs:bionic/agent/code-project; renderer `gitBranch` (96) | High |

## 11. Project management

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| None | No tasks, issues or boards. Bionic sessions with background status are the nearest thing | embedded-docs:bionic/projects-and-sessions | Med |

## 12. Multi-device / remote serving

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| llmster (headless daemon) | The LM Studio core without the GUI, for Linux servers, GPU rigs, CI or a boot service. Install with `install.sh` (Mac/Linux) or `install.ps1` (Windows). `lms daemon up/down/status/update` | embedded-docs:app/basics/lmstudio-vs-llmster-vs-lms, cli/daemon/*; lmstudio.ai/download | High |
| systemd service | Official guide for running llmster as a systemctl startup task on Linux | embedded-docs:developer/core/headless_llmster | High |
| Desktop as service | "Run the LLM server on login". Closing the app leaves it in the tray, and server state is restored | embedded-docs:developer/core/headless | High |
| LM Link | Tailscale-based end-to-end encrypted mesh between your devices. Remote models look local at `localhost:1234`. Preferred-device routing. `lms link enable/status/set-preferred-device`. The Hub is used only for discovery | embedded-docs:lmlink, lmlink/basics/faq, developer/core/lmlink | High |
| iPhone | The "Locally" app connects to LM Link | embedded-docs:lmlink/lmlink-in-locally | High |
| Remote CLI | `lms load/unload --host <host>` | embedded-docs:cli/local-models/load | High |
| Parallel requests | Continuous batching, 4 slots by default, Unified KV cache, `numParallelSessions`. llama.cpp only, "MLX coming soon" | embedded-docs:app/advanced/parallel-requests; blog 0.4.0 | High |
| CPU-only | `--gpu off`. x64 needs AVX2. Linux ships as an AppImage (Ubuntu 20.04+); the Linux GUI is a weak point ("newer than 22 not well tested") | embedded-docs:app/system-requirements | High |
| Docker | No official container image in the embedded docs | absence | Low |

## 13. Settings

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| User vs Developer mode | Hides or shows advanced settings | embedded-docs:app/user-interface/modes | High |
| Themes, languages | Colour themes and many UI languages | embedded-docs:app/user-interface/* | High |
| Server settings | Port, auth, LAN, per-request MCP, mcp.json MCP, CORS, JIT loading, auto-unload JIT, keep only the last JIT model | embedded-docs:developer/core/server/settings | High |
| Idle TTL / auto-evict | JIT models unload after 60 min idle by default. `ttl` can be set per request or per load. Auto-evict swaps models | embedded-docs:developer/core/ttl-and-auto-evict | High |
| Offline mode | Fully offline once models are downloaded | embedded-docs:app/offline | High |
| Logs | `lms log stream` shows the raw prompts and replies, including the tool format | embedded-docs:cli/serve/log-stream | High |

## API surface (port 1234)

| Family | Paths | Evidence | Confidence |
|---|---|---|---|
| OpenAI-compatible | `/v1/models`, `/v1/chat/completions`, `/v1/completions`, `/v1/embeddings`, `/v1/responses` (streaming, reasoning, remote MCP) | main strings; embedded-docs:developer/openai-compat/* | High |
| Anthropic-compatible | `POST /v1/messages`: streaming SSE events, `tools` with `input_schema`, `tool_choice`, `x-api-key`. Added in 0.4.1. No `count_tokens` string found | main strings; embedded-docs:developer/anthropic-compat/messages, api-changelog | High |
| Native REST v1 | `/api/v1/chat`, `/api/v1/models`, `/models/load`, `/models/download`, `/download/status`, unload. Older `/api/v0` has tokens/s and TTFT (time to first token) stats | main strings; embedded-docs:developer/rest/* | High |
| Other | `/v1/decisions`, `/v1/systemone` (Jev), `/v1/models/status` | main strings | High |

---

## LM Studio vs Ollama for Warpcore

| Question | LM Studio (0.4.28) | Ollama | Evidence | Confidence |
|---|---|---|---|---|
| Qwen3-Coder tool calls (#16686) | Different code path. LM Studio's llama.cpp engine uses llama.cpp's own `qwen3_coder` PEG grammar parser. Ollama uses its Go `qwen3coder` parser, which drops calls when the model leaves out the opening `<tool_call>` (fix PR #16693 still open). Whether llama.cpp's grammar accepts a bare `<function=…>` was **not confirmed**. LM Studio has fixed Qwen3-Coder tool bugs before (0.3.20, 0.3.21, 0.3.30), and calls that fail to parse still fall back to `content`. **Needs an A/B test with the #16686 repro prompt (the 4 KB-file case)** | engine dylib strings; github.com/ollama/ollama/issues/16686; LM Studio changelogs 0.3.20/0.3.21/0.3.30 | Med |
| LiteLLM | Works as OpenAI-compatible, and LiteLLM has an `lm_studio/` provider. Bearer token if auth is on | embedded docs; LiteLLM provider list | High / Med |
| Claude Code | Native Anthropic `/v1/messages` with tools and streaming, plus an official Claude Code guide. Claude Code could reach the 5090 directly, without LiteLLM translating | embedded-docs:integrations/claude-code | High |
| Headless Linux | llmster plus a systemd guide. `lms` CLI only. Closed source | embedded docs | High |
| Headless Windows | llmster through `install.ps1`, or the desktop app with "run server on login". No Windows service guide found | lmstudio.ai/download; embedded-docs:developer/core/headless | Med |
| GPU (RTX 5090) | CUDA runtime packs, with CUDA 12.8 Blackwell support since 0.3.15. Offload ratio, flash attention, KV quantization, MoE CPU-offload controls, memory forecasting with `--estimate-only` | NVIDIA blog (0.3.15); config keys | Med |
| CPU-only | Supported (`--gpu off`, AVX2). No special CPU path beyond llama.cpp | embedded-docs:app/system-requirements | High |
| Concurrency | Continuous batching, 4 slots by default, many models loaded at once. JIT model swap with auto-evict or "only keep last" | embedded docs | High |
| Idle unload | 60 min idle TTL by default for JIT models. Per-request `ttl`. `lms load --ttl` | embedded-docs:developer/core/ttl-and-auto-evict | High |
| Auth / exposure | Built-in tokens with permissions. LAN switch. LM Link (Tailscale) for remote use with no open port | embedded docs | High |
| Licence | Proprietary. Allowed: "personal and / or internal business purposes". **Not allowed:** "service bureau… application service provider, or software-as-a-service" use, redistribution, or reverse engineering beyond what law permits. Fine for Sean's own agents; not for serving third parties as a product | lmstudio.ai/terms | High |
| Ollama contrast | MIT licence. Official Docker images. No built-in auth. 5 min `keep_alive` by default. `OLLAMA_NUM_PARALLEL` / `MAX_LOADED_MODELS`. Has its own Anthropic-compatible endpoint in recent versions (not re-verified here) | general knowledge, not verified in this pass | Low–Med |

### Recommendation: add alongside, don't replace yet

1. On the 5090 desktop, install **llmster** (not the GUI) and add it to LiteLLM as a second local back end (`lm_studio/qwen3-coder-30b`, context 65,536, auth on, bound to localhost or LM Link).
2. Run the #16686 repro (a real 4 KB file prompt, 10 runs) against both back ends. If LM Studio returns structured `tool_calls` 10/10 times, you can retire the repair proxy for that route.
3. Try Claude Code straight against `/v1/messages`. This tests whether LiteLLM's Anthropic-to-OpenAI translation is needed for local models at all.
4. Keep Ollama for the optional self-hosted Linux and CPU-only servers. Its MIT licence and Docker images are simpler there, and LM Studio's terms forbid running it as a service for other people. Consider LM Link as the remote path for Sean's own devices instead of exposing ports.

Risks:
- LM Studio is closed source, so fixes depend on its release cadence.
- Electron fuses are left at defaults.
- The LM Studio and Bionic product lines are moving fast, with Bionic pushing cloud credits.
- Reliable Qwen3-Coder tool calls are still unproven until the A/B test runs.
