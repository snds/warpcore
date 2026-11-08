# Workspace context on a server

Tasks carry the skills and files their request needs, picked by Synapse. When Warpcore runs on the same machine as Synapse, `SY_SERVICE_SOCKET` reaches it directly. Anywhere else (Unraid, Docker, another server), the API asks Synapse's **remote context** over Tailscale.

```mermaid
flowchart LR
  api[Warpcore API<br/>holds the token] -- "POST /v1/context<br/>Tailscale only" --> sy[Synapse on the PC<br/>read only]
  sy -- "files that may leave" --> api
  api -- "scrubbed, quoted" --> vm[Task VM<br/>no token]
```

- **Off by default.** Without `SY_REMOTE_URL` and `SY_REMOTE_TOKEN`, there's no context and no chip.
- **PC off, locked, or unreachable:** the task runs without context. A locked or unreachable reply hides the chip, as before.
- **What can leave** is Synapse's call. Work files, files marked `remote: false`, and excluded folders stay on the PC. Whatever arrives also goes through the customer scrubber before it's stored.
- **The token** stays in the API container. It never reaches a task VM or the browser.

## Turn it on

1. On the PC, set up Synapse's remote context: the token file, three settings, and the Tailscale ACL line. See `docs/remote-context.md` in the Synapse repo.
2. In `deploy/.env` on the server:

   ```bash
   SY_REMOTE_URL=http://<PC's Tailscale IP>:7414
   SY_REMOTE_TOKEN=<the same token as Synapse's remote-context.token>
   ```

3. Restart the API: `docker compose up -d api`.

On the PC, allow the Unraid host's Tailscale IP. Containers usually reach Tailscale through the host, so that's the address Synapse sees. If tasks still show no context, Synapse's log names any peer it dropped.
