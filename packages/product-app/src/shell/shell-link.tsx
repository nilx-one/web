// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import type { MouseEvent, ReactNode } from "react";

import { sectionRoute, type ShellRoute, type ShellSection } from "./routes";

export interface ShellLinkProps {
  readonly className: string;
  readonly route: ShellRoute;
  /** The section being presented, so the link to it says it is current. */
  readonly section: ShellSection;
  readonly children: ReactNode;
  readonly label?: string;
  onNavigate(route: ShellRoute): void;
}

/**
 * A canonical route is always a real link: it keeps the address bar, the
 * middle click and the context menu honest. Plain activation is routed in the
 * client.
 */
export function ShellLink({
  className,
  route,
  section,
  children,
  label,
  onNavigate,
}: ShellLinkProps) {
  function follow(event: MouseEvent<HTMLAnchorElement>): void {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    event.preventDefault();
    onNavigate(route);
  }

  return (
    <a
      className={className}
      href={route}
      onClick={follow}
      {...(label === undefined ? {} : { "aria-label": label })}
      {...(sectionRoute(section) === route
        ? { "aria-current": "page" as const }
        : {})}
    >
      {children}
    </a>
  );
}
