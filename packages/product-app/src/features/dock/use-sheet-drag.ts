// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import {
  useEffect,
  useRef,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
} from "react";

/** A finger that moves less than this was a tap on whatever it touched. */
const SLOP_PX = 6;
/** Let go past this, the sheet goes on where it was being taken. */
const FOLD_PX = 88;
const GROW_PX = 44;
/** A flick counts before the distance does, in pixels per millisecond. */
const FLICK = 0.5;
/** A finger still for this long has stopped, however fast it came. */
const REST_MS = 90;

export type SheetRelease = "fold" | "grow" | "return";

/** Where letting go leaves the sheet, from how far and how fast it moved. */
export function sheetRelease(dy: number, speed: number): SheetRelease {
  if (dy > FOLD_PX || (dy > SLOP_PX && speed > FLICK)) return "fold";
  if (dy < -GROW_PX || (dy < -SLOP_PX && speed < -FLICK)) return "grow";
  return "return";
}

/** Down follows the finger; up the sheet only gives, it has no more to show. */
export function sheetOffset(dy: number): number {
  return dy >= 0 ? dy : -Math.min(28, 8 * Math.log1p(-dy / 12));
}

interface Grip {
  readonly pointer: number;
  readonly startY: number;
  lastY: number;
  lastAt: number;
  speed: number;
  moved: boolean;
}

export interface SheetDrag {
  readonly frame: RefObject<HTMLDivElement | null>;
  readonly grip: {
    onPointerDown(event: PointerEvent<HTMLElement>): void;
    onPointerMove(event: PointerEvent<HTMLElement>): void;
    onPointerUp(event: PointerEvent<HTMLElement>): void;
    onPointerCancel(event: PointerEvent<HTMLElement>): void;
    onClickCapture(event: MouseEvent<HTMLElement>): void;
  };
}

/**
 * The sheet under a finger. Its offset is written straight to the frame, so
 * a drag renders nothing; React hears only where the sheet was left.
 */
export function useSheetDrag(
  open: boolean,
  onRelease: (release: SheetRelease) => void,
): SheetDrag {
  const frame = useRef<HTMLDivElement | null>(null);
  const held = useRef<Grip | undefined>(undefined);
  const dragged = useRef(false);

  // A folded sheet leaves from where the finger let it go; the next time it
  // opens it stands at its own place again.
  useEffect(() => {
    if (open) frame.current?.style.removeProperty("--dock-drag");
  }, [open]);

  function letGo(
    event: PointerEvent<HTMLElement>,
    release: (grip: Grip) => SheetRelease,
  ): void {
    const grip = held.current;
    if (grip === undefined || grip.pointer !== event.pointerId) return;
    held.current = undefined;
    if (!grip.moved) return;
    const outcome = release(grip);
    if (frame.current !== null) {
      delete frame.current.dataset.dragging;
      if (outcome !== "fold") frame.current.style.removeProperty("--dock-drag");
    }
    onRelease(outcome);
  }

  return {
    frame,
    grip: {
      onPointerDown(event) {
        dragged.current = false;
        if (!event.isPrimary || event.button !== 0) return;
        held.current = {
          pointer: event.pointerId,
          startY: event.clientY,
          lastY: event.clientY,
          lastAt: event.timeStamp,
          speed: 0,
          moved: false,
        };
      },
      onPointerMove(event) {
        const grip = held.current;
        if (grip === undefined || grip.pointer !== event.pointerId) return;
        const dy = event.clientY - grip.startY;
        if (!grip.moved) {
          if (Math.abs(dy) < SLOP_PX) return;
          grip.moved = true;
          dragged.current = true;
          event.currentTarget.setPointerCapture?.(event.pointerId);
          if (frame.current !== null) frame.current.dataset.dragging = "";
        }
        const elapsed = event.timeStamp - grip.lastAt;
        if (elapsed > 0) grip.speed = (event.clientY - grip.lastY) / elapsed;
        grip.lastY = event.clientY;
        grip.lastAt = event.timeStamp;
        frame.current?.style.setProperty(
          "--dock-drag",
          `${sheetOffset(dy).toFixed(1)}px`,
        );
      },
      onPointerUp(event) {
        letGo(event, (grip) =>
          sheetRelease(
            event.clientY - grip.startY,
            event.timeStamp - grip.lastAt > REST_MS ? 0 : grip.speed,
          ),
        );
      },
      onPointerCancel(event) {
        letGo(event, () => "return");
      },
      // The click a drag ends with is not a press of what was under it.
      onClickCapture(event) {
        if (!dragged.current) return;
        dragged.current = false;
        event.preventDefault();
        event.stopPropagation();
      },
    },
  };
}
