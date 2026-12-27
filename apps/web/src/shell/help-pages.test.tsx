import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { HelpPages } from "./help-pages";

afterEach(cleanup);

describe("G22: the help pages", () => {
  it("opens on Chats and switches page from the chips", async () => {
    render(<HelpPages open onOpenChange={() => {}} />);
    expect(await screen.findByRole("heading", { name: "The chat workspace" })).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Work" }));
    expect(await screen.findByRole("heading", { name: "Work in a chat" })).toBeTruthy();
  });
});
