import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { SIZES, type SizeName } from "../support/sizes";
import { scenes as chat } from "./scenes/chat";
import { scenes as docs } from "./scenes/docs";
import { scenes as projects } from "./scenes/projects";
import { scenes as search } from "./scenes/search";
import { scenes as settings } from "./scenes/settings";
import { scenes as shell } from "./scenes/shell";
import { scenes as spend } from "./scenes/spend";
import { scenes as tasks } from "./scenes/tasks";
import { fingerprint } from "./support/fingerprint";
import { structure } from "./support/structure";
import type { At, Scene } from "./support/scene";
import { NOW, standIn } from "./world";

/**
 * The runner for `pnpm shots` (scripts/shots.mjs): a picture of every scene in scenes/, at each of its sizes, in
 * both grounds. For a person to look at before and after a change to how the app looks; nothing is compared, and
 * `pnpm check` doesn't run it. The app is the built one, the API is the stand-in in world/, and the clock is fixed.
 *
 * The default run names a picture `<scene>-<size>-<light|dark>.png`. Keep a scene's name when its screen changes,
 * so the old picture and the new one pair up; add a scene for a new screen. `--sean` takes Sean's pictures instead,
 * at twice the pixel density: `<kind>/<area>--<screen>__<phone|desktop|short>__<graphite|stone>.png`.
 *
 * Two runs of one build still differ by a few dozen pixels a picture, where the browser smooths rounded corners
 * and focus rings (2026-11-13: at most 42, in 22 of 100 pictures). Anything that small is noise.
 */
const OUT = process.env.SHOTS_OUT ?? "test-results/screens";
const SEAN = process.env.SHOTS_SEAN === "1";
const AFTER_MERGE = process.env.SHOTS_AFTER_MERGE === "1";
/** `pnpm drift`: also write each screen's style fingerprint (support/fingerprint.ts) beside its picture. */
const FINGERPRINT = process.env.SHOTS_FINGERPRINT === "1";
/** `pnpm structure`: also write what each screen visibly groups (support/structure.ts), as `<picture>.structure.json`. */
const STRUCTURE = process.env.SHOTS_STRUCTURE === "1";
const ONLY = process.env.SHOTS_SIZES ? (process.env.SHOTS_SIZES.split(",") as SizeName[]) : null;

const SCENES: Scene[] = [...shell, ...chat, ...tasks, ...docs, ...search, ...spend, ...settings, ...projects];

for (const [label, keyOf] of [
  ["name", (scene: Scene) => scene.name],
  ["area and screen", (scene: Scene) => `${scene.area}--${scene.screen}`],
] as const) {
  const seen = new Set<string>();
  for (const scene of SCENES) {
    if (seen.has(keyOf(scene))) throw new Error(`Two scenes share the ${label} "${keyOf(scene)}". Each picture needs its own.`);
    seen.add(keyOf(scene));
  }
}

/** The app's stored theme choice (warpcore.theme), and the ground it draws. */
const GROUNDS = [
  { theme: "light", ground: "stone" },
  { theme: "dark", ground: "graphite" },
] as const;

/** Desktop first, as the default run always went. Medium is never one of Sean's. */
const ORDER: SizeName[] = SEAN ? ["desktop", "phone", "short"] : ["desktop", "phone", "medium", "short"];

/** What a scene started and the test stops once its picture is taken. */
const afterwards: (() => Promise<unknown>)[] = [];
test.afterEach(async () => {
  for (const stop of afterwards.splice(0)) await stop();
});

/**
 * The pointer out of the way, since a click leaves a hover behind it. Then fonts in, and the same picture twice
 * running, so nothing in it was still on its way somewhere.
 */
async function shoot(page: Page, file: string) {
  await page.mouse.move(0, 0);
  await page.evaluate(() => document.fonts.ready);
  let picture = await page.screenshot({ animations: "disabled" });
  for (let again = 0; again < 10; again++) {
    const next = await page.screenshot({ animations: "disabled" });
    if (next.equals(picture)) break;
    picture = next;
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, picture);
}

for (const sizeName of ORDER) {
  if (ONLY && !ONLY.includes(sizeName)) continue;
  const size = SIZES[sizeName];
  const taken = SCENES.filter((scene) => (scene.sizes ?? ["phone", "desktop"]).includes(sizeName) && (!SEAN || AFTER_MERGE || scene.sean !== "after-merge"));
  if (taken.length === 0) continue;

  for (const { theme, ground } of GROUNDS) {
    test.describe(`${size.name}-${SEAN ? ground : theme}`, () => {
      test.use({
        viewport: { width: size.width, height: size.height },
        deviceScaleFactor: SEAN ? 2 : 1,
        colorScheme: theme,
        timezoneId: "UTC",
        locale: "en-US",
      });

      for (const scene of taken) {
        const title = SEAN ? `${scene.area}--${scene.screen}` : scene.name;
        const file = SEAN ? `${OUT}/${scene.kind}/${scene.area}--${scene.screen}__${size.name}__${ground}.png` : `${OUT}/${scene.name}-${size.name}-${theme}.png`;
        test(title, async ({ page }) => {
          await page.clock.setFixedTime(NOW);
          await page.addInitScript((chosen) => localStorage.setItem("warpcore.theme", chosen), theme);
          const api = await standIn(page, scene.world);
          const at: At = { size, narrow: sizeName !== "desktop", after: (stop) => void afterwards.push(stop) };
          await scene.draw(page, at);
          await shoot(page, file);
          expect(api.unanswered, "the app asked the stand-in API for something it doesn't have").toEqual([]);
          // After the check, so a screen that drew an error state never gets a fingerprint to approve.
          if (FINGERPRINT) writeFileSync(file.replace(/\.png$/, ".json"), `${JSON.stringify(await fingerprint(page), null, 1)}\n`);
          if (STRUCTURE) writeFileSync(file.replace(/\.png$/, ".structure.json"), `${JSON.stringify(await structure(page), null, 1)}\n`);
        });
      }
    });
  }
}
