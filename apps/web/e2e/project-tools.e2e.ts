import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations as clean } from "./support/axe";

/** Add-by-hand canvas, "In a project", against a fake API. Client site and its things are made up. */
const SITE = "44444444-4444-4444-8444-444444444444";
const NOTION = "https://mcp.notion.com/mcp";
const LINEAR = "https://mcp.linear.app/mcp";
const NOW = "2026-12-23T10:00:00.000Z";
const account = (n: number, name: string, url: string) => ({ id: `55555555-5555-4555-8555-55555555555${n}`, name, url, account: "ana@example.com", usedBy: "agents", kind: null, onlyProject: null, listed: true, enabled: true, state: "connected", rules: { read: "always", change: "ask", delete: "never" }, abilities: [], addedAt: NOW, changedAt: NOW });
type Choice = { app: string; place: { in: string; id?: string }; account?: string | null };

async function open(page: Page) {
  const world = {
    project: { id: SITE, name: "Client site", folder: "site", partition: "personal", archived: false, unsorted: false, createdAt: NOW, updatedAt: NOW, skills: ["site-copy"] },
    choices: [{ app: NOTION, place: { in: "project", id: SITE }, account: null }] as Choice[],
    sent: [] as unknown[],
  };
  await page.route("**/api/**", (r) => {
    const path = new URL(r.request().url()).pathname.replace("/api", "");
    const method = r.request().method();
    const body = r.request().postDataJSON() as Record<string, never> | null;
    const json = (it: unknown, code = 200) => r.fulfill({ status: code, json: it });
    if (method !== "GET" && !path.startsWith("/sync")) world.sent.push(body);
    if (path === "/me") return json({ identity: { email: "you@this-computer.local", sub: "u1" } });
    if (path === "/aliases") return json({ aliases: [] });
    if (path === "/sessions") return json({ sessions: [] });
    if (path === "/skills") return json({ skills: ["design-review", "site-copy"].map((name) => ({ name, about: "" })) });
    if (path === "/projects") return json({ projects: [world.project] });
    if (path === `/projects/${SITE}` && method === "PATCH") return json({ project: Object.assign(world.project, body) });
    if (path === "/connectors/apps/choices") {
      const next = body as Choice | null;
      if (method === "PUT") world.choices = [...world.choices.filter((it) => it.app !== next!.app), ...(next!.account === undefined ? [] : [next!])];
      return json({ choices: world.choices });
    }
    if (path === "/connectors/apps") return json({ available: true, apps: [account(1, "Linear", LINEAR), account(2, "Notion", NOTION)] });
    return json({ error: { code: "not_found", message: "No such route." } }, 404);
  });
  await page.goto(`/projects/${SITE}?view=context`);
  return world;
}

for (const [name, viewport, scheme] of [["desktop", { width: 1280, height: 800 }, "light"], ["phone", { width: 390, height: 844 }, "light"], ["dark", { width: 1280, height: 800 }, "dark"]] as const)
  test.describe(name, () => {
    test.use({ viewport, colorScheme: scheme });

    test("a project's tools and skills are one list: add an app and a skill, take one out, undo", async ({ page }) => {
      const world = await open(page);
      const its = page.getByRole("region", { name: "Tools and skills" });
      const lines = its.getByRole("listitem");
      const shot = async (step: string) => void (process.env.SHOTS && (await page.waitForTimeout(400), await page.screenshot({ path: `${process.env.SHOTS}/project-${name}-${step}.png` })));
      await expect(lines).toHaveText([/^Linear/, /^site-copy/]);
      await clean(page);
      const add = async (what: string) => {
        await its.getByRole("button", { name: "Add a tool or skill" }).click();
        await expect(page.getByRole("group", { name: "Already yours" }).getByRole("option")).not.toHaveCount(0);
        await expect(page.getByRole("option").first()).toHaveAttribute("aria-selected", "true");
        if (what === "Notion") {
          await clean(page);
          await shot("list");
        }
        await page.getByRole("option", { name: what }).click();
      };
      await add("Notion");
      await expect(lines).toHaveText([/^Linear/, /^Notion/, /^site-copy/]);
      await add("design-review");
      await expect(lines).toHaveCount(4);
      await shot("added");
      await its.getByRole("button", { name: "Take out site-copy" }).click();
      await expect(lines).toHaveCount(3);
      await page.getByRole("button", { name: "Undo" }).click();
      await expect(lines).toHaveCount(4);
      expect(world.sent).toEqual([{ app: NOTION, place: { in: "project", id: SITE } }, { skills: ["site-copy", "design-review"] }, { skills: ["design-review"] }, { skills: ["site-copy", "design-review"] }]);
    });
  });
