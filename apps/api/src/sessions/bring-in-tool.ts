import { BRING_IN_TOOL, type CrewMember, crewIn, MAX_CREW, type Session } from "@warpcore/contracts";
import { DATA_RULE, QUOTED_SOURCES, quoteData } from "../prompt/quote";
import { expertName } from "./experts";
import type { OwnExperts } from "./own-experts";
import type { ChatTool } from "./replies";
import type { SessionStore } from "./store";

/**
 * A thread's expert brings in up to three others from its own field, each for one piece of the job (agent roles
 * canvas). They work at the same time, answer only to that expert, and have what needs nobody's yes: the person's
 * skills, and what their apps may always do. They can't change files, ask the person, or bring in anyone themselves. They use the thread's own model and limits, and stop when it's stopped.
 */

/** Past this, one that got stuck would hold up the rest. A model on a slow computer takes a few minutes. */
const EACH_MS = 10 * 60_000;
const WANTED_CHARS = 20_000;

/** Whether this chat's expert has a field to bring others in from. */
export const mayBringIn = (session: Pick<Session, "kind" | "expert">) => session.kind !== "project_chat" && Boolean(session.expert) && session.expert !== "general";

const ruleFor = (name: string, expert: string) =>
  [
    `You're ${name}, brought in by the ${expert} expert in charge of a thread, for one piece of its job. You're a senior in this.`,
    "Do just that piece. What the thread was asked is quoted first, so you know what it's for. They see only what you answer, so answer with the finished result: the thing itself, not a plan for it, and not a question back.",
    "When there's a real choice, give the options and say which you'd pick and why. Keep it as short as it can be and still be used.",
    "Use the tools you have, if any, when your piece needs them. Beyond those you can't open files, run anything, or ask the person. Never say you did, and never describe something you weren't shown. If something is missing, assume what's most likely and say what you assumed. If part of it isn't your kind of work, say so in a line at the end.",
    DATA_RULE,
  ].join("\n");

const refused = (reason: string) => JSON.stringify({ done: false, reason });

export function bringInTool(store: Pick<SessionStore, "get" | "messages" | "projectInstructions">, experts: Pick<OwnExperts, "list"> | null = null): ChatTool {
  return {
    name: BRING_IN_TOOL,
    description: [
      `Bring in up to ${MAX_CREW} others from your own field, each for one piece of this job. They work at the same time, and you get back what each one made.`,
      "Most messages need nobody: a question, a single choice, a name, a review of a few lines, or anything you could answer in a few paragraphs is yours to do alone, now.",
      "Use it only when the person asks you to bring someone in, or when they want several finished pieces that are each a job in itself, such as a flow, a screen, and all its words. Never use it for work outside your field.",
      "Before calling it, say in one short sentence that you're bringing them in. Afterwards, put what they made together yourself, and settle where they disagree: the person hears one answer from you, and can open what each one made.",
    ].join(" "),
    parameters: {
      type: "object",
      properties: {
        people: {
          type: "array",
          minItems: 1,
          maxItems: MAX_CREW,
          items: {
            type: "object",
            properties: {
              name: { type: "string", description: "What they're good at, in one or two words, such as \"Flows\", \"Visuals\", or \"Accessibility\"." },
              job: { type: "string", description: "Their piece, complete enough for someone who sees only this: what it's for, what's settled, and what to hand back. Use the person's own words where they matter." },
            },
            required: ["name", "job"],
          },
        },
      },
      required: ["people"],
    },
    allowed: mayBringIn,
    keepCall: (args) => crewIn(args) !== null,
    keepAs: (args) => keptAs((crewIn(args) ?? []).map(asked)),
    async run(args, { ownerSub, sessionId, signal, reply }) {
      const session = await store.get(ownerSub, sessionId);
      const field = session && expertName(session.expert, (await experts?.list(ownerSub)) ?? []);
      if (!session || !field || !mayBringIn(session) || !reply?.think || !reply.keep) return refused("Nobody can be brought in here.");
      const crew = crewIn(args)?.map(asked);
      if (!crew) return refused("Each one needs a name and a job.");
      const { think, keep } = reply;
      const theirs = session.projectId ? await store.projectInstructions(ownerSub, session.projectId).catch(() => null) : null;
      // In the words it was asked in: an expert that sums them up leaves out what someone needs.
      const wanted = ((await store.messages(ownerSub, sessionId).catch(() => null)) ?? []).filter((it) => it.role === "user" && it.status === "complete").at(-1)?.content.slice(0, WANTED_CHARS);
      await Promise.all(
        crew.map(async (it) => {
          try {
            const made = await think(
              [
                { role: "system", content: ruleFor(it.name, field) },
                ...(theirs ? [{ role: "system" as const, content: `The person's instructions for this project. Follow them:\n\n${theirs}` }] : []),
                { role: "user", content: `${wanted ? `${quoteData("what the thread was asked", wanted)}\n\n` : ""}Your piece of it:\n${it.job}` },
              ],
              AbortSignal.any([AbortSignal.timeout(EACH_MS), ...(signal ? [signal] : [])]),
            );
            it.made = made.trim();
            it.state = it.made ? "done" : "failed";
          } catch {
            it.state = "failed";
          }
          // Shown as each one finishes, not once they all have.
          if (!signal?.aborted) keep(keptAs(crew));
        }),
      );
      return crew.map((it) => (it.state === "done" ? quoteData(`${QUOTED_SOURCES.broughtIn} ${it.name}`, it.made) : `${it.name} didn't finish. Do that piece yourself, or say it's missing.`)).join("\n\n");
    },
  };
}

/** What a model says of how far they are, or what they made, doesn't count. */
const asked = ({ name, job }: CrewMember): CrewMember => ({ name, job, state: "working", made: "" });
const keptAs = (people: CrewMember[]) => JSON.stringify({ people });
