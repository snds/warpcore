import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { z } from "zod";
import { GatewayError, type ChatMessage, type GatewayChunk, type GatewayStream } from "../../gateway";
import { NO_TOOLS_OF_ITS_OWN } from "../../prompt/written-tools";
import { fromGrok, type Reading } from "../../usage/limits";
import { asPrompt, readLine } from "./claude-code";
import { downloadGrok, ownGrok } from "./grok-program";
import { askGrok, forgetSession, type GrokHome, startGrok } from "./grok-session";
import { createPlanProgram } from "./plan-program";

/**
 * Chats answered on the person's Grok Build plan (Cursor, until November 2026), through its maker's own program, which
 * is made to be used by other apps. It signs in and keeps the sign-in; Warpcore never reads it. As a chat model it gets
 * nothing it can run.
 */
export const GROK = "grok";
/** Its newest model, whichever that is. The jobs differ in how long it thinks. */
export const GROK_EFFORT: Record<string, string> = { general: "medium", coding: "high", strongest: "high" };
export const grokModels = Object.keys(GROK_EFFORT).map((alias) => ({ alias, model: `${GROK}/auto` }));

/** Every tool 1.0.116 has of its own. One it gets later would still be refused, since nobody is there to allow it. */
export const GROK_TOOLS =
  "run_terminal_command,read_file,search_replace,write,list_dir,grep,kill_command_or_subagent,get_command_or_subagent_output,todo_write,scheduler_create,scheduler_delete,scheduler_list,monitor,workflow,enter_plan_mode,exit_plan_mode,ask_user_question,image_gen,image_edit,image_to_video,reference_to_video,web_search,web_fetch,x_search,send_feedback,Agent";
/** How it finds and uses the tools of a server it's told of. */
export const SERVER_TOOLS = ["search_tool", "use_tool"] as const;
/** For words alone, with nothing it can run. */
export const ALONE = ["--disallowed-tools", [GROK_TOOLS, ...SERVER_TOOLS].join(","), "--permission-mode", "dontAsk", "--no-memory", "--no-subagents", "--no-plan", "--disable-web-search", "--no-auto-update"];
const SIGN_IN_PAGE = /https:\/\/(?:[a-z]+\.)?(?:x\.ai|grok\.com|cursor\.com)\/[^\s"'\x1b]+/;

const Opening = z.object({ type: z.literal("system"), subtype: z.literal("init"), session_id: z.string(), tools: z.array(z.string()) });
const Info = z.object({ methodId: z.string().nullish() });

export type GrokParts = { own: typeof ownGrok; download: typeof downloadGrok };

export function createGrok({ folder, fetchFn = fetch, parts = { own: ownGrok, download: downloadGrok } }: { folder: string; fetchFn?: typeof fetch; parts?: GrokParts }) {
  const programs = join(folder, "program");
  const here = async (): Promise<GrokHome | null> => {
    const file = await parts.own(programs);
    return file ? { file, folder } : null;
  };
  const about = async (method: string): Promise<unknown> => {
    const it = await here();
    if (!it) throw new Error("not here");
    return askGrok(it, method);
  };
  const { doubt, ...plan } = createPlanProgram({
    own: () => parts.own(programs),
    download: (getting) => parts.download(programs, { fetchFn, ...getting }),
    // It opens the browser by itself, and says the address for when that didn't work.
    startSignIn: async (file, signal) => {
      const child = await startGrok({ file, folder }, ["login"], homedir(), { signal });
      child.stdin?.end();
      return child;
    },
    page: SIGN_IN_PAGE,
    signedIn: async () => Boolean(Info.parse(await about("_x.ai/auth/info")).methodId),
  });

  return {
    ...plan,

    /** For work in a repo: the program and its folder. */
    forWork: here,

    async signOut(): Promise<void> {
      plan.stop();
      const it = await here();
      if (it) {
        const child = await startGrok(it, ["logout"]).catch(() => null);
        child?.stdout?.resume();
        child?.stderr?.resume();
        child?.stdin?.end();
        if (child) await new Promise<void>((resolve) => child.once("error", () => resolve()).once("close", () => resolve()));
      }
      await plan.look();
    },

    /** What's left of the plan, as its own /usage shows it. */
    left: async (): Promise<Reading> => fromGrok(await about("_x.ai/billing")),

    async stream(alias: string, messages: ChatMessage[], signal: AbortSignal, { quick }: { quick: boolean }): Promise<GatewayStream> {
      signal.throwIfAborted();
      const it = await here();
      if (!it) throw new GatewayError("unreachable");
      const { system, prompt } = asPrompt(messages);
      // Its own folder for each reply, so what's kept of it can go without touching another's.
      const own = await mkdtemp(join(tmpdir(), "warpcore-chat-"));
      const [instructions, question] = [join(own, "instructions.md"), join(own, "question.md")];
      await Promise.all([writeFile(instructions, `${system || "Answer the person."}\n\n${NO_TOOLS_OF_ITS_OWN}`, { mode: 0o600 }), writeFile(question, prompt, { mode: 0o600 })]);
      const effort = quick ? "low" : (GROK_EFFORT[alias] ?? GROK_EFFORT.general!);
      const child = await startGrok(it, ["--prompt-file", question, "--verbatim", "--system-prompt-file", instructions, "--output-format", "streaming-messages-json", "--include-partial-messages", "--reasoning-effort", effort, ...ALONE], own).catch(() => null);
      if (!child) {
        await rm(own, { recursive: true, force: true });
        throw new GatewayError("unreachable");
      }
      let session: string | null = null;
      const stop = () => child.kill();
      signal.addEventListener("abort", stop, { once: true });
      const over = new Promise<void>((resolve) => child.once("close", () => resolve()).once("error", () => resolve())).then(async () => {
        signal.removeEventListener("abort", stop);
        await Promise.all([session && forgetSession(folder, session), rm(own, { recursive: true, force: true })]);
      });
      child.stderr?.resume();
      child.stdin?.on("error", () => undefined);
      child.stdin?.end();

      const running = child;
      const lines = createInterface({ input: child.stdout! })[Symbol.asyncIterator]();
      const fail = async (): Promise<never> => {
        child.kill();
        await over;
        signal.throwIfAborted();
        doubt();
        throw new GatewayError("gateway_error");
      };
      const next = async () => {
        for (;;) {
          const { done, value } = await lines.next();
          if (done) return fail();
          if (session === null) {
            const opening = Opening.safeParse(JSON.parse(value.startsWith("{") ? value : "null"));
            if (!opening.success) continue;
            session = opening.data.session_id;
            // It was given nothing it can run, so the settings no longer hold.
            if (opening.data.tools.length > 0) return fail();
          }
          const read = readLine(value);
          if (read && "failed" in read) return fail();
          if (read) return read;
        }
      };
      const first = await next();
      async function* chunks(): AsyncGenerator<GatewayChunk> {
        let said = false;
        try {
          for (let read = first; ; read = await next()) {
            if ("text" in read) {
              said = true;
              yield { text: read.text };
            }
            if ("done" in read) {
              if (!said) return void (await fail());
              // Its cost here is only what a key would have paid, and 0 when it doesn't know.
              const { usage } = read.done as { usage: { inputTokens: number | null; outputTokens: number | null; estimatedUsd?: number } };
              yield { usage: { inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, costUsd: null, ...(usage.estimatedUsd && { estimatedUsd: usage.estimatedUsd }) } };
              return;
            }
          }
        } finally {
          running.kill();
        }
      }
      return { model: `${GROK}/${("model" in first && first.model) || "auto"}`, routing: "primary", chunks: chunks() };
    },
  };
}
export type GrokPlan = ReturnType<typeof createGrok>;
