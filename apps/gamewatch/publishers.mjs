// Where the desktop's state goes, and where a manual switch comes from. A publisher has two methods:
//   publish(snapshot)  -> Promise<void>    the state, as detect.snapshot() makes it
//   readOverride()     -> Promise<"auto" | "gaming" | "normal" | null>   null when it can't tell
// Home Assistant is the real one. Tests use the memory publisher.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { OVERRIDES } from "./detect.mjs";

const ICONS = { gaming: "mdi:gamepad-variant", normal: "mdi:desktop-tower" };

/**
 * Home Assistant over its REST API. The token is read from the named environment variable on each call and is
 * never stored, logged or put in an error. With no token, it says so once and does nothing.
 *
 * It sets `sensor` (default sensor.warpcore_desktop) and reads the switch from `overrideEntity`, an input_select
 * with the options auto, gaming and normal (default input_select.warpcore_desktop_mode).
 */
export function homeAssistant({ url, tokenEnv = "HA_TOKEN", sensor = "sensor.warpcore_desktop", overrideEntity = "input_select.warpcore_desktop_mode", env = process.env, fetch: doFetch = fetch, log = console.log }) {
  const base = String(url ?? "").replace(/\/+$/, "");
  let warned = false;
  const token = () => {
    const value = env[tokenEnv];
    if (!value && !warned) {
      warned = true;
      log(JSON.stringify({ gamewatch: "home assistant off", why: `${tokenEnv} isn't set` }));
    }
    return value;
  };
  const call = async (path, init = {}) => {
    const secret = token();
    if (!base || !secret) return null;
    const response = await doFetch(`${base}${path}`, { ...init, headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" }, signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`Home Assistant answered ${response.status} for ${path}`);
    return response;
  };
  return {
    name: "home-assistant",
    async publish(state) {
      await call(`/api/states/${sensor}`, {
        method: "POST",
        body: JSON.stringify({
          state: state.mode,
          attributes: { friendly_name: "Desktop", icon: ICONS[state.mode], game: state.game, launcher: state.launcher, reason: state.reason, since: state.since, override: state.override },
        }),
      });
    },
    async readOverride() {
      const response = await call(`/api/states/${overrideEntity}`);
      if (!response) return null;
      const value = String((await response.json())?.state ?? "").toLowerCase();
      return OVERRIDES.includes(value) ? value : null;
    },
  };
}

/** A switch in a local file, for `gamewatch override gaming|normal|auto` and for machines without Home Assistant. */
export function overrideFile(path) {
  return {
    read() {
      if (!existsSync(path)) return null;
      const value = readFileSync(path, "utf8").trim().toLowerCase();
      return OVERRIDES.includes(value) ? value : null;
    },
    write(value) {
      if (!OVERRIDES.includes(value)) throw new Error(`An override is ${OVERRIDES.join(", ")}.`);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, `${value}\n`);
    },
  };
}

/** Logs each state as a JSON line. */
export function consolePublisher(log = console.log) {
  return {
    name: "console",
    async publish(state) {
      log(JSON.stringify({ gamewatch: "state", ...state }));
    },
    async readOverride() {
      return null;
    },
  };
}

/** For tests: remembers what it was sent, and returns whatever override it's given. */
export function memoryPublisher() {
  const published = [];
  let override = null;
  return {
    name: "memory",
    published,
    setOverride(value) {
      override = value;
    },
    async publish(state) {
      published.push(state);
    },
    async readOverride() {
      return override;
    },
  };
}

/** Sends to every publisher; one failing doesn't stop the others. The first override any of them has wins. */
export function fanOut(publishers, log = console.log) {
  return {
    name: publishers.map((publisher) => publisher.name).join("+"),
    async publish(state) {
      await Promise.all(
        publishers.map((publisher) =>
          publisher.publish(state).catch((error) => log(JSON.stringify({ gamewatch: "publish failed", to: publisher.name, why: error instanceof Error ? error.message : "unknown" }))),
        ),
      );
    },
    async readOverride() {
      for (const publisher of publishers) {
        const value = await publisher.readOverride().catch(() => null);
        if (value) return value;
      }
      return null;
    },
  };
}
