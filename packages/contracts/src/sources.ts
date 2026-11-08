import { z } from "zod";

/**
 * Where a task may download from, beyond the npm registry every task has. A user lists their own: any registry
 * or git host. Reads only, always. A key is held by the server, added outside the task's VM, and never shown again.
 */

/** This machine, link-local, and names with no dot, which on a server are its own services. */
export function isInternalHost(host: string): boolean {
  return !host.includes(".") || /^(127\.|0\.|169\.254\.|\[?::1\]?$|\[?fe80:)/i.test(host) || host === "0.0.0.0" || /(^|\.)localhost$/i.test(host);
}

/** Browsers and Node both have it. This package names no runtime's types, so only what's used here. */
declare const URL: new (input: string) => { protocol: string; username: string; password: string; search: string; hash: string; hostname: string; port: string; pathname: string };

export type SourceAddress = { scheme: "https" | "http"; host: string; port: number | null; pathPrefix: string };

/**
 * An address a user typed, as the gate will match it. The path always ends in `/`, so `/snds` can't also
 * let through `/snds-evil`. `null` for anything the gate couldn't match safely.
 */
export function parseSourceUrl(input: string): SourceAddress | null {
  // Before parsing, which would quietly resolve `/a/../b` to `/b`: what was typed has to be what's matched.
  if (/\.\.|%2e|%2f|%5c|\\/i.test(input)) return null;
  let url: InstanceType<typeof URL>;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password || url.search || url.hash) return null;
  const host = url.hostname.toLowerCase();
  if (!/^[a-z0-9.-]+$/.test(host) || isInternalHost(host)) return null;
  let path: string;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  if (/[%?#]/.test(path) || path.includes("..") || path.includes("//") || path.includes("\\") || /\s/.test(path)) return null;
  return { scheme: url.protocol === "https:" ? "https" : "http", host, port: url.port ? Number(url.port) : null, pathPrefix: path.endsWith("/") ? path : `${path}/` };
}

/** The address again, the way the app shows it. */
export function formatSourceUrl(address: SourceAddress): string {
  return `${address.scheme}://${address.host}${address.port ? `:${address.port}` : ""}${address.pathPrefix}`;
}

export const SourceKey = z
  .object({
    /** The header the key goes in: `Authorization` for most, `PRIVATE-TOKEN` for GitLab. */
    header: z.string().regex(/^[A-Za-z0-9-]{1,64}$/),
    value: z.string().min(1).max(8192),
  })
  .strict();
export type SourceKey = z.infer<typeof SourceKey>;

const Name = z.string().trim().min(1).max(80);
/** Project tags, as conversations carry them. None means every project. */
const Projects = z.array(z.string().trim().min(1).max(80)).max(50);
const Url = z.string().max(2048).refine((url) => parseSourceUrl(url) !== null, "must be an http or https address of a host outside this server, with no query or credentials");

export const DownloadSourceView = z.object({
  id: z.string().uuid(),
  name: z.string(),
  url: z.string(),
  projects: z.array(z.string()),
  /** The header a key goes in, when there's a key. The key itself never leaves the server. */
  keyHeader: z.string().nullable(),
  createdAt: z.string().datetime(),
});
export type DownloadSourceView = z.infer<typeof DownloadSourceView>;

export const SourcesResponse = z.object({
  sources: z.array(DownloadSourceView),
  /** False when the server has nowhere safe to keep keys. */
  keysAllowed: z.boolean(),
});
export type SourcesResponse = z.infer<typeof SourcesResponse>;

export const CreateSourceRequest = z
  .object({ name: Name, url: Url, projects: Projects.default([]), key: SourceKey.optional() })
  .strict()
  .refine((body) => !(body.key && parseSourceUrl(body.url)?.scheme === "http"), "a key is only sent over https");
export type CreateSourceRequest = z.input<typeof CreateSourceRequest>;

export const UpdateSourceRequest = z
  .object({ name: Name.optional(), url: Url.optional(), projects: Projects.optional(), key: SourceKey.nullable().optional() })
  .strict();
export type UpdateSourceRequest = z.input<typeof UpdateSourceRequest>;

/** 1 to 3, shown as bars: a key and a whole host each add one. Reads only, so a source never starts higher. */
export function sourceRisk(source: { url: string; keyHeader: string | null }): 1 | 2 | 3 {
  const wholeHost = parseSourceUrl(source.url)?.pathPrefix === "/";
  return (1 + (source.keyHeader ? 1 : 0) + (wholeHost ? 1 : 0)) as 1 | 2 | 3;
}
