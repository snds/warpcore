import { lazy, Suspense, useEffect, type ReactNode } from "react";
import { AppFramePageHead, EmptyState, useAppFrame } from "@unicron/ui";
import { NEW_PATH, sessionPath } from "../chat/route";
import { MEASURE } from "../layout/measure";
import { navigate, useRoute } from "../shell/navigation";
import { PageAction } from "../shell/page-action";
import { useConversation } from "../chat/conversation-state";
import { useConversationPanel } from "../chat/panel-state";
import { onThisComputer, useProjects } from "../shell/projects";
import { greetingName, useProfile } from "../shell/profile";
import { useViewer } from "../shell/status";
import { useAllTasks } from "../tasks/tasks-state";
import { useAsksSettled } from "./asks";
import { HomeBoard } from "./home-board";
import { useReminders } from "./reminders";
import { PhoneBell } from "../notifications/bell";
import "./install-offer";
import { phoneAnswered, setupAnswered } from "./setup-answered";

/** Below the board, and read after it, so Home's first paint doesn't wait for notes. */
const RecentOnHome = lazy(() => import("./recent").then((m) => ({ default: m.RecentOnHome })));
/** Over Home, with the first review opened. */
const HomeReview = lazy(() => import("./home-review").then((m) => ({ default: m.HomeReview })));
/** Only for the first days, so it loads apart: Home stays light for everyone after that. */
const FirstDays = lazy(() => import("./first-days").then((m) => ({ default: m.FirstDays })));

/** "Good morning", "Good afternoon" or "Good evening", by the device's clock. */
export function greeting(now = new Date()): string {
  const hour = now.getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

/** On a phone the bell, New chat and the photo share its row, so the greeting is one word: "Afternoon". */
export function phoneGreeting(now = new Date()): string {
  const word = greeting(now).slice("Good ".length);
  return word[0]!.toUpperCase() + word.slice(1);
}

/**
 * Home (the IA canvas, TH.4): where the app opens. A greeting with what needs the person and what
 * runs, then one board of every task across projects, by state, and the box to start something at the
 * foot, where it sits in a chat. The
 * sidebar lists projects and recent chats. `composer` is the new chat's own box: sending from it
 * starts a chat.
 */
/**
 * Home while the app loads: its greeting, where Home draws it, and nothing else, so no other page shows before Home
 * (Sean, 2026-11-30: a phone opening Home showed the Chat skeleton first). Light on purpose: the board and its
 * reads wait for the app, so a phone's start isn't slowed (the mid-range phone budget).
 */
export function HomeLoading() {
  const { phone } = useAppFrame();
  return (
    <div data-slot="home" aria-busy="true" className={`flex min-h-0 flex-1 flex-col pt-(--page-top) ${MEASURE}`}>
      <div className={phone ? "-mx-(--page-gutter)" : "px-3"}>
        <AppFramePageHead size="phone" title={phone ? phoneGreeting() : greeting()} actions={phone ? <PageAction phone icon="add" label="New chat" onClick={() => navigate(NEW_PATH)} /> : undefined} />
      </div>
    </div>
  );
}

export function Home({ composer }: { composer: ReactNode }) {
  const route = useRoute();
  const review = route.kind === "home" ? route.review : undefined;
  const large = useConversationPanel().placement === "beside";
  // With no room for both, its address is the chat's own, as Review is there.
  useEffect(() => {
    if (review && !large) navigate(sessionPath(review.thread, review.beside), { replace: true });
  }, [large, review]);
  const { sessions } = useConversation();
  const viewer = useViewer();
  const { tasks: all, failed, load } = useAllTasks();
  const projects = useProjects(sessions);
  const reminders = useReminders();

  // Chats waiting on an ask form's answers count as needing the person (audit G4).
  const asking = sessions.filter((s) => s.asking && !s.archivedAt);
  const profile = useProfile();
  const name = greetingName(profile, viewer);

  const { phone } = useAppFrame();
  const here = onThisComputer(viewer);
  // The board waits for the rows that ask, so their buttons never push what is under them. It never waits long.
  const drawable = useAsksSettled(all, asking);
  const title = phone ? phoneGreeting() : name === undefined ? greeting() : `${greeting()}, ${name}`;

  return (
    <div data-slot="home" className="flex min-h-0 flex-1 flex-col">
      <div
        data-slot="home-scroll"
        className="min-h-0 flex-1 overflow-y-auto pt-(--page-top) fade-y pointer-fine:[scrollbar-gutter:stable_both-edges]"
      >
        <div className={`flex flex-col ${MEASURE}`}>
        {/*
          The greeting is the page's head (page review, Home): on a phone it takes the lockup's place, with New chat
          on its row; no line of counts under it (shared fix 3).
        */}
        {/* One line at the phone's title size on every screen (page review, Home: "Good morning, Sean" about 28 px). */}
        <div className={phone ? "-mx-(--page-gutter)" : "px-3"}>
        <AppFramePageHead
          size="phone"
          title={title}
          actions={
            phone ? (
              <>
                <PhoneBell />
                <PageAction
                  phone
                  icon="add"
                  label="New chat"
                  onClick={() => navigate(NEW_PATH)}
                />
              </>
            ) : undefined
          }
        />
        </div>
        <div className="flex w-full flex-col gap-6 px-3 pt-4 pb-8">
          {/*
            One tree, drawn once the tasks are known (kept between visits): the setup list used to draw alone first and
            then again inside the board, which flashed every time Home came back (visual QA, 2026-11-29).
          */}
          {/*
            Tasks that never loaded used to leave Home blank under the greeting (design harness pilot, SCR-home).
            Tasks seen before stay on the board; only a first read that fails shows this.
          */}
          {all === null && failed && (
            <EmptyState
              size="sm"
              tone="critical"
              title="Couldn't load the work"
              body="Check your connection and try again."
              actionLabel="Try again"
              onAction={() => void load()}
            />
          )}
          {all && drawable && (
            <HomeBoard
              tasks={all}
              projects={projects}
              // One that couldn't run is a notification: it needs nothing from the person until they open it.
              reminders={reminders.runs.filter((run) => run.outcome !== "failed")}
              onReminderDone={reminders.dismiss}
              asking={asking}
              setup={
                <Suspense fallback={null}>
                  {(here || !setupAnswered() || (phone && !phoneAnswered())) && <FirstDays here={here} />}
                </Suspense>
              }
            />
          )}
          {((all && drawable) || failed) && (
            <Suspense fallback={null}>
              <RecentOnHome />
            </Suspense>
          )}
        </div>
        </div>
      </div>
      {/* The box stands at the foot, in the same place as in a chat, so it never moves when the first message goes (page review). */}
      <div className={MEASURE}>
      <div
        data-slot="home-composer"
        className="flex w-full flex-col px-3 pt-3 pb-3 short:px-2 short:pt-0 short:pb-2"
      >
        {composer}
      </div>
      </div>
      {review && large && (
        <Suspense fallback={null}>
          <HomeReview thread={review.thread} beside={review.beside} />
        </Suspense>
      )}
    </div>
  );
}
