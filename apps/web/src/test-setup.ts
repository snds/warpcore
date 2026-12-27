import "@testing-library/jest-dom/vitest";
import { configure } from "@testing-library/react";
import "./app-icons";
import { afterEach } from "vitest";
import { resetLastChat } from "./chat/route";

// A busy CI runner can take several seconds to load a lazy screen (2026-12-22). The default gives up after one. A
// passing test waits no longer than before.
configure({ asyncUtilTimeout: 10_000 });

// The Chat tab remembers the chat last open (Warpcore 3): each test starts with none.
afterEach(() => resetLastChat());

// jsdom has no ResizeObserver; ResizablePanes measures its group with it.
if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

// jsdom has no matchMedia; tests set widths through this stub.
if (!window.matchMedia) {
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }) as MediaQueryList;
}
