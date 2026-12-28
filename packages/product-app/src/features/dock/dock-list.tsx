// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import type { ReactElement, ReactNode } from "react";
import type { BondProviderType } from "@nilx-one/application";

import { useLocalization } from "../../shell/localization";
import type { ShellRoute, ShellSection } from "../../shell/routes";
import { ShellLink } from "../../shell/shell-link";
import { DockIcon, type DockIconName } from "./dock-icon";

import "./dock-list.css";

/** An outside service, known by its own mark and colour. */
export function DockService({
  provider,
  label,
}: {
  readonly provider: BondProviderType;
  /** Its name, unless something beside the mark already says it. */
  readonly label?: string | undefined;
}) {
  return (
    <span
      className="dock-service"
      data-service={provider}
      {...(label === undefined
        ? { "aria-hidden": true }
        : { role: "img", "aria-label": label })}
    >
      <DockIcon name={provider} />
    </span>
  );
}

/** One rounded card of rows with hairlines between them. */
export function DockList({
  label,
  profile = false,
  children,
}: {
  readonly label?: string | undefined;
  /** Whose list this is, said large: one row with an emblem in front. */
  readonly profile?: boolean | undefined;
  readonly children: ReactNode;
}) {
  return (
    <ul
      className={`dock-card dock-list${profile ? " dock-list--profile" : ""}`}
      {...(label === undefined ? {} : { "aria-label": label })}
    >
      {children}
    </ul>
  );
}

interface DockRowContent {
  /** A line drawing by its name, or a figure drawn for this row. */
  readonly icon: DockIconName | ReactElement;
  readonly label: ReactNode;
  /** A second, quieter line under the label. */
  readonly detail?: string | undefined;
  /** What it is set to right now, at the far end of the row. */
  readonly value?: ReactNode;
  /** A next step is waiting behind this row. */
  readonly attention?: boolean | undefined;
}

function RowContent({
  icon,
  label,
  detail,
  value,
  attention = false,
  opens,
}: DockRowContent & { readonly opens: boolean }) {
  const { t } = useLocalization();
  return (
    <>
      {typeof icon === "string" ? <DockIcon name={icon} /> : icon}
      <span className="dock-row__text">
        <span>{label}</span>
        {detail === undefined ? null : <small>{detail}</small>}
      </span>
      {attention ? (
        <>
          <i className="attention-dot" aria-hidden="true" />
          <span className="visually-hidden">{t("header.attention")}</span>
        </>
      ) : null}
      {value === undefined ? null : (
        <span className="dock-row__value">{value}</span>
      )}
      {opens ? <DockIcon name="chevron" /> : null}
    </>
  );
}

export interface DockRowProps extends DockRowContent {
  readonly disabled?: boolean | undefined;
  /** It acts in place instead of opening a screen. */
  readonly acts?: boolean | undefined;
  /** Its full name, where the label alone leaves something out. */
  readonly name?: string | undefined;
  onPress(): void;
}

export function DockRow({
  disabled = false,
  acts = false,
  name,
  onPress,
  ...content
}: DockRowProps) {
  return (
    <li>
      <button
        className="dock-row"
        type="button"
        disabled={disabled}
        onClick={onPress}
        {...(name === undefined ? {} : { "aria-label": name })}
      >
        <RowContent {...content} opens={!acts} />
      </button>
    </li>
  );
}

/** A row that is a route of its own, so it is a real link. */
export function DockLinkRow({
  route,
  section,
  onNavigate,
  ...content
}: DockRowContent & {
  readonly route: ShellRoute;
  readonly section: ShellSection;
  onNavigate(route: ShellRoute): void;
}) {
  return (
    <li>
      <ShellLink
        className="dock-row"
        route={route}
        section={section}
        onNavigate={onNavigate}
      >
        <RowContent {...content} opens />
      </ShellLink>
    </li>
  );
}

/** A fact on the list: it says something and opens nothing. */
export function DockFactRow(content: DockRowContent) {
  return (
    <li className="dock-row">
      <RowContent {...content} opens={false} />
    </li>
  );
}
