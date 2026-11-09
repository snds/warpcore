/** The artifact host's port when the app runs on loopback: `vite` and `vite preview`, and the browser tests. */
export const LOCAL_ARTIFACT_PORT = 5192;

/** What the server put in the page at start (deploy/nginx.conf); empty when it set none. */
export function servedArtifactOrigin(doc: Document = document): string | undefined {
  return doc.querySelector<HTMLMetaElement>('meta[name="warpcore-artifact-origin"]')?.content.trim() || undefined;
}

/**
 * Where artifacts run: the server's setting (`WARPCORE_ARTIFACT_ORIGIN`, from deploy/.env), else one
 * set at build time (`VITE_ARTIFACT_ORIGIN`); on loopback, the local host on its own port. Null when
 * there's none, or when it's the app's own origin, which would undo the isolation: then artifacts show
 * only as code.
 */
export function artifactOrigin(configured: string | undefined = servedArtifactOrigin() ?? import.meta.env.VITE_ARTIFACT_ORIGIN, here: Location = location): string | null {
  let origin: string | null = null;
  if (configured) {
    try {
      origin = new URL(configured).origin;
    } catch {
      return null;
    }
  } else if (here.hostname === "127.0.0.1" || here.hostname === "localhost") {
    origin = `${here.protocol}//${here.hostname}:${LOCAL_ARTIFACT_PORT}`;
  }
  if (!origin || origin === "null" || origin === here.origin) return null;
  return origin;
}
