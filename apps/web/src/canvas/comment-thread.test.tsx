import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { CommentData, ThreadData } from "@blocknote/core/comments";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CommentBox, CommentThread, commentMeta } from "./comment-thread";
import { bodyFromText, sortThreads, standing, textFromBody } from "./comment-threads";

const comment = (id: string, deleted = false) => ({ type: "comment", id, userId: "me", createdAt: new Date(0), updatedAt: new Date(0), reactions: [], metadata: {}, ...(deleted ? { deletedAt: new Date(0), body: undefined } : { body: bodyFromText(id) }) }) as CommentData;
const thread = (id: string, over: Partial<ThreadData> = {}): ThreadData => ({ type: "thread", id, createdAt: new Date(0), updatedAt: new Date(0), comments: [comment(`${id} says`)], resolved: false, metadata: {}, ...over });

describe("a comment's text", () => {
  it("survives being stored as a document, line by line", () => {
    expect(textFromBody(bodyFromText("One\n\nThree"))).toBe("One\n\nThree");
  });

  it("reads links and nested blocks, should another client have written them", () => {
    const body = [{ content: [{ type: "text", text: "See " }, { type: "link", content: [{ type: "text", text: "this" }] }], children: [{ content: [{ type: "text", text: "Below" }] }] }];
    expect(textFromBody(body)).toBe("See this\nBelow");
  });

  it("is nothing for a deleted comment, whose body has gone", () => {
    expect(textFromBody(undefined)).toBe("");
  });
});

describe("sortThreads", () => {
  it("goes in document order, then those whose text has gone, and keeps resolved ones apart", () => {
    const positions = new Map([
      ["second", { from: 20, to: 25 }],
      ["first", { from: 5, to: 9 }],
    ]);
    const { open, resolved } = sortThreads([thread("lost"), thread("second"), thread("first"), thread("done", { resolved: true })], positions);
    expect(open.map((t) => t.id)).toEqual(["first", "second", "lost"]);
    expect(resolved.map((t) => t.id)).toEqual(["done"]);
  });

  it("drops deleted threads, and those with no comment left", () => {
    const { open } = sortThreads([thread("gone", { deletedAt: new Date(0) }), thread("empty", { comments: [comment("x", true)] }), thread("kept")], new Map());
    expect(open.map((t) => t.id)).toEqual(["kept"]);
  });

  it("standing leaves out soft-deleted comments", () => {
    expect(standing(thread("t", { comments: [comment("a"), comment("b", true)] })).map((c) => c.id)).toEqual(["a"]);
  });
});

describe("CommentThread", () => {
  afterEach(cleanup);
  const comments = [{ id: "c1", author: "You", at: new Date(0), text: "Is this right?" }];
  const handlers = () => ({ onReply: vi.fn(), onResolve: vi.fn(), onReopen: vi.fn(), onDelete: vi.fn() });
  const replyBox = () => screen.getByRole("textbox", { name: "Reply" });
  const button = (name: string) => screen.getByRole("button", { name });

  it("sends a reply, then clears the box", () => {
    const on = handlers();
    render(<CommentThread quote="The text" comments={comments} resolved={false} {...on} />);
    // Nothing to send: the box says so, and nothing goes.
    fireEvent.click(button("Reply"));
    expect(on.onReply).not.toHaveBeenCalled();
    expect(screen.getByText("Write something first.")).toBeTruthy();
    fireEvent.change(replyBox(), { target: { value: "It is" } });
    expect(screen.queryByText("Write something first.")).toBeNull();
    fireEvent.click(button("Reply"));
    expect(on.onReply).toHaveBeenCalledWith("It is");
    expect((replyBox() as HTMLTextAreaElement).value).toBe("");
  });

  it("leaves Enter for a new line, and sends on Ctrl+Enter", () => {
    const on = handlers();
    render(<CommentThread quote="The text" comments={comments} resolved={false} {...on} />);
    fireEvent.change(replyBox(), { target: { value: "One" } });
    fireEvent.keyDown(replyBox(), { key: "Enter" });
    expect(on.onReply).not.toHaveBeenCalled();
    fireEvent.keyDown(replyBox(), { key: "Enter", ctrlKey: true });
    expect(on.onReply).toHaveBeenCalledWith("One");
  });

  it("resolves, and a resolved thread can be reopened but not replied to", () => {
    const on = handlers();
    const { rerender } = render(<CommentThread quote="The text" comments={comments} resolved={false} {...on} />);
    fireEvent.click(button("Resolve"));
    expect(on.onResolve).toHaveBeenCalled();
    rerender(<CommentThread quote="The text" comments={comments} resolved {...on} />);
    expect(screen.queryByRole("textbox", { name: "Reply" })).toBeNull();
    fireEvent.click(button("Reopen"));
    expect(on.onReopen).toHaveBeenCalled();
  });

  it("says so when the text it was on has gone", () => {
    render(<CommentThread quote={null} comments={comments} resolved={false} {...handlers()} />);
    expect(screen.getByText("The text this was on is gone.")).toBeTruthy();
  });

  it("asks to delete a particular comment", () => {
    const on = handlers();
    render(<CommentThread quote="The text" comments={comments} resolved={false} {...on} />);
    fireEvent.click(button("Delete comment by You"));
    expect(on.onDelete).toHaveBeenCalledWith(comments[0]);
  });

  it("has a way back to every comment, when it's given one", () => {
    const onBack = vi.fn();
    render(<CommentThread quote="The text" comments={comments} resolved={false} onBack={onBack} {...handlers()} />);
    fireEvent.click(button("All comments"));
    expect(onBack).toHaveBeenCalled();
  });

  it("shows each comment's author, day and clock as a meta line", () => {
    render(<CommentThread quote="The text" comments={comments} resolved={false} {...handlers()} />);
    expect(screen.getByText(commentMeta(comments[0]!))).toBeTruthy();
    expect(commentMeta(comments[0]!)).toMatch(/^You · .+ · \d{1,2}:\d\d(\s[AP]M)?$/);
  });
});

describe("CommentBox", () => {
  afterEach(cleanup);

  it("sends with Cmd+Enter as well, and Cancel leaves without sending", () => {
    const onSubmit = vi.fn();
    const onCancel = vi.fn();
    render(<CommentBox label="Write a comment" submit="Comment" value="A thought" onChange={() => {}} onSubmit={onSubmit} onCancel={onCancel} />);
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Write a comment" }), { key: "Enter", metaKey: true });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalled();
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});
