import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { AppFrame, FloatButton } from "@unicron/ui";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DetailChrome, DetailChromeProvider, useDetailChromeShown } from "./detail-chrome";

afterEach(cleanup);

/** What the shell does: its tab rows step aside while a pushed screen holds the chrome. */
function TabRows() {
  return useDetailChromeShown() ? null : <p>Tab rows</p>;
}

function phone(children: React.ReactNode) {
  return (
    <AppFrame layout="phone">
      <DetailChromeProvider>
        <TabRows />
        {children}
      </DetailChromeProvider>
    </AppFrame>
  );
}

describe("DetailChrome", () => {
  it("draws the top bar's way back, its title and actions, and the bottom row's two ends", async () => {
    const back = vi.fn();
    render(
      phone(
        <DetailChrome
          title="Review"
          back={{ onBack: back, label: "Back to the task" }}
          actions={<FloatButton size="l" label="More" icon="overflow-menu--horizontal" />}
          start={<FloatButton size="l" label="Reject" icon="close" extended />}
          end={<FloatButton size="l" kind="primary" label="Approve" icon="checkmark" extended />}
        />,
      ),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Back to the task" }));
    expect(back).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Review")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "More" }).closest('[data-slot="app-frame-top-row"]')).not.toBeNull();
    const row = document.querySelector('[data-slot="app-frame-bottom-row"]')!;
    expect(row).toHaveAttribute("data-variant", "detail");
    // A button that approves shows its word.
    expect(screen.getByRole("button", { name: "Approve" })).toHaveTextContent("Approve");
    expect(row.querySelectorAll('[data-kind="primary"]')).toHaveLength(1);
    expect(screen.queryByText("Tab rows")).toBeNull();
  });

  it("draws no bottom row when there's nothing for it, as on a reader", async () => {
    render(phone(<DetailChrome back={() => {}} />));
    await screen.findByRole("button", { name: "Back" });
    expect(document.querySelector('[data-slot="app-frame-bottom-row"]')).toBeNull();
  });

  it("gives the tab rows back when the screen goes, and the newest of two draws", async () => {
    function Screens({ inner, outer }: { inner: boolean; outer: boolean }) {
      return phone(
        <>
          {outer && <DetailChrome title="Task" back={() => {}} />}
          {inner && <DetailChrome title="Review" back={() => {}} />}
        </>,
      );
    }
    const { rerender } = render(<Screens outer inner />);
    expect(await screen.findByText("Review")).toBeInTheDocument();
    expect(screen.queryByText("Task")).toBeNull();
    rerender(<Screens outer inner={false} />);
    expect(await screen.findByText("Task")).toBeInTheDocument();
    rerender(<Screens outer={false} inner={false} />);
    expect(await screen.findByText("Tab rows")).toBeInTheDocument();
  });

  it("draws nothing from 600 px: the top bar holds the way back there", () => {
    render(
      <AppFrame layout="expanded">
        <DetailChromeProvider>
          <DetailChrome title="Task" back={() => {}} end={<FloatButton size="l" kind="primary" label="Start" icon="play" extended />} />
        </DetailChromeProvider>
      </AppFrame>,
    );
    act(() => {});
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Start" })).toBeNull();
  });
});
