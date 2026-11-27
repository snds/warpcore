import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Message } from "@warpcore/contracts";
import { MessageMinimap, MINIMAP_AFTER, previewOf } from "./message-minimap";

afterEach(cleanup);

const message = (n: number): Message =>
  ({ id: `m${n}`, seq: n, role: n % 2 ? "user" : "assistant", content: `Message number ${n} ${"word ".repeat(n === 3 ? 40 : 1)}`, createdAt: "2026-11-27T12:00:00.000Z" }) as Message;

describe("message minimap (pi-desktop)", () => {
  it("draws nothing for a short chat", () => {
    const { container } = render(<MessageMinimap messages={[message(1), message(2)]} list={{ current: null }} />);
    expect(container.querySelector("[data-minimap]")).toBeNull();
  });

  it("draws a tick per message, previews the one pointed at, and goes to it on a click", () => {
    const messages = Array.from({ length: MINIMAP_AFTER }, (_, n) => message(n + 1));
    const list = document.createElement("div");
    const target = document.createElement("div");
    target.setAttribute("data-message-id", "m3");
    target.scrollIntoView = vi.fn();
    list.append(target);
    const { container } = render(<MessageMinimap messages={messages} list={{ current: list }} />);
    const rail = container.querySelector<HTMLElement>("[data-minimap]")!;
    expect(rail).toHaveAttribute("aria-hidden");
    expect(rail.querySelectorAll("[data-tick]")).toHaveLength(MINIMAP_AFTER);
    rail.getBoundingClientRect = () => ({ top: 0, height: 120, bottom: 120, left: 0, right: 12, width: 12, x: 0, y: 0, toJSON: () => ({}) });
    // 25 of 120 px down a rail of 12 messages is the third.
    fireEvent.mouseMove(rail, { clientY: 25 });
    expect(rail.querySelector("[data-minimap-preview]")?.textContent).toBe(previewOf(messages[2]!));
    expect(previewOf(messages[2]!).endsWith("…")).toBe(true);
    fireEvent.click(rail, { clientY: 25 });
    expect(target.scrollIntoView).toHaveBeenCalled();
  });
});
