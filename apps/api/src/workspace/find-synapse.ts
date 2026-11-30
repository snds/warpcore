import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, win32 } from "node:path";
import { blake3 } from "@noble/hashes/blake3";
import { bytesToHex } from "@noble/hashes/utils";

/**
 * G4 (Synapse tray design, approved 2026-11-28): Warpcore finds Synapse on the same computer with no config.
 * Synapse's service listens where its data folder says (crates/sy-service/src/server.rs, `socket_path`): the
 * `directories` crate's local data folder for design.snds.sy, then `run/service.sock`. On Windows the pipe's
 * name comes from that path's BLAKE3 hash, as the service makes it. Found only when it's there, so Docker and
 * other machines go on to the remote setting. `SY_SERVICE_SOCKET` still wins, and `off` turns finding off.
 */
export function synapseDataDir(platform: NodeJS.Platform = process.platform, env: Record<string, string | undefined> = process.env, home = homedir()): string | null {
  if (platform === "darwin") return join(home, "Library", "Application Support", "design.snds.sy");
  if (platform === "win32") return env.LOCALAPPDATA ? win32.join(env.LOCALAPPDATA, "snds", "sy", "data") : null;
  return join(env.XDG_DATA_HOME || join(home, ".local", "share"), "sy");
}

/** Where the service answers: a socket path, or a pipe name on Windows. */
export function synapseEndpoint(platform: NodeJS.Platform = process.platform, env: Record<string, string | undefined> = process.env, home = homedir()): string | null {
  const data = synapseDataDir(platform, env, home);
  if (!data) return null;
  if (platform === "win32") {
    const path = win32.join(data, "run", "service.sock");
    return `\\\\.\\pipe\\design.snds.sy-${bytesToHex(blake3(new TextEncoder().encode(path))).slice(0, 16)}`;
  }
  return join(data, "run", "service.sock");
}

/** The socket to use: the setting, or the one found beside this server, or none. */
export function findSynapse(setting: string | undefined, exists: (path: string) => boolean = existsSync, endpoint = synapseEndpoint()): string | null {
  if (setting === "off") return null;
  if (setting) return setting;
  return endpoint && exists(endpoint) ? endpoint : null;
}
