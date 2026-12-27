/**
 * Every setting in `config.ts` that holds a secret (T0.7, threat TS8). They are read from the
 * server's `deploy/.env` only, by the API process, and must never reach logs, replies, the
 * database (except `SOURCES_KEY`-sealed source keys) or the browser bundle.
 *
 * `canary-secrets.test.ts` fails when `config.ts` gains a secret-shaped setting that isn't listed
 * here, and `scripts/canary-bundle.mjs` fails when a built bundle names one.
 */
export const SECRET_SETTINGS = [
  "DATABASE_URL", // carries the database password
  "WARPCORE_LOCAL_KEY", // made for one launch by the desktop app; never on a server
  "GATEWAY_KEYS",
  "PROVIDER_ADMIN_TOKEN",
  "SANDBOX_TOKEN",
  "GITHUB_TOKEN",
  "SY_REMOTE_TOKEN",
  "SOURCES_KEY",
  "MONITOR_HA_WEBHOOK_URL", // the webhook id is the secret
  "MONITOR_WORK_KEY",
  "GAMING_HA_TOKEN",
  "HOST_HELPER_KEY",
  "SERVICE_APP_TOKEN", // shared with warpcore-server; its internal calls check it
  "WARPCORE_OWN_BRAIN_TOKEN", // "your own" brain's token (T2.5)
] as const;

/** A setting name that looks like it holds a secret. */
export const SECRET_SHAPED = /(KEY|KEYS|TOKEN|SECRET|PASSWORD|WEBHOOK_URL)$|^DATABASE_URL$/;
