import { userInfo } from "node:os";
import type { ProfileStore } from "../profiles";
import { LOCAL_IDENTITY } from "./door";
import { findProgram, run } from "./models/programs";

export type PersonParts = { ask: (file: string, args: string[]) => Promise<string>; login: string; platform: NodeJS.Platform };

const parts = (): PersonParts => ({
  ask: async (name, args) => {
    const file = await findProgram(name);
    return file ? ((await run(file, args))?.out ?? "") : "";
  },
  login: userInfo().username,
  platform: process.platform,
});

/** What this computer calls the person: their account's full name. Null when it only has a login name. */
export async function personName({ ask, login, platform }: PersonParts = parts()): Promise<string | null> {
  const said = platform === "darwin" ? await ask("id", ["-F"]) : platform === "linux" ? ((await ask("getent", ["passwd", login])).split(":")[4]?.split(",")[0] ?? "") : "";
  const name = said.trim();
  return name && name.length <= 80 && name.toLowerCase() !== login.toLowerCase() && /^\p{L}[^\p{C}]*$/u.test(name) ? name : null;
}

/** The first time, the app calls the person what their computer does. After that the name is theirs to change or clear. */
export async function nameThePerson(profiles: ProfileStore, find: () => Promise<string | null> = personName): Promise<void> {
  const profile = await profiles.get(LOCAL_IDENTITY.sub);
  if (profile.name || profile.image) return;
  const name = await find();
  if (name) await profiles.put(LOCAL_IDENTITY.sub, { ...profile, name });
}
