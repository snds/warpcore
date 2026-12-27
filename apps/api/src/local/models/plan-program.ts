import type { ChildProcess } from "node:child_process";
import type { ChatGptState } from "@warpcore/contracts/this-computer";

/**
 * How a plan stands whose vendor's program Warpcore gets and runs itself: getting the program, its own sign-in in the
 * browser, and whether there is a sign-in now. The program keeps the sign-in; this never reads it.
 */
const LOOK_AGAIN_MS = 5 * 60_000;
/** Long enough to find a password. After that the row offers to sign in again. */
const SIGN_IN_MS = 10 * 60_000;
const DOWNLOAD_MS = 30 * 60_000;

export type PlanParts = {
  own: () => Promise<string | null>;
  download: (getting: { signal: AbortSignal; onProgress: (part: number) => void }) => Promise<string>;
  /** Starts the program's sign-in. It opens the browser by itself. */
  startSignIn: (file: string, signal: AbortSignal) => Promise<ChildProcess>;
  /** The vendor's page in what it says meanwhile, for when the browser didn't open. */
  page: RegExp;
  signedIn: () => Promise<boolean>;
  /** After a sign-in that worked. */
  done?: () => Promise<void>;
};

export function createPlanProgram({ own, download, startSignIn, page, signedIn, done }: PlanParts) {
  let state: Exclude<ChatGptState, "off"> = "signed-out";
  let signInUrl: string | null = null;
  let failed: "sign-in" | "install" | null = null;
  let progress: number | null = null;
  let lookedAt = 0;
  let looking: Promise<void> | null = null;
  let busy: AbortController | null = null;

  const look = (): Promise<void> =>
    (looking ??= (async () => {
      if (busy) return;
      const is = await signedIn().catch(() => false);
      if (busy) return;
      state = is ? "ready" : "signed-out";
      if (is) failed = null;
      lookedAt = Date.now();
    })().finally(() => (looking = null)));

  const program = async (signal: AbortSignal): Promise<string> => {
    const mine = await own();
    if (mine) return mine;
    state = "installing";
    progress = 0;
    try {
      return await download({ signal: AbortSignal.any([signal, AbortSignal.timeout(DOWNLOAD_MS)]), onProgress: (part) => (progress = part) });
    } catch (err) {
      failed = "install";
      throw err;
    } finally {
      progress = null;
    }
  };

  const signInNow = async (signal: AbortSignal) => {
    const file = await program(signal);
    state = "signing-in";
    let child: ChildProcess | null = null;
    try {
      child = await startSignIn(file, AbortSignal.any([signal, AbortSignal.timeout(SIGN_IN_MS)]));
      let said = "";
      const hear = (text: string) => {
        said = (said + text).slice(-4000);
        signInUrl ??= page.exec(said)?.[0] ?? null;
      };
      child.stdout!.setEncoding("utf8").on("data", hear);
      child.stderr!.setEncoding("utf8").on("data", hear);
      const code = await new Promise<number | null>((resolve, reject) => child!.once("error", reject).once("close", resolve));
      if (code !== 0) throw new Error("the sign-in ended");
      await done?.();
    } catch (err) {
      failed = "sign-in";
      throw err;
    } finally {
      signInUrl = null;
      child?.kill();
    }
  };

  return {
    look,
    status: () => ({ state, signInUrl, failed, progress }),
    ready: () => state === "ready",
    refresh: async () => {
      if (Date.now() - lookedAt > LOOK_AGAIN_MS) await look();
    },
    /** A reply failed, most often for the sign-in or the plan's limit. The next look says which. */
    doubt: () => void (lookedAt = 0),
    /** Gets the program first if it isn't here, then opens the sign-in. It goes on by itself; `status` says how far. */
    signIn(): void {
      if (busy) return;
      const mine = new AbortController();
      busy = mine;
      failed = null;
      state = "signing-in";
      void signInNow(mine.signal)
        .catch(() => undefined)
        .finally(async () => {
          busy = null;
          await looking;
          await look();
        });
    },
    stop: () => busy?.abort(),
  };
}
