import type { Message } from "@warpcore/contracts";
import { starterOf, type Starter } from "@warpcore/contracts/starters";

const ALWAYS = [
  "The person pressed a button to start this and may have said nothing else yet. Help them begin.",
  "Ask for the one thing you need most, in a sentence or two, and offer two or three short examples they could pick. Never ask for everything at once.",
  "Don't invent what they want, don't explain what you can do, and don't repeat this. Once you know enough, stop asking and do it.",
].join(" ");

const FOR: Record<Starter, string> = {
  task: "They want to plan a task: work with a clear end. Find out what should be done and how they'll know it's done. Then write the plan as a few short steps and a done-when line. If you have a tool that starts tasks, start it only after they agree to the plan. If you don't, the plan is the result: never say a task was started.",
  doc: "They want to write a doc. Find out what it's about and who it's for. Then write the whole first draft in your message, as Markdown, starting with a # title and with nothing before or after it, so they can open it as a doc with the button on your message. Change it when they ask, giving the whole draft again.",
  search: "They want to look something up. Ask what. Answer from what you know and from any notes of theirs you're given, and say which. If it needs something current and you have no tool that can check it, say that plainly instead of guessing.",
};

/** The rule for a chat that began with one of the chips above the box, or null. It holds for the whole chat. */
export function starterRule(messages: Pick<Message, "role" | "content" | "seq">[]): string | null {
  const first = messages[0];
  if (first?.role !== "user" || first.seq !== 1) return null;
  const found = starterOf(first.content);
  return found ? `${ALWAYS} ${FOR[found.starter]}` : null;
}
