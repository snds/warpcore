import { Schedule } from "@warpcore/contracts";
import { z } from "zod";
import type { ChatTool } from "../sessions/replies";
import { nextRun } from "./schedule";
import type { AutomationStore } from "./store";

const Args = z.object({
  what: z.string().trim().min(1).max(200),
  /** A one-time reminder: an ISO 8601 date and time with its offset, like 2026-11-27T08:00:00-08:00. */
  at: z.string().trim().optional().nullable(),
  repeat: z.enum(["once", "daily", "weekdays", "weekly", "monthly"]).default("once"),
  /** For a repeat: "HH:MM", 24-hour, in `timeZone`. */
  time: z.string().trim().optional().nullable(),
  timeZone: z.string().trim().optional().nullable(),
  weekday: z.number().int().min(0).max(6).optional().nullable(),
  day: z.number().int().min(1).max(31).optional().nullable(),
});

/** The schedule the model's arguments describe, or why they don't make one. */
export function scheduleFromArgs(args: z.infer<typeof Args>): { schedule: Schedule } | { reason: string } {
  const raw =
    args.repeat === "once"
      ? { repeat: "once", at: args.at }
      : { repeat: args.repeat, time: args.time, timeZone: args.timeZone, ...(args.repeat === "weekly" ? { weekday: args.weekday } : {}), ...(args.repeat === "monthly" ? { day: args.day } : {}) };
  const parsed = Schedule.safeParse(raw);
  if (!parsed.success) {
    return {
      reason:
        args.repeat === "once"
          ? "A one-time reminder needs `at`: a date and time with its offset, like 2026-11-27T08:00:00-08:00."
          : "A repeating reminder needs `time` (HH:MM, 24-hour) and the person's IANA `timeZone`, plus `weekday` (0 is Sunday) for weekly or `day` for monthly.",
    };
  }
  return { schedule: parsed.data };
}

/**
 * Chat's "set a reminder" (TH.7): "remind me to check the chili in the morning" becomes a Reminder automation, never a
 * task. It needs no agent and spends nothing, so it's allowed in work conversations too. The description carries the
 * current time, read each time a reply offers the tool, so "in the morning" can be worked out.
 */
export function setReminderTool(parts: { store: AutomationStore; clock?: () => Date }): ChatTool {
  const clock = parts.clock ?? (() => new Date());
  return {
    name: "set_reminder",
    does: { action: "Set a reminder" },
    get description() {
      return [
        "Set a reminder for the person: at the time, Warpcore shows it on their Home under Needs you. No agent runs and nothing is spent.",
        "Use it for anything the person asks to be reminded of, or a to-do at a time (\"remind me to check the chili in the morning\", \"every Monday, remind me to…\"). Never start a task for these.",
        `It is now ${clock().toISOString()} (UTC). Work out the time in the person's own time zone: use one they've said in this chat; if you don't know it, ask before setting the reminder.`,
        "Afterwards, say in one sentence what you set and when, in their local time.",
      ].join(" ");
    },
    parameters: {
      type: "object",
      properties: {
        what: { type: "string", description: "What to remind them of, short, in their words: \"Check the chili\"." },
        repeat: { type: "string", enum: ["once", "daily", "weekdays", "weekly", "monthly"], description: "How often. Default once." },
        at: { type: "string", description: "For once: an ISO 8601 date and time with the person's UTC offset, like 2026-11-27T08:00:00-08:00." },
        time: { type: "string", description: "For a repeat: the local time, HH:MM, 24-hour." },
        timeZone: { type: "string", description: "For a repeat: the person's IANA time zone, like America/Los_Angeles." },
        weekday: { type: "integer", description: "For weekly: 0 is Sunday, 6 is Saturday." },
        day: { type: "integer", description: "For monthly: the day of the month, 1 to 31." },
      },
      required: ["what"],
    },

    async run(args, call) {
      const parsed = Args.safeParse(parseJson(args));
      if (!parsed.success) return JSON.stringify({ set: false, reason: "A reminder needs `what`, and a time." });
      const made = scheduleFromArgs(parsed.data);
      if ("reason" in made) return JSON.stringify({ set: false, reason: made.reason, now: clock().toISOString() });
      if (!nextRun(made.schedule, clock())) return JSON.stringify({ set: false, reason: "That time has already passed.", now: clock().toISOString() });
      try {
        const row = await parts.store.create(call.ownerSub, { kind: "reminder", title: parsed.data.what, schedule: made.schedule, enabled: true });
        if (row === "no_project") return JSON.stringify({ set: false, reason: "Something went wrong on the server." });
        return JSON.stringify({ set: true, id: row.id, what: row.title, nextRunAt: row.nextRunAt?.toISOString() ?? null, schedule: row.schedule, page: "/automations" });
      } catch (error) {
        console.error(`chat set_reminder failed: ${error instanceof Error ? error.name : "unknown"}`);
        return JSON.stringify({ set: false, reason: "Something went wrong on the server." });
      }
    },
  };
}

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text || "{}");
  } catch {
    return null;
  }
};
