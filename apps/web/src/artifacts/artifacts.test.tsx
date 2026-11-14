import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ArtifactFrame } from "./artifact-frame";
import { htmlSource } from "./html-block";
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
    if (content !== null) doc.head.innerHTML = `<meta name="warpcore-artifact-origin" content="${content}">`;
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
