import { z } from "zod";
import type { ChatTool } from "./replies";
import type { SessionStore } from "./store";

const Args = z.object({
  items: z
    .array(z.object({ text: z.string().trim().min(1).max(200), done: z.boolean().default(false) }))
    .max(20),
});

/**
 * pi-desktop's agent checklist: for work with several steps, the chat's model keeps a short plan, which shows
 * docked above the composer with what's done ticked. Each call replaces the whole list; an empty list clears it.
 * It spends nothing and runs no agent, so work chats have it too.
 */
export function checklistTool(store: SessionStore): ChatTool {
  return {
    name: "update_checklist",
    here: true,
    description: [
      "Keep a short checklist of your plan for work with three or more steps, shown to the person above their message box.",
      "Call it once with the steps when you start, then again whenever a step is done, each time with the whole list (done: true for finished steps).",
      "Steps are a few plain words each. Don't use it for a simple question. An empty list clears it.",
    ].join(" "),
    parameters: {
      type: "object",
      properties: {
        items: {
          type: "array",
          maxItems: 20,
          items: { type: "object", properties: { text: { type: "string" }, done: { type: "boolean" } }, required: ["text", "done"] },
        },
      },
      required: ["items"],
    },
    async run(args, call) {
      let parsed: z.infer<typeof Args>;
      try {
        parsed = Args.parse(JSON.parse(args));
      } catch {
        return JSON.stringify({ error: "`items` must be a list of { text, done }, at most 20." });
      }
      const kept = await store.setChecklist(call.ownerSub, call.sessionId, parsed.items.length ? parsed.items : null);
      if (!kept) return JSON.stringify({ error: "This chat isn't there any more." });
      const done = parsed.items.filter((i) => i.done).length;
      return JSON.stringify({ ok: true, shown: `${done} of ${parsed.items.length} done` });
    },
  };
}
