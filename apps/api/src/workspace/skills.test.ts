import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { bestOf, createSkills, folderShelf, headOf, synapseShelf } from "./skills";

const FILE = "---\nname: lead-game-designer\ndescription: >\n  Gameplay, levels, and story.\n  Use for level design.\nmetadata:\n  x: \"y\"\n---\n\n# Lead Game Designer\n\nStart with the player.\n";
const it3d = { name: "3d-modeling", about: "Meshes and topology for models", path: "03-skills/3d-modeling/SKILL.md" };
const game = { name: "lead-game-designer", about: "Gameplay, levels, and story design", path: "03-skills/lead-game-designer/SKILL.md" };
const graphic = { name: "graphic-design", about: "Posters, print, and brand design", path: "03-skills/graphic-design/SKILL.md" };

describe("the skills in a workspace", () => {
  it("reads what one is for, folded, quoted, or on Windows", () => {
    expect(headOf(FILE)).toEqual({ name: "lead-game-designer", about: "Gameplay, levels, and story. Use for level design." });
    expect(headOf(FILE.replaceAll("\n", "\r\n"))?.about).toBe("Gameplay, levels, and story. Use for level design.");
    expect(headOf('---\nname: "a"\ndescription: \'It is: this\'\n---\n')).toEqual({ name: "a", about: "It is: this" });
    expect(headOf("# No settings")).toBeNull();
  });

  it("finds by what's asked for, however it's worded, and nothing for a field there's no skill for", () => {
    const all = [it3d, game, graphic];
    expect(bestOf(all, "model a chair in 3D").map((it) => it.name)).toEqual(["3d-modeling"]);
    expect(bestOf(all, "design a game level")[0]!.name).toBe("lead-game-designer");
    expect(bestOf(all, "design a PCB")).toEqual([]);
    expect(bestOf(all, "")).toEqual([]);
  });

  it("opens one by its name only, from a folder, without its settings", async () => {
    const root = await mkdtemp(join(tmpdir(), "skills-"));
    await mkdir(join(root, "03-skills/lead-game-designer"), { recursive: true });
    await writeFile(join(root, "03-skills/lead-game-designer/SKILL.md"), FILE);
    await writeFile(join(root, "secret.md"), "no");
    const skills = createSkills(folderShelf(root));
    expect(await skills.read("Lead-Game-Designer")).toBe("# Lead Game Designer\n\nStart with the player.\n");
    expect(await skills.read("../secret.md")).toBeNull();
    expect(await createSkills(folderShelf(join(root, "none"))).any()).toBe(false);
  });

  it("asks Synapse, trusts no path but a skill's, and looks again after a failure", async () => {
    let down = true;
    const call = async (_socket: string, method: string) => {
      if (down) throw new Error("closed");
      return method === "skills" ? [{ ...game, description: game.about }, { name: "odd", description: "game level", path: "06-context/private.md" }] : { file: { text: FILE } };
    };
    const skills = createSkills(synapseShelf("/s", call as never));
    await expect(skills.find("game level")).rejects.toThrow();
    down = false;
    expect((await skills.find("game level")).map((it) => it.name)).toEqual(["lead-game-designer"]);
    expect(await skills.read("odd")).toBeNull();
  });
});
