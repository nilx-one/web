// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import {
  act,
  createEvent,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { chooseLocale } from "../../shell/localization";
import { BLOCK_EXIT_MS } from "../../shell/weighted-block";
import { DockSheet } from "./dock-sheet";

const onFold = vi.fn();
const onHeader = vi.fn();

function sheet(options: { open?: boolean; root?: boolean } = {}) {
  return (
    <DockSheet
      open={options.open ?? true}
      root={options.root ?? true}
      header={<button onClick={onHeader}>Bell</button>}
      onFold={onFold}
    >
      <p>The screen</p>
    </DockSheet>
  );
}

function part(selector: string): HTMLElement {
  const element = document.querySelector<HTMLElement>(selector);
  if (element === null) throw new Error(`${selector} is not on the page.`);
  return element;
}

const frame = () => part(".dock-frame");
const grip = () => part(".dock-sheet__grip");

/**
 * One finger on the sheet, in its own time: slow enough for the distance to
 * decide unless told otherwise, and let go a frame after its last move.
 */
function pull(
  from: number,
  to: number,
  leaving: "up" | "cancel" = "up",
  { ms = 400, rest = 16 }: { ms?: number; rest?: number } = {},
) {
  const send = (
    type: "pointerDown" | "pointerMove" | "pointerUp" | "pointerCancel",
    clientY: number,
    after: number,
  ) => {
    const event = createEvent[type](grip(), {
      pointerId: 1,
      isPrimary: true,
      button: 0,
      clientY,
    });
    Object.defineProperty(event, "timeStamp", { value: 1_000 + after });
    fireEvent(grip(), event);
  };
  send("pointerDown", from, 0);
  send("pointerMove", (from + to) / 2, ms / 2);
  send("pointerMove", to, ms);
  const during = frame().style.getPropertyValue("--dock-drag");
  send(leaving === "up" ? "pointerUp" : "pointerCancel", to, ms + rest);
  return during;
}

beforeEach(() => {
  chooseLocale("en");
  onFold.mockReset();
  onHeader.mockReset();
});

describe("the Dock's sheet", () => {
  it("folds by its handle", () => {
    render(sheet());
    fireEvent.click(screen.getByRole("button", { name: "Fold the Dock away" }));
    expect(onFold).toHaveBeenCalledOnce();
  });

  it("follows a finger down and folds where it was taken", () => {
    render(sheet());
    expect(pull(100, 240)).toBe("140.0px");
    expect(onFold).toHaveBeenCalledOnce();
    // It leaves from where it was let go instead of jumping back first.
    expect(frame().style.getPropertyValue("--dock-drag")).toBe("140.0px");
  });

  it("folds on a flick, but not when the finger stopped before it let go", () => {
    render(sheet());
    pull(100, 150, "up", { ms: 40, rest: 300 });
    expect(onFold).not.toHaveBeenCalled();
    expect(frame().style.getPropertyValue("--dock-drag")).toBe("");
    pull(100, 150, "up", { ms: 40 });
    expect(onFold).toHaveBeenCalledOnce();
  });

  it("stands at its own place the next time it opens", () => {
    const { rerender } = render(sheet());
    pull(100, 240);
    rerender(sheet({ open: false }));
    rerender(sheet({ open: true }));
    expect(frame().style.getPropertyValue("--dock-drag")).toBe("");
  });

  it("returns when it was barely moved, or when the browser took the finger", () => {
    render(sheet());
    pull(100, 240, "cancel");
    expect(onFold).not.toHaveBeenCalled();
    expect(frame().style.getPropertyValue("--dock-drag")).toBe("");
    expect(frame()).not.toHaveAttribute("data-dragging");
  });

  it("gives a long screen all the room when pushed up, until it is folded", () => {
    render(sheet());
    expect(part(".dock-sheet")).toHaveAttribute("data-grown", "false");
    pull(300, 200);
    expect(part(".dock-sheet")).toHaveAttribute("data-grown", "true");
    expect(onFold).not.toHaveBeenCalled();
    pull(100, 240);
    expect(part(".dock-sheet")).toHaveAttribute("data-grown", "false");
  });

  it("does not press what a drag started on, but does press after a tap", () => {
    render(sheet());
    const bell = screen.getByRole("button", { name: "Bell" });
    pull(100, 140, "cancel");
    fireEvent.click(bell);
    expect(onHeader).not.toHaveBeenCalled();
    fireEvent.click(bell);
    expect(onHeader).toHaveBeenCalledOnce();
  });

  it("hands the focus it takes away to the navigation, which stays", () => {
    const shell = (open: boolean) => (
      <div className="app-shell">
        <nav>
          <button>Dock</button>
          <button aria-current="page">Map</button>
        </nav>
        {sheet({ open })}
      </div>
    );
    const { rerender } = render(shell(true));
    screen.getByRole("button", { name: "Fold the Dock away" }).focus();
    rerender(shell(false));
    expect(screen.getByRole("button", { name: "Map" })).toHaveFocus();

    // Folded from somewhere else, the focus stays where it was.
    rerender(shell(true));
    screen.getByRole("button", { name: "Dock" }).focus();
    rerender(shell(false));
    expect(screen.getByRole("button", { name: "Dock" })).toHaveFocus();
  });

  it("puts its own header out of reach while another screen is showing", () => {
    render(sheet({ root: false }));
    expect(part(".dock-sheet__header")).toHaveAttribute("inert");
    expect(screen.getByText("The screen")).toBeVisible();
  });

  it("is gone from the page once it has folded", () => {
    vi.useFakeTimers();
    try {
      const { rerender } = render(sheet());
      rerender(sheet({ open: false }));
      expect(part(".dock-sheet")).toHaveAttribute("inert");
      act(() => vi.advanceTimersByTime(BLOCK_EXIT_MS));
      expect(document.querySelector(".dock-sheet")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
