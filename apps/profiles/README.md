# warpcore-profile

One command switches Claude Code and Codex between two profiles:

| Profile | Where requests go | Billed |
|---|---|---|
| `gateway` | Warpcore's model gateway, so local models and the aliases work | per token, through the gateway's keys |
| `direct` | Anthropic and OpenAI, as before | your Claude and ChatGPT plans |

```sh
warpcore-profile gateway      # both tools through the gateway
warpcore-profile direct       # back to your own settings, exactly as they were
warpcore-profile status
```

Add `--dry-run` to see what would change, or `--only claude` / `--only codex` for one tool.

## Install (Mac, Windows or Linux)

Needs Node 22 and a checkout of this repo.

```sh
cd warpcore/apps/profiles
npm link                      # puts warpcore-profile on your PATH
```

Then, once, give it the gateway's address and where its key is:

```sh
warpcore-profile gateway --url https://<gateway address> --key env:WARPCORE_GATEWAY_KEY --dry-run
warpcore-profile gateway --url https://<gateway address> --key env:WARPCORE_GATEWAY_KEY
```

After that, `warpcore-profile gateway` remembers both.

## What you supply

- **The gateway's address.** It isn't published on the LAN or the internet today, so it needs a route from
  your machine first: a Tailscale address for the gateway, or a Cloudflare Access app for it. Until then,
  `gateway` has nowhere to point.
- **A gateway key.** Issue one in the gateway for this purpose, with its own spend cap, and put it in an
  environment variable (`WARPCORE_GATEWAY_KEY` in your shell profile) or a file only you can read
  (`--key file:~/.warpcore/gateway-key`, `chmod 600`). The command stores only the name, never the key.
  Codex reads keys only from environment variables, so with a key file, export it in your shell profile too.
- **Models**, optionally: `--model` (default `coding`), `--small-model` (`general`), `--strong-model`
  (`strongest`), named as the gateway's aliases.

## What it changes, and nothing else

- **Claude Code**, `~/.claude/settings.json` (or `$CLAUDE_CONFIG_DIR`): `apiKeyHelper`, and in `env`,
  `ANTHROPIC_BASE_URL`, `ANTHROPIC_MODEL` and `ANTHROPIC_DEFAULT_{OPUS,SONNET,HAIKU}_MODEL`. The key helper is
  this command, which reads the key from the source you named whenever Claude Code asks. It refuses to print
  to a terminal.
- **Codex**, `~/.codex/config.toml` (or `$CODEX_HOME`): a `profile = "warpcore-gateway"` line, and a marked
  block holding `[profiles.warpcore-gateway]` and `[model_providers.warpcore]`.

Before each change it copies the file beside itself (`*.warpcore-backup-<time>`, the newest five kept).
What the owned settings held before is in `~/.warpcore/profiles-state.json`, and `direct` puts it back.
Anything else you change meanwhile stays.

If `ANTHROPIC_API_KEY` or `ANTHROPIC_AUTH_TOKEN` is set, it wins over the key helper, and `gateway` warns you.
