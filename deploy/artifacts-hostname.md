# Artifacts hostname — prepared, not applied

Artifacts run on their own hostname, so nothing an agent makes can read the app's cookies or
storage, or call `/api`. Nothing below has been done at Cloudflare. It's Sean's step.

| | Value |
|---|---|
| Hostname | `warpcore-artifacts.snds-server.com` |
| Service | `http://172.17.0.1:8091` (the `artifacts` container, on Docker's bridge gateway, like `web`) |
| Access | **None.** It stays outside Cloudflare Access |
| DNS | `CNAME warpcore-artifacts` → `<tunnel-id>.cfargotunnel.com`, proxied |

One level under `snds-server.com`, so the free Universal SSL certificate covers it. A deeper name,
such as `artifacts.warpcore.snds-server.com`, would need Advanced Certificate Manager.

## Why outside Access

The host serves one fixed page and nothing else: no artifacts are stored there, it sets no cookies
and it has no route to the API. The app posts each artifact into that page. An Access sign-in would
add a cookie to the host and break the frame: Access's login page refuses to be framed, and Safari
blocks the third-party cookie it would need. So there's nothing behind it to protect, and protecting
it would stop it working.

Anyone can open the page, and they'd get an empty, sandboxed page that only accepts messages from the
app's origin and can only be framed by it (`frame-ancestors`).

## Steps

1. **Check for a wildcard Access app.** Zero Trust → Access → Applications. If any application covers
   `*.snds-server.com` (or `warpcore-artifacts.snds-server.com`), add a self-hosted application for
   `warpcore-artifacts.snds-server.com` with a single **Bypass** policy (Include: Everyone), or
   artifacts won't load. If none does, add nothing.
2. **Tunnel route.** Zero Trust → Networks → Tunnels → the Unraid tunnel → Public Hostname → Add:
   - Subdomain `warpcore-artifacts`, domain `snds-server.com`, path empty
   - Type `HTTP`, URL `172.17.0.1:8091`

   Saving creates the DNS record above. Leave the other routes as they are.

   If the tunnel is ever moved to a local `config.yml`, the same route is this ingress entry, placed
   before the final `http_status:404` catch-all:

   ```yaml
   - hostname: warpcore-artifacts.snds-server.com
     service: http://172.17.0.1:8091
   ```
3. **Turn the container on.** Add to `deploy/.env` on the server:

   ```sh
   WARPCORE_APP_ORIGIN=https://warpcore.snds-server.com
   WARPCORE_ARTIFACT_ORIGIN=https://warpcore-artifacts.snds-server.com
   WARPCORE_ARTIFACTS_PORT=8091
   COMPOSE_PROFILES=artifacts
   ```

   Check 8091 is free first (`ss -ltn | grep 8091`), or pick another port and use it in step 2 too.
   Then `docker compose -f deploy/warpcore.yaml up -d --build web artifacts`. `web` is rebuilt
   because the artifact origin is baked into its bundle; until then, replies show HTML as code only.
4. **Check it.**

   ```sh
   curl -sI https://warpcore-artifacts.snds-server.com/frame | grep -iE 'content-security-policy|set-cookie'
   ```

   It shows the policy, ending `frame-ancestors https://warpcore.snds-server.com; sandbox allow-scripts`,
   and no `set-cookie`. Then, in the app, a reply with an ```` ```html ```` block has a Preview
   button that shows the page.

## Zone settings that would get in the way

None are needed. If Bot Fight Mode is ever turned on, Cloudflare adds a `__cf_bm` cookie at its
edge. The page still can't read it, as its origin is opaque, but turn it off for this hostname to
keep the host cookie-free. Rocket Loader and email obfuscation inject scripts, which the page's CSP
blocks, so they'd only add console noise.

## Stronger, later

The app and the host share `snds-server.com`, so they're the same *site*, though different origins.
The sandbox and CSP make that moot today. For a commercial build, a separate registrable domain for
artifacts (as `usercontent` domains do elsewhere) removes even that.
