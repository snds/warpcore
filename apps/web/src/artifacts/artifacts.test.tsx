import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ArtifactFrame } from "./artifact-frame";
import { StreamingText } from "../chat/streaming-text";
import { besideKey, writingSeq } from "../chat/beside";
import { besideFor } from "../chat/route";
import { htmlSource, ReplyBlocks } from "./html-block";
import { htmlBlocksIn, lineCount, pageTitle } from "./html-blocks";
import { artifactOrigin, servedArtifactOrigin } from "./origin";
import { forgetTokenNames, themeSnapshot } from "./theme-snapshot";

const HOST = "https://artifacts.example.com";
const here = (href: string) => new URL(href) as unknown as Location;

describe("artifactOrigin", () => {
  it("uses the configured host", () => {
    expect(artifactOrigin(`${HOST}/`, here("https://app.example.com/c/1"))).toBe(HOST);
  });
  it("uses the local host on loopback", () => {
    expect(artifactOrigin(undefined, here("http://127.0.0.1:5191/"))).toBe("http://127.0.0.1:5192");
    expect(artifactOrigin("", here("http://localhost:5190/"))).toBe("http://localhost:5192");
  });
  it("has none when it isn't set elsewhere", () => {
    expect(artifactOrigin(undefined, here("https://app.example.com/"))).toBeNull();
  });
  it("refuses the app's own origin, and nonsense", () => {
    expect(artifactOrigin("https://app.example.com", here("https://app.example.com/"))).toBeNull();
    expect(artifactOrigin("not a url", here("https://app.example.com/"))).toBeNull();
    expect(artifactOrigin("data:text/html,x", here("https://app.example.com/"))).toBeNull();
  });
});

describe("servedArtifactOrigin", () => {
  const page = (content: string | null) => {
    const doc = document.implementation.createHTMLDocument("");
    if (content !== null) {
      const meta = doc.createElement("meta");
      meta.name = "warpcore-artifact-origin";
      meta.content = content;
      doc.head.append(meta);
    }
    return doc;
  };
  it("reads what the server filled in, and nothing when it filled in nothing", () => {
    expect(servedArtifactOrigin(page(HOST))).toBe(HOST);
    expect(servedArtifactOrigin(page(""))).toBeUndefined();
    expect(servedArtifactOrigin(page(null))).toBeUndefined();
  });
});

describe("htmlSource", () => {
  const pre = (className: string[], value: string) => ({
    type: "element",
    tagName: "pre",
    children: [{ type: "element", tagName: "code", properties: { className }, children: [{ type: "text", value }] }],
  });
  it("reads an html block", () => {
    expect(htmlSource(pre(["language-html"], "<p>Hi</p>\n"))).toBe("<p>Hi</p>\n");
  });
  it("ignores other blocks", () => {
    expect(htmlSource(pre(["language-ts"], "const a = 1"))).toBeNull();
    expect(htmlSource(pre([], "plain"))).toBeNull();
    expect(htmlSource(undefined)).toBeNull();
  });
});

describe("themeSnapshot", () => {
  let style: HTMLStyleElement;
  beforeEach(() => {
    forgetTokenNames();
    style = document.createElement("style");
    style.textContent = `
      :root { --background: white; --c-composer-max-height: 1px; --tw-ring: x; }
      .dark { --background: black; --primary: blue; }
      [data-theme="warpcore"] { --g-theme-stone-ground: white; --g-theme-graphite-ground: black; }
      :root, .light, [data-theme] { --surface-ground: white; --primary-fill: blue; }
      .dark, .dark [data-theme]:not(.light):not(.dark .light *) { --surface-ground: black; }
      .other { --not-a-token: red; }
    `;
    document.head.append(style);
    document.documentElement.dataset.theme = "warpcore";
  });
  afterEach(() => {
    style.remove();
    document.documentElement.classList.remove("dark");
    delete document.documentElement.dataset.theme;
  });

  it("carries the tokens and the theme, but not the app's own knobs", () => {
    const light = themeSnapshot();
    expect(light.theme).toBe("light");
    expect(light.tokens["--background"]).toBe("white");
    expect(Object.keys(light.tokens)).not.toContain("--c-composer-max-height");
    expect(Object.keys(light.tokens)).not.toContain("--tw-ring");
    expect(Object.keys(light.tokens)).not.toContain("--not-a-token");

    document.documentElement.classList.add("dark");
    const dark = themeSnapshot();
    expect(dark.theme).toBe("dark");
    expect(dark.tokens["--background"]).toBe("black");
  });

  it("carries Unicron 1.0's roles and the app's theme slots, as the ground showing has them", () => {
    const stone = themeSnapshot();
    expect(stone.tokens["--surface-ground"]).toBe("white");
    expect(stone.tokens["--primary-fill"]).toBe("blue");
    // Declared only in the app's theme block, which is on <html>.
    expect(stone.tokens["--g-theme-stone-ground"]).toBe("white");

    document.documentElement.classList.add("dark");
    expect(themeSnapshot().tokens["--surface-ground"]).toBe("black");
  });
});

describe("ArtifactFrame", () => {
  afterEach(cleanup);
  const frame = () => screen.getByTestId("artifact-frame") as HTMLIFrameElement;
  const fromFrame = (data: unknown, origin = "null", source: MessageEventSource | null = frame().contentWindow) =>
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { data, origin, source }));
    });

  it("is sandboxed to scripts alone, on the host's origin", () => {
    render(<ArtifactFrame html="<p>Hi</p>" title="Example" origin={HOST} />);
    expect(frame().getAttribute("sandbox")).toBe("allow-scripts");
    expect(frame().getAttribute("src")).toBe(`${HOST}/frame`);
    expect(frame().getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(frame()).toHaveAccessibleName("Example");
  });

  it("isn't there without a host", () => {
    render(<ArtifactFrame html="<p>Hi</p>" title="Example" origin={null} />);
    expect(screen.queryByTestId("artifact-frame")).toBeNull();
  });

  it("sends the HTML once, with the theme, and follows theme changes", async () => {
    render(<ArtifactFrame html="<p>Hi</p>" title="Example" origin={HOST} />);
    const post = vi.spyOn(frame().contentWindow!, "postMessage");

    fromFrame({ type: "warpcore:artifact-ready" });
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0]![0]).toMatchObject({ type: "warpcore:artifact-load", html: "<p>Hi</p>", theme: "light" });
    expect(post.mock.calls[0]![1]).toBe("*");

    // A page the artifact navigates to can't ask for it again.
    fromFrame({ type: "warpcore:artifact-ready" });
    expect(post.mock.calls.filter(([m]) => (m as { type: string }).type === "warpcore:artifact-load")).toHaveLength(1);

    document.documentElement.classList.add("dark");
    await vi.waitFor(() => expect(post).toHaveBeenLastCalledWith(expect.objectContaining({ type: "warpcore:artifact-theme", theme: "dark" }), "*"));
    document.documentElement.classList.remove("dark");
  });

  it("listens only to its own frame", () => {
    render(<ArtifactFrame html="<p>Hi</p>" title="Example" origin={HOST} />);
    const post = vi.spyOn(frame().contentWindow!, "postMessage");
    fromFrame({ type: "warpcore:artifact-ready" }, "null", window);
    fromFrame({ type: "warpcore:artifact-ready" }, "https://evil.example");
    expect(post).not.toHaveBeenCalled();
  });

  it("takes its height from the frame, within bounds", () => {
    render(<ArtifactFrame html="<p>Hi</p>" title="Example" origin={HOST} />);
    fromFrame({ type: "warpcore:artifact-height", height: 321.2 });
    expect(frame().style.height).toBe("322px");
    fromFrame({ type: "warpcore:artifact-height", height: "999" });
    fromFrame({ type: "warpcore:artifact-height", height: Number.POSITIVE_INFINITY });
    fromFrame({ type: "warpcore:artifact-height", height: -5 });
    expect(frame().style.height).toBe("322px");
    fromFrame({ type: "warpcore:artifact-height", height: 1e9 });
    expect(frame().style.height).toBe("100000px");
  });
});

describe("ArtifactFrame in a pane", () => {
  afterEach(cleanup);
  it("fills to the page's height, and says when the page has drawn", () => {
    const ready = vi.fn();
    render(<ArtifactFrame html="<p>Hi</p>" title="Example" origin={HOST} fill onReady={ready} />);
    const element = screen.getByTestId("artifact-frame") as HTMLIFrameElement;
    expect(element.hasAttribute("data-fill")).toBe(true);
    expect(ready).not.toHaveBeenCalled();
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { data: { type: "warpcore:artifact-height", height: 900 }, origin: "null", source: element.contentWindow }));
    });
    expect(ready).toHaveBeenCalledTimes(1);
    expect(element.style.height).toBe("900px");
  });
});

describe("htmlBlocksIn", () => {
  it("reads each html block in order, with its title and lines, and skips other blocks", () => {
    const text = "A.\n\n```html\n<title>Login flow</title>\n<p>1</p>\n```\n\n````md\n```html\n<p>shown, not a page</p>\n```\n````\n\n```ts\nconst a = 1;\n```\n\n~~~html\n<p>two</p>\n~~~";
    expect(htmlBlocksIn(text)).toEqual([
      { source: "<title>Login flow</title>\n<p>1</p>", title: "Login flow", lines: 2, closed: true },
      { source: "<p>two</p>", title: "Page", lines: 1, closed: true },
    ]);
  });
  it("keeps a block still being written, as Markdown does", () => {
    expect(htmlBlocksIn("Here:\n\n```html\n<main>\n<h1>Hal")).toEqual([{ source: "<main>\n<h1>Hal", title: "Page", lines: 2, closed: false }]);
  });
  it("names and counts a page", () => {
    expect(pageTitle("<head><title> Login flow </title></head>")).toBe("Login flow");
    expect(pageTitle("<p>no title</p>")).toBe("Page");
    expect(lineCount("a\nb\n")).toBe(2);
    expect(lineCount("")).toBe(0);
  });
});

describe("an html block in a reply", () => {
  afterEach(cleanup);
  const REPLY = "Here it is.\n\n```html\n<title>Login flow</title>\n<p>1</p>\n<p>2</p>\n```\n\nAnd another.\n\n```html\n<p>x</p>\n```";
  const reply = (writing: boolean, text = REPLY) =>
    render(
      <ReplyBlocks.Provider value={{ seq: 7, writing }}>
        <StreamingText text={text} />
      </ReplyBlocks.Provider>,
    );

  it("is an Artifact Card per block, numbered from 1, with its lines", () => {
    const { container } = reply(false);
    const cards = container.querySelectorAll("[data-opens]");
    expect([...cards].map((card) => card.getAttribute("data-opens"))).toEqual(["page:7.1", "page:7.2"]);
    expect(cards[0]!.textContent).toContain("Login flow");
    expect(cards[0]!.textContent).toContain("HTML · 3 lines");
    expect(cards[1]!.textContent).toContain("Page");
    // Not the code: the page's words are not in the reply.
    expect(container.textContent).not.toContain("<p>1</p>");
    expect(screen.getByText("Here it is.")).toBeTruthy();
  });

  it("says it's being written while the reply is, from its first line", () => {
    const { container } = reply(true, "Here:\n\n```html\n<main>");
    const card = container.querySelector("[data-opens]")!;
    expect(card.getAttribute("data-opens")).toBe("page:7.1");
    expect(card.textContent).toContain("HTML · writing");
    expect(card.querySelector('[data-state="writing"], [data-slot="status-orb"]')).not.toBeNull();
  });

  it("stays the code it is outside a reply", () => {
    const { container } = render(<StreamingText text={REPLY} />);
    expect(container.querySelector("[data-opens]")).toBeNull();
    expect(container.textContent).toContain("<p>1</p>");
  });
});

describe("the beside pane's address", () => {
  it("reads openBeside's ids, a page's from 1", () => {
    expect(besideFor("page", "12.2")).toEqual({ kind: "page", seq: 12, n: 2 });
    expect(besideFor("page", "12.0")).toBeNull();
    expect(besideFor("page", "x")).toBeNull();
    expect(besideFor("task", "abc")).toEqual({ kind: "task", id: "abc" });
    expect(besideKey({ kind: "page", seq: 3, n: 1 })).toBe("page:3.1");
    expect(besideKey({ kind: "diff", id: "t" })).toBe("diff:t");
  });
  it("puts a reply being written after the newest message the chat has", () => {
    expect(writingSeq({ lastSeq: 4 }, [{ seq: 3 }, { seq: 4 }])).toBe(5);
    expect(writingSeq({ lastSeq: 2 }, [{ seq: 6 }])).toBe(7);
    expect(writingSeq(null, [])).toBe(1);
  });
});
