import { expect, it } from "vitest";
import type { Session } from "@warpcore/contracts";
import { isUnread, seen } from "./read-position";

const chats = (n: number, from = 0) => Array.from({ length: n }, (_, i) => ({ id: `c${from + i}`, lastSeq: 2 }) as Session);
const unread = (list: Session[], positions: ReturnType<typeof seen>) => list.filter((it) => isUnread(it, positions)).length;

it("starts with everything read, then marks what comes from another device", () => {
  const first = seen(chats(3), null);
  expect(unread(chats(3), first)).toBe(0);
  expect(unread(chats(5), seen(chats(5), first))).toBe(2);
  expect(unread(chats(3), { ...first, c0: 1 })).toBe(1);
});

it("takes a whole history arriving at once as read, and keeps what was unread", () => {
  const before = { ...seen(chats(3), null), c0: 1 };
  expect(unread(chats(40), seen(chats(40), before))).toBe(1);
  expect(unread(chats(40), seen(chats(40), {}))).toBe(0);
});
