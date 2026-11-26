import { cleanup, render, screen } from "@testing-library/react";
import { Highlight } from "@unicron/ui";
import { afterEach, describe, expect, it } from "vitest";
import { DocRow, type DocRowDoc } from "./doc-row";
import { rowTime } from "../shell/format";

afterEach(cleanup);

const DOC = "44444444-4444-4444-8444-444444444444";
const doc = (over: Partial<DocRowDoc> = {}): DocRowDoc => ({ id: DOC, title: "The plan", kind: "canvas", sessionTitle: "Budget for audits", updatedAt: new Date(Date.now() - 2 * 86_400_000 - 60_000).toISOString(), ...over });
const row = () => screen.getByRole("listitem");

describe("a doc row", () => {
  it("is a link to the doc, with its chat and when it was edited", () => {
    render(<DocRow doc={doc()} href={`/docs/${DOC}?chat=abc`} />);
    expect(screen.getByRole("link", { name: "The plan" })).toHaveAttribute("href", `/docs/${DOC}?chat=abc`);
    expect(row().querySelector("[data-slot=list-row-meta]")).toHaveTextContent(`Budget for audits · edited ${rowTime(doc().updatedAt)}`);
    expect(row()).toHaveAttribute("data-kind", "canvas");
  });

  it("names its project first, where the list knows it, so a doc of an inactive project still says where it's from (TH.3)", () => {
    render(<DocRow doc={doc()} project="Harbour" href="/docs/x" />);
    expect(row().querySelector("[data-slot=list-row-meta]")).toHaveTextContent(`Harbour · Budget for audits · edited ${rowTime(doc().updatedAt)}`);
  });

  it("has no status", () => {
    render(<DocRow doc={doc()} href="/docs/x" />);
    expect(row().querySelector("[data-slot=list-row-status]")).toBeNull();
  });

  it("leaves the chat out inside its own chat, and names an untitled one", () => {
    const { unmount } = render(<DocRow doc={doc({ sessionTitle: undefined })} href="/docs/x" />);
    expect(row().querySelector("[data-slot=list-row-meta]")).toHaveTextContent(`edited ${rowTime(doc().updatedAt)}`);
    unmount();
    render(<DocRow doc={doc({ sessionTitle: null })} href="/docs/x" />);
    expect(row().querySelector("[data-slot=list-row-meta]")).toHaveTextContent(`Untitled chat · edited ${rowTime(doc().updatedAt)}`);
  });

  it("shows what a search matched, with the words marked", () => {
    render(<DocRow doc={doc()} href="/docs/x" snippet={<Highlight text="an opaque token in the header" query={["opaque"]} />} />);
    expect(row().querySelector("[data-slot=list-row-detail]")).toHaveTextContent("an opaque token in the header");
    expect(row().querySelector("mark")).toHaveTextContent("opaque");
    expect(screen.getByRole("link")).toHaveAccessibleDescription(/an opaque token/);
  });

  it("marks the one that's open as the page", () => {
    render(<DocRow doc={doc()} selected href="/docs/x" />);
    expect(screen.getByRole("link")).toHaveAttribute("aria-current", "page");
  });
});
