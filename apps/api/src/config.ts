import { existsSync, readFileSync } from "node:fs";
import { AliasInfo } from "@warpcore/contracts";
import { z } from "zod";
import { LOCAL_IDENTITY } from "./local/door";
import { findSySources } from "./skill-sources/engine";
import { findSynapse } from "./workspace/find-synapse";

/**
 * Settings come from the environment only. A missing Access setting is a startup error,
 * not a silent "auth off": the API refuses to run without the check unless local dev
 * mode is asked for explicitly AND it is bound to localhost.
 */
const Env = z
  .object({
    PORT: z.coerce.number().int().positive().default(8787),
    HOST: z.string().default("127.0.0.1"),
    /** e.g. "snds" for snds.cloudflareaccess.com */
    CF_ACCESS_TEAM: z.string().min(1).optional(),
    /** The Access application's audience (AUD) tag. */
    CF_ACCESS_AUD: z.string().min(1).optional(),
    /** "1" skips the Access check. Only honoured when HOST is a loopback address. */
    WARPCORE_DEV_NO_AUTH: z.enum(["0", "1"]).default("0"),
    /**
     * The desktop app's own server: the key it made for this launch, 32+ characters. In place of the Access check, and
     * only on 127.0.0.1 (local/door.ts). It also serves the web app, and stops when the app does.
     */
    WARPCORE_LOCAL_KEY: z.preprocess((v) => (v === "" ? undefined : v), z.string().regex(/^[A-Za-z0-9_-]{32,}$/).optional()),
    DATABASE_URL: z.string().min(1),
    GATEWAY_URL: z.string().url().optional(),
    /** JSON, alias to key. Written to deploy/.env by deploy/gateway/issue-keys.sh. */
    GATEWAY_KEYS: z.preprocess((v) => (v === "" ? undefined : v), z.string().optional()),
    /** deploy/gateway/aliases.json, generated from the workspace registry. */
    GATEWAY_ALIASES_FILE: z.string().min(1).optional(),
    /** apps/provider-admin. The model providers setting is off without both. */
    PROVIDER_ADMIN_URL: z.string().url().optional(),
    PROVIDER_ADMIN_TOKEN: z.preprocess((v) => (v === "" ? undefined : v), z.string().optional()),
    /** apps/sandbox. Tasks are off without both. */
    SANDBOX_URL: z.string().url().optional(),
    SANDBOX_TOKEN: z.preprocess((v) => (v === "" ? undefined : v), z.string().optional()),
    /** A GitHub token that can write to task repos (contents and pull requests). Accept stays off without it. */
    GITHUB_TOKEN: z.preprocess((v) => (v === "" ? undefined : v), z.string().optional()),
    /** GitHub owners whose repos are personal-solo: Accept may push to the base branch. Everyone else gets a pull request. */
    TASK_PERSONAL_OWNERS: z.string().default(""),
    /** 32 bytes, base64: seals the keys users give their download sources. Without it, sources work but take no keys. */
    /**
     * w6-01: Synapse's service, for each task's workspace context: its Unix socket path, or a Windows pipe name
     * (`\\.\pipe\…`). Reachable only as the user who runs it, on the same machine. Unset: found on its own when Synapse runs
     * on this computer as this user (G4); `off` keeps it unused.
     */
    SY_SERVICE_SOCKET: z.preprocess((v) => (v === "" ? undefined : v), z.string().optional()),
    /**
     * Skill sources without Synapse: the standalone `sy-sources` program, which works on Warpcore's own workspace
     * (WARPCORE_BRAIN_DIR's `workspace/`). Unset: the first `sy-sources` on the PATH; `off` keeps it unused. With
     * Synapse's service beside this server, that is used instead.
     */
    SY_SOURCES_BIN: z.preprocess((v) => (v === "" ? undefined : v), z.string().optional()),
    /**
     * w6-01 remote: Synapse's remote context on another machine, such as `http://100.101.102.103:7414` over
     * Tailscale, and the token it shares with it (32+ characters, a secret). Used when there's no socket.
     * Without both, tasks carry no context.
     */
    SY_REMOTE_URL: z.preprocess((v) => (v === "" ? undefined : v), z.string().url().optional()),
    SY_REMOTE_TOKEN: z.preprocess((v) => (v === "" ? undefined : v), z.string().optional()),
    SOURCES_KEY: z.preprocess((v) => (v === "" ? undefined : v), z.string().optional()),
    /** The session monitor builds each day's digest at this UTC hour. 15 is 7 am in California. */
    MONITOR_DIGEST_HOUR_UTC: z.coerce.number().int().min(0).max(23).default(15),
    /** "0" stops the monitor pausing tasks. It still reads, files and notifies. */
    MONITOR_PAUSE: z.enum(["0", "1"]).default("1"),
    /** Home Assistant's webhook for the monitor's phone notices. A secret. Without it, there are no pushes. */
    MONITOR_HA_WEBHOOK_URL: z.preprocess((v) => (v === "" ? undefined : v), z.string().url().optional()),
    /** Where the app is, for links in notices and triage prompts. */
    MONITOR_APP_URL: z.string().url().optional(),
    /**
     * M4: seals the monitor's work store, 32 bytes base64. A secret. Without it there is no work store,
     * and work sessions aren't collected at all. Changing it loses what the store held.
     */
    MONITOR_WORK_KEY: z.preprocess((v) => (v === "" ? undefined : v), z.string().optional()),
    /** M4: customer and critical names to scrub from work text, comma-separated. Customer data itself, so a secret. */
    MONITOR_CUSTOMER_TERMS: z.string().default(""),
    /** inf-10: Home Assistant, where gamewatch says when the desktop games. Without both, games pause nothing. */
    GAMING_HA_URL: z.preprocess((v) => (v === "" ? undefined : v), z.string().url().optional()),
    /** A long-lived Home Assistant token. A secret. */
    GAMING_HA_TOKEN: z.preprocess((v) => (v === "" ? undefined : v), z.string().optional()),
    GAMING_SENSOR: z.string().default("sensor.warpcore_desktop"),
    /**
     * Gateway aliases a task may move to for a game, comma-separated, such as `coding-fallback`. Each must be in
     * the gateway team's models, or its task key is refused. Empty: `migrate` holds instead.
     */
    TASK_MIGRATE_ALIASES: z.string().default(""),
    /**
     * T3: whose tasks Linear follows, as access subjects, comma-separated, or `*` for everyone's. Empty: no mirror. It reaches Linear only
     * through Synapse's Linear route (SY_SERVICE_SOCKET or SY_REMOTE_URL), so no Linear token is ever set here (TX16).
     */
    LINEAR_MIRROR_OWNERS: z.string().default(""),
    /** An OAuth app at Linear that sends people back to this server. The desktop app has Warpcore's own. */
    LINEAR_CLIENT_ID: z.preprocess((v) => (v === "" ? undefined : v), z.string().trim().max(200).optional()),
    /** D12: this build's version (deploy/version.sh), baked into the image. Empty: Settings can't compare. */
    WARPCORE_VERSION: z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.string().trim().optional()),
    /** D12: the sign-ins (emails, comma-separated) that see Settings → Updates. Empty: nobody does. */
    WARPCORE_OWNERS: z.string().default(""),
    /** D12: the server's checkout, for the update command Settings shows. */
    WARPCORE_SRC_DIR: z.string().min(1).default("/mnt/user/appdata/warpcore/src"),
    /** The folder shared with the updater on the server (deploy/host/update.sh). Used only once that's set up. */
    WARPCORE_UPDATER_DIR: z.string().default(""),
    /** D12 step 4: the backups folder, read-only, to name the one taken before each update. */
    WARPCORE_BACKUPS_DIR: z.string().min(1).default("/backups"),
    /**
     * D12 step 4: snds/app-updates' restart helper, for one-click Update and Reload. Its address, this stack's
     * name in its allow-list, and the stack's key (64 hex, a secret, written into deploy/.env by its keygen).
     * Without all three, Settings shows the command instead.
     */
    /** T2.3 (D19): the server's copy of each person's notes, one folder each. Unset: the notes routes are off. */
    /** The ask form (docs/a2ui-catalog.md), while it's tried. */
    WARPCORE_ASK_FORMS: z.enum(["0", "1"]).default("0"),
    WARPCORE_BRAIN_DIR: z.preprocess((v) => (v === "" ? undefined : v), z.string().min(1).optional()),
    /** Import canvas, decision 4: the server's own copy of the person's Synapse workspace, for workspace context folders. Unset: none. */
    WARPCORE_WORKSPACE_DIR: z.preprocess((v) => (v === "" ? undefined : v), z.string().min(1).optional()),
    /** Import canvas, decision 3: words that mark work (an employer's name, its email domain), comma-separated. Empty: none. */
    WARPCORE_WORK_MARKERS: z.string().default(""),
    /** T2.5 (D20): "your own" brain, a web service answering the brain calls (docs/brain/your-own.md). Both or neither. */
    WARPCORE_OWN_BRAIN_URL: z.preprocess((v) => (v === "" ? undefined : v), z.string().url().optional()),
    WARPCORE_OWN_BRAIN_TOKEN: z.preprocess((v) => (v === "" ? undefined : v), z.string().min(32).optional()),
    HOST_HELPER_URL: z.preprocess((v) => (v === "" ? undefined : v), z.string().url().optional()),
    HOST_HELPER_STACK: z.preprocess((v) => (v === "" ? undefined : v), z.string().regex(/^[a-z0-9][a-z0-9._-]{0,62}$/).optional()),
    HOST_HELPER_KEY: z.preprocess((v) => (v === "" ? undefined : v), z.string().optional()),
    /**
     * Warpcore's service app (warpcore-server): its address on the private network, and the token it and
     * this API share (32 characters or more, a secret). With both, Settings → Updates goes through it, and
     * it calls back on INTERNAL_PORT, which nginx never forwards.
     */
    SERVICE_APP_URL: z.preprocess((v) => (v === "" ? undefined : v), z.string().url().optional()),
    SERVICE_APP_TOKEN: z.preprocess((v) => (v === "" ? undefined : v), z.string().min(32).optional()),
    INTERNAL_PORT: z.coerce.number().int().min(1).max(65535).default(8788),
  })
  .superRefine((env, ctx) => {
    const loopback = env.HOST === "127.0.0.1" || env.HOST === "localhost" || env.HOST === "::1";
    if (env.WARPCORE_DEV_NO_AUTH === "1" && !loopback) {
      ctx.addIssue({ code: "custom", message: "WARPCORE_DEV_NO_AUTH=1 is only allowed when HOST is a loopback address" });
    }
    if (env.WARPCORE_LOCAL_KEY && (env.HOST !== "127.0.0.1" || env.WARPCORE_DEV_NO_AUTH === "1" || env.CF_ACCESS_TEAM || env.CF_ACCESS_AUD)) {
      ctx.addIssue({ code: "custom", message: "WARPCORE_LOCAL_KEY is only allowed on 127.0.0.1, and with no other sign-in" });
    }
    if (env.WARPCORE_DEV_NO_AUTH !== "1" && !env.WARPCORE_LOCAL_KEY && (!env.CF_ACCESS_TEAM || !env.CF_ACCESS_AUD)) {
      ctx.addIssue({ code: "custom", message: "CF_ACCESS_TEAM and CF_ACCESS_AUD are required unless WARPCORE_DEV_NO_AUTH=1 or WARPCORE_LOCAL_KEY is set" });
    }
  });

export type Config = {
  port: number;
  host: string;
  access: { team: string; aud: string } | { devNoAuth: true } | { localKey: string };
  databaseUrl: string;
  /** Null until a gateway is connected: everything but replies still works. */
  gateway: { url: string; keys: Record<string, string>; aliases: AliasInfo[] } | null;
  providerAdmin: { url: string; token: string } | null;
  sandbox: { url: string; token: string } | null;
  sourcesKey: string | null;
  /** Null without Synapse: tasks carry no workspace context. */
  syServiceSocket: string | null;
  /** The standalone sources engine, when it's on this server. */
  sySources: string | null;
  syRemote: { url: string; token: string } | null;
  linearMirrorOwners: string[];
  /** Null: Linear is connected with an app's id and secret, typed in. */
  linearClientId: string | null;
  /** Null without a token: Accept is off, and says so. */
  github: { token: string; personalOwners: string[] } | null;
  monitor: { digestHourUtc: number; pause: boolean; haWebhookUrl: string | null; appUrl: string; workKey: string | null; customerTerms: string[] };
  /** inf-10. Null without Home Assistant: tasks carry on through games. */
  gaming: { haUrl: string; haToken: string; sensor: string; migrateAliases: string[] } | null;
  /** D12. Owners empty: nobody sees Settings → Updates (in development, the local viewer does). */
  updates: {
    version: string | null;
    owners: string[];
    srcDir: string;
    backupsDir: string;
    updaterDir: string | null;
    helper: { url: string; stack: string; key: string } | null;
    serviceApp: { url: string; token: string; internalPort: number } | null;
  };
  /** T2.3. Null: no notes on this server. */
  brainDir: string | null;
  /** The server's copy of the Synapse workspace, or null. */
  workspaceDir: string | null;
  /** Words that mark a project as work, for the import's work check. */
  workMarkers: string[];
  /** Chat may send an ask form (docs/a2ui-catalog.md). Off until it has been tried. */
  askForms: boolean;
  /** T2.5. Set: everyone's brain is this service instead of the lite one. */
  ownBrain: { url: string; token: string } | null;
};

/**
 * Warpcore's public app at Linear, for the desktop app. Not a secret: a sign-in needs the person's own yes on Linear's
 * page and comes back only to the addresses the app lists there (127.0.0.1, ports 47310 and 47311).
 */
const WARPCORE_AT_LINEAR = "ad63f81ae9da2f616ca0f0245e896abb";
const GatewayKeys = z.record(z.string().min(1), z.string().min(1));
const AliasFile = z.record(z.string().min(1), AliasInfo.omit({ alias: true }));

/** Only the aliases there's a key for: anything else couldn't answer. */
function readAliases(path: string, keys: Record<string, string>, read: (path: string) => string): AliasInfo[] {
  return Object.entries(AliasFile.parse(JSON.parse(read(path))))
    .filter(([alias]) => alias in keys)
    .map(([alias, info]) => ({ alias, ...info }));
}

/** Never quotes the value in its error, because the value is keys. */
function parseGatewayKeys(raw: string): Record<string, string> {
  try {
    return GatewayKeys.parse(JSON.parse(raw));
  } catch {
    throw new Error("GATEWAY_KEYS must be a JSON object of alias to key");
  }
}

export function loadConfig(
  source: Record<string, string | undefined> = process.env,
  read: (path: string) => string = (path) => readFileSync(path, "utf8"),
  exists: (path: string) => boolean = existsSync,
): Config {
  const env = Env.parse(source);
  const keys = env.GATEWAY_KEYS ? parseGatewayKeys(env.GATEWAY_KEYS) : null;
  return {
    port: env.PORT,
    host: env.HOST,
    databaseUrl: env.DATABASE_URL,
    gateway:
      env.GATEWAY_URL && keys && env.GATEWAY_ALIASES_FILE
        ? { url: env.GATEWAY_URL, keys, aliases: readAliases(env.GATEWAY_ALIASES_FILE, keys, read) }
        : null,
    providerAdmin: env.PROVIDER_ADMIN_URL && env.PROVIDER_ADMIN_TOKEN ? { url: env.PROVIDER_ADMIN_URL, token: env.PROVIDER_ADMIN_TOKEN } : null,
    sandbox: env.SANDBOX_URL && env.SANDBOX_TOKEN ? { url: env.SANDBOX_URL, token: env.SANDBOX_TOKEN } : null,
    sourcesKey: env.SOURCES_KEY ?? null,
    // G4: found beside this server when unset; `off` turns that off.
    syServiceSocket: findSynapse(env.SY_SERVICE_SOCKET, exists),
    sySources: findSySources(env.SY_SOURCES_BIN, source, exists),
    linearMirrorOwners: env.LINEAR_MIRROR_OWNERS.split(",").map((o) => o.trim()).filter(Boolean),
    linearClientId: env.LINEAR_CLIENT_ID ?? (env.WARPCORE_LOCAL_KEY ? WARPCORE_AT_LINEAR : null),
    syRemote: env.SY_REMOTE_URL && env.SY_REMOTE_TOKEN && env.SY_REMOTE_TOKEN.trim().length >= 32 ? { url: env.SY_REMOTE_URL, token: env.SY_REMOTE_TOKEN.trim() } : null,
    github: env.GITHUB_TOKEN
      ? {
          token: env.GITHUB_TOKEN,
          personalOwners: env.TASK_PERSONAL_OWNERS.split(",")
            .map((owner) => owner.trim())
            .filter(Boolean),
        }
      : null,
    monitor: { digestHourUtc: env.MONITOR_DIGEST_HOUR_UTC, pause: env.MONITOR_PAUSE === "1", haWebhookUrl: env.MONITOR_HA_WEBHOOK_URL ?? null,
      appUrl: env.MONITOR_APP_URL ?? (env.WARPCORE_LOCAL_KEY ? `http://127.0.0.1:${env.PORT}` : "https://warpcore.snds-server.com"),
      workKey: env.MONITOR_WORK_KEY ?? null,
      customerTerms: env.MONITOR_CUSTOMER_TERMS.split(",").map((t) => t.trim()).filter(Boolean),
    },
    gaming:
      env.GAMING_HA_URL && env.GAMING_HA_TOKEN
        ? { haUrl: env.GAMING_HA_URL, haToken: env.GAMING_HA_TOKEN, sensor: env.GAMING_SENSOR, migrateAliases: env.TASK_MIGRATE_ALIASES.split(",").map((a) => a.trim()).filter(Boolean) }
        : null,
    updates: {
      version: env.WARPCORE_VERSION ?? null,
      owners: [...env.WARPCORE_OWNERS.split(","), ...(env.WARPCORE_DEV_NO_AUTH === "1" ? ["dev@localhost.test"] : []), ...(env.WARPCORE_LOCAL_KEY ? [LOCAL_IDENTITY.email] : [])].map((e) => e.trim()).filter(Boolean),
      srcDir: env.WARPCORE_SRC_DIR,
      backupsDir: env.WARPCORE_BACKUPS_DIR,
      updaterDir: env.WARPCORE_UPDATER_DIR || null,
      helper:
        env.HOST_HELPER_URL && env.HOST_HELPER_STACK && env.HOST_HELPER_KEY && /^[0-9a-fA-F]{64}$/.test(env.HOST_HELPER_KEY.trim())
          ? { url: env.HOST_HELPER_URL, stack: env.HOST_HELPER_STACK, key: env.HOST_HELPER_KEY.trim() }
          : null,
      serviceApp: env.SERVICE_APP_URL && env.SERVICE_APP_TOKEN ? { url: env.SERVICE_APP_URL, token: env.SERVICE_APP_TOKEN, internalPort: env.INTERNAL_PORT } : null,
    },
    brainDir: env.WARPCORE_BRAIN_DIR ?? null,
    workspaceDir: env.WARPCORE_WORKSPACE_DIR ?? null,
    workMarkers: env.WARPCORE_WORK_MARKERS.split(",").map((w) => w.trim()).filter(Boolean),
    askForms: env.WARPCORE_ASK_FORMS === "1",
    ownBrain: env.WARPCORE_OWN_BRAIN_URL && env.WARPCORE_OWN_BRAIN_TOKEN ? { url: env.WARPCORE_OWN_BRAIN_URL, token: env.WARPCORE_OWN_BRAIN_TOKEN } : null,
    access:
      env.WARPCORE_DEV_NO_AUTH === "1"
        ? { devNoAuth: true }
        : env.WARPCORE_LOCAL_KEY
        ? { localKey: env.WARPCORE_LOCAL_KEY }
        : { team: env.CF_ACCESS_TEAM as string, aud: env.CF_ACCESS_AUD as string },
  };
}
