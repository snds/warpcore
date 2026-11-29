import { type ReactNode } from "react";
import { isTaskActive } from "@warpcore/contracts";
import { useConversation } from "../chat/conversation-state";
import { counted } from "../shell/format";
import { useProjects } from "../shell/projects";
import { greetingName, useProfile } from "../shell/profile";
import { useViewer } from "../shell/status";
import { useAllTasks, useNeedsYou } from "../tasks/tasks-state";
import { HomeBoard } from "./home-board";
import { useReminders } from "./reminders";
import { SetupList } from "./setup-list";

/** "Good morning", "Good afternoon" or "Good evening", by the device's clock. */
export function greeting(now = new Date()): string {
  const hour = now.getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

/** The line under the greeting: what needs the person, and what runs. Nothing of either: one short line. */
export function summaryLine(waiting: number, running: number): string {
  const parts = [
    waiting > 0 ? `${counted(waiting, "thing")} ${waiting === 1 ? "needs" : "need"} you.` : null,
    running > 0 ? `${counted(running, "task")} ${running === 1 ? "is" : "are"} running.` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" ") : "Nothing needs you.";
}

/**
 * Home (the IA canvas, TH.4): where the app opens. A greeting with what needs the person and what
 * runs, then one board of every task across projects, by state, and the box to start something at the
 * foot, where it sits in a chat. The
 * sidebar lists projects and recent chats. `composer` is the new chat's own box: sending from it
 * starts a chat.
 */
export function Home({ composer }: { composer: ReactNode }) {
  const { sessions } = useConversation();
  const viewer = useViewer();
  const { tasks: waiting } = useNeedsYou();
  const { tasks: all } = useAllTasks();
  const projects = useProjects(sessions);
  const reminders = useReminders();

  const running = (all ?? []).filter((task) => isTaskActive(task.state) && !task.stopping).length;
  // Chats waiting on an ask form's answers count as needing the person (audit G4).
  const asking = sessions.filter((s) => s.asking && !s.archivedAt);
  const profile = useProfile();
  const name = greetingName(profile, viewer);

  return (
    <div data-slot="home" className="flex min-h-0 flex-1 flex-col">
      <div data-slot="home-scroll" className="flex min-h-0 flex-1 flex-col overflow-y-auto pointer-fine:fade-y">
        <div className="flex w-full flex-col gap-8 px-3 pt-10 pb-8">
          <div className="flex flex-col gap-1.5">
            <h1 className="type-page-title text-text-body">{name === undefined ? greeting() : `${greeting()}, ${name}`}</h1>
            <p className="type-body text-text-secondary">{summaryLine(waiting.length + reminders.runs.length + asking.length, running)}</p>
          </div>

          {/* G10: what's left to set up, until it's done or hidden. */}
          <SetupList />

          {all && <HomeBoard tasks={all} projects={projects} reminders={reminders.runs} onReminderDone={reminders.dismiss} asking={asking} />}
        </div>
      </div>
      {/* The box stands at the foot, in the same place as in a chat, so it never moves when the first message goes (page review). */}
      <div data-slot="home-composer" className="flex w-full flex-col px-3 pt-3 pb-3 short:px-2 short:pt-0 short:pb-2">
        {composer}
      </div>
    </div>
  );
}
