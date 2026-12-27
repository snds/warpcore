import { access } from "node:fs/promises";
import { join } from "node:path";
import { type Getting, getPublished } from "./npm-program";

/**
 * GitHub's Copilot CLI, as GitHub publishes it on npm. Its license lets an app run unmodified copies, kept with the
 * license itself. Always Warpcore's own copy: what it's asked changes between versions, and `copilot` is also the name
 * of another company's program. New hashes: `npm view @github/copilot-<platform>@<version> dist.integrity`.
 */
const VERSION = "1.0.129";
const BUILDS: Record<string, string> = {
  "darwin-arm64": "fH9f3y6NFDHJboy/Gy0BmlrV19vC2Aq83HwHBmDhbHUDKgZURWu2NBu4t7SXpJgYyX/TJK/2swJOo3MdmN8SSg==",
  "darwin-x64": "ieynTbG/QJMnXveWCVRpsRS92NY9sJVqZrju4wZnMQUEzPF9wO0wtC3KoGJeACkpwVeYBpH+NCGLCOsgWJ4ecQ==",
  "win32-x64": "j+84j4psMS030DJeciojt59YB3XfERP17F9yfBHocqYgEZoamKf8acMeLFVUe3+G3Dzixd+YJ7iFpS+LzcL96w==",
  "win32-arm64": "WbrTj0/RDx7Ii7RXS/qMQI50Huqg0sYGAtaCsAUnMks3sF5EByHcfoE66nUHnCaTGWRmIXov5vb6ubI804aLcQ==",
  "linux-x64": "1LcDFLzfkcIRhGK4nyaPLaASjb28THwld+Q1ZLLihVL1ok1AjRk0y7BRzvVvaefQnd1nDTAybAuq/6/XGqw8Rw==",
  "linux-arm64": "5kkwnnEWwznzaC6Bc/75+a9K6KQXs2bPmi30ga4cdiyp9AAinluh3ewnQLq7Qs65U1MC8Ro8HQE56+LwDMvmZA==",
};
const name = process.platform === "win32" ? "copilot.exe" : "copilot";

/** Warpcore's own copy, if it has one. */
export async function ownCopilot(folder: string): Promise<string | null> {
  const file = join(folder, VERSION, name);
  return access(file).then(
    () => file,
    () => null,
  );
}

/** Gets it, and gives back the file. */
export async function downloadCopilot(folder: string, getting: Getting): Promise<string> {
  const id = `${process.platform}-${process.arch}`;
  const sha512 = BUILDS[id];
  if (!sha512) throw new Error("no Copilot for this computer");
  const url = `https://registry.npmjs.org/@github/copilot-${id}/-/copilot-${id}-${VERSION}.tgz`;
  return join(await getPublished(folder, { name: "Copilot", version: VERSION, url, sha512, dir: "package", files: [name, "LICENSE.md"] }, getting), name);
}
