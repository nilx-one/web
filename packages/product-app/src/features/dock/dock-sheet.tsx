// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { useLayoutEffect, useState, type ReactNode } from "react";

import { useLocalization } from "../../shell/localization";
import { WeightedBlock } from "../../shell/weighted-block";
import { useSheetDrag } from "./use-sheet-drag";

import "./dock-glass.css";
import "./dock-sheet.css";

export interface DockSheetProps {
  /** Folded, the whole world is in view and only the navigation stays. */
  readonly open: boolean;
  /** The Dock's own header, standing over its root screen. */
  readonly header: ReactNode;
  /** Another screen has a header of its own; the Dock's folds up for it. */
  readonly root: boolean;
  onFold(): void;
  readonly children: ReactNode;
}

/**
 * The slab of smoked glass everything on the Dock lies on. It can be folded
 * away by its handle or pulled down by its header, and on a phone pulled up
 * to give a long screen all the room there is.
 */
export function DockSheet({
  open,
  header,
  root,
  onFold,
  children,
}: DockSheetProps) {
  const { t } = useLocalization();
  const [grown, setGrown] = useState(false);
  const { frame, grip } = useSheetDrag(open, (release) => {
    if (release === "return") return;
    if (release === "grow") {
      setGrown(true);
      return;
    }
    setGrown(false);
    onFold();
  });

  // The handle leaves with the sheet. Whoever was on it, or on anything else
  // in there, is taken to what stays: the navigation.
  useLayoutEffect(() => {
    const sheet = frame.current;
    if (open || !sheet?.contains(document.activeElement)) return;
    sheet
      .closest(".app-shell")
      ?.querySelector<HTMLElement>("nav [aria-current]")
      ?.focus();
  }, [frame, open]);

  return (
    <div className="dock-frame" ref={frame}>
      <WeightedBlock
        className="dock-sheet"
        mass={2.2}
        show={open}
        data-root={root}
        data-grown={grown}
      >
        <span className="dock-smoke" aria-hidden="true" />
        <div className="dock-sheet__grip" {...grip}>
          <button
            className="dock-sheet__handle"
            type="button"
            aria-label={t("sheet.collapse")}
            onClick={onFold}
          />
          <div className="dock-sheet__header" inert={!root}>
            <div>{header}</div>
          </div>
        </div>
        {children}
      </WeightedBlock>
    </div>
  );
}
