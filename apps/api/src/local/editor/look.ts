import { cp, readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";

/** Where the door hands out Unicron's files, beside VS Code's own. */
const OURS = "/_warpcore/";
/** The app's own typefaces, by the start of their built names (apps/web/editor/look.ts names them this way). */
const FONTS: Record<string, string> = { "geist-latin.woff2": "geist-latin-wght-normal-", "geist-mono-latin.woff2": "geist-mono-latin-wght-normal-" };

const SETTINGS = /(<meta id="vscode-workbench-web-configuration" data-settings=")([^"]*)(">)/;
const read = (text: string) => text.replaceAll("&quot;", '"').replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");
const write = (text: string) => text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/** What makes VS Code look like the rest of Warpcore. `web` is the app's built files, which hold it (apps/web/editor/). */
export function createLook(web: string) {
  const ours = join(web, "editor");
  return {
    /** Puts the themes in this copy of VS Code, as one of the extensions it comes with. */
    async addTo(program: string): Promise<void> {
      const at = join(program, "lib", "vscode", "extensions", "warpcore");
      await rm(at, { recursive: true, force: true });
      await cp(join(ours, "extension"), at, { recursive: true });
    },
    /** One of our own files, or null when the address is VS Code's. */
    async file(path: string): Promise<{ type: string; body: Buffer } | null> {
      if (!path.startsWith(OURS)) return null;
      const name = path.slice(OURS.length);
      if (name === "workbench.css" || name === "code.js") return { type: `text/${name.endsWith("css") ? "css" : "javascript"}; charset=utf-8`, body: await readFile(join(ours, name)) };
      const font = FONTS[name];
      const built = font && (await readdir(join(web, "assets"))).find((it) => it.startsWith(font) && it.endsWith(".woff2"));
      return built ? { type: "font/woff2", body: await readFile(join(web, "assets", built)) } : null;
    },
    /** VS Code's page with our stylesheet after its own, a script that tells the app when it shows, and our settings as what it starts with. */
    async page(html: string, { dark, app, copy }: { dark: boolean; app: string; copy: boolean }): Promise<string> {
      const defaults = JSON.parse(await readFile(join(ours, "defaults.json"), "utf8")) as Record<string, unknown>;
      const theme = { "workbench.colorTheme": dark ? "Unicron Dark" : "Unicron Light" };
      // An agent wrote what's in its copy, so nothing there runs until the person trusts it: no git, tasks, or settings of its own.
      const trust = { "security.workspace.trust.enabled": copy, "security.workspace.trust.startupPrompt": "never", "security.workspace.trust.banner": "never" };
      return html
        .replace(SETTINGS, (_all, before: string, settings: string, after: string) => {
          const given = JSON.parse(read(settings)) as { configurationDefaults?: object };
          return before + write(JSON.stringify({ ...given, configurationDefaults: { ...given.configurationDefaults, ...defaults, ...trust, ...theme } })) + after;
        })
        .replace("</head>", `<link rel="stylesheet" href="${OURS}workbench.css"><script src="${OURS}code.js" data-app="${app}"></script></head>`);
    },
  };
}
export type Look = ReturnType<typeof createLook>;
