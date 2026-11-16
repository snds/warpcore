import "@testing-library/jest-dom/vitest";
import "./app-icons";
import { afterEach } from "vitest";
import { resetLastChat } from "./chat/route";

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
