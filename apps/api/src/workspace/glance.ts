import { Hono } from "hono";
import {
  WorkspaceGlance,
  type Identity,
  type WorkspaceGlanceResponse,
} from "@warpcore/contracts";
import type { AccessVariables } from "../access";
import { syCall } from "./sy-service";

/**
 * Synapse tray design G13 (D3): with both apps, Warpcore's phone app is the one phone app, and its Workspace section
 * shows Synapse's glance. Synapse's `glance` call (beside this server) or `POST /v1/glance` (on another computer)
 * answers the workspace's state in words and counts. Anything that goes wrong reads as no glance, and the section hides.
 */
export type GlancePort = () => Promise<unknown>;

/** A Synapse from before 2026-12-23 gives a computer that was never paired by its id. Nobody knows it by that. */
const named = (device: unknown): unknown => {
  const d = (device ?? {}) as Record<string, unknown>;
  if (typeof d.name !== "string" || !/^d-[0-9a-f]{16,}$/.test(d.name)) return device;
  return { ...d, name: d.this ? "Synapse's computer" : d.phone ? "Phone" : "Another computer" };
};

/** Synapse's answer, in the contract's shape; null when it isn't one. Synapse writes snake_case. */
export function readGlance(answer: unknown): WorkspaceGlance | null {
  if (!answer || typeof answer !== "object") return null;
  const a = answer as Record<string, unknown>;
  const rows = Array.isArray(a.for_you) ? a.for_you : [];
  const parsed = WorkspaceGlance.safeParse({
    app: a.app,
    workspace: a.workspace,
    locked: a.locked,
    state: a.state,
    forYou: rows.map((r) => {
      const row = (r ?? {}) as Record<string, unknown>;
      return {
        tone: row.tone,
        kind: row.kind,
        title: row.title,
        detail: row.detail,
        count: row.count ?? undefined,
        endsAt: row.ends_at ?? undefined,
        // Only Synapse's own links. Anything else is dropped, never the row.
        link: typeof row.link === "string" && row.link.startsWith("sy-app://") && row.link.length <= 500 ? row.link : undefined,
      };
    }),
    handled: a.handled,
    devices: Array.isArray(a.devices) ? a.devices.map(named) : a.devices,
  });
  return parsed.success ? parsed.data : null;
}

/** Synapse beside this server, over its socket. Locked comes back as an error: the glance says so. */
export function glanceLocal(socketPath: string): GlancePort {
  return () =>
    syCall(socketPath, "glance", {}).catch((error: unknown) => {
      if (error instanceof Error && error.name === "WorkspaceLocked")
        return {
          app: "Synapse",
          workspace: "",
          locked: true,
          state: { dot: null, words: "Locked" },
          for_you: [],
          handled: 0,
          devices: [],
        };
      throw error;
    });
}

/** Synapse on another computer, over its remote door. The token goes only to `url`. */
export function glanceRemote(options: {
  url: string;
  token: string;
  fetchFn?: typeof fetch;
}): GlancePort {
  const doFetch = options.fetchFn ?? fetch;
  const endpoint = `${options.url.replace(/\/+$/, "")}/v1/glance`;
  return async () => {
    const response = await doFetch(endpoint, {
      method: "POST",
      headers: {
        authorization: `Bearer ${options.token}`,
        "content-type": "application/json",
      },
      body: "{}",
      redirect: "error",
      signal: AbortSignal.timeout(4_000),
    });
    if (!response.ok) throw new Error(`Synapse answered ${response.status}`);
    return response.json();
  };
}

/** /api/workspace: the owner's Synapse is theirs alone, so anyone else is answered as if it weren't here. */
export function glanceRoutes(
  glance: GlancePort | null,
  isOwner: (identity: Identity) => boolean,
) {
  const app = new Hono<{ Variables: AccessVariables }>();
  app.get("/glance", async (c) => {
    if (!isOwner(c.get("identity")))
      return c.json(
        { error: { code: "not_found", message: "Not found." } },
        404,
      );
    const answer = glance ? await glance().catch(() => null) : null;
    return c.json<WorkspaceGlanceResponse>({ glance: readGlance(answer) });
  });
  return app;
}
