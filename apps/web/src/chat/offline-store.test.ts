import { beforeEach, describe, expect, it } from "vitest";
import type { Session } from "@warpcore/contracts";
import { KEPT_CONVERSATIONS, offline, resetOfflineStore } from "./offline-store";

const at = new Date(0).toISOString();
const session = (n: number): Session => ({
  id: `11111111-1111-4111-8111-${String(n).padStart(12, "0")}`,
  title: `Conversation ${n}`,
  projectTag: null,
  projectId: null,
  kind: "conversation",
  namedBy: null,
  movedToId: null,
  partition: "personal",
  pinnedAt: null,
  archivedAt: null,
  replyState: null,
  needsYou: false,
  lastSeq: 0,
  createdAt: at,
  updatedAt: at,
});

beforeEach(() => resetOfflineStore());

describe("the offline store", () => {
  it("keeps the newest conversations opened, and lets the longest-unopened go", async () => {
    for (let n = 0; n <= KEPT_CONVERSATIONS; n++) await offline.keepConversation(session(n), []);
    expect(await offline.conversation(session(0).id)).toBeUndefined();
    expect((await offline.conversation(session(1).id))?.session.title).toBe("Conversation 1");
    // Opening one again makes it the newest, so it outlasts the others.
    await offline.keepConversation(session(1), []);
    await offline.keepConversation(session(99), []);
    expect(await offline.conversation(session(1).id)).toBeDefined();
    expect(await offline.conversation(session(2).id)).toBeUndefined();
  });

  it("forgets a deleted conversation, and everything on sign-out", async () => {
    await offline.keepSessions([session(1)]);
    await offline.keepConversation(session(1), []);
    await offline.forgetConversation(session(1).id);
    expect(await offline.conversation(session(1).id)).toBeUndefined();
    await offline.forgetAll();
    expect(await offline.sessions()).toBeUndefined();
  });
});
