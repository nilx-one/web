// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { useId, useState, type FormEvent } from "react";

import { useLocalization } from "../../shell/localization";
import { DockFactRow, DockList } from "./dock-list";

import "./dock-organizations.css";

/** The server-authenticated Bond's own organizations. Never an editable role list. */
export interface BondOrganizations {
  readonly loading: boolean;
  readonly items: readonly {
    readonly pubDress: string;
    readonly role: string;
    readonly createdAt: number;
  }[];
  readonly error?: string | undefined;
  readonly busy: boolean;
  readonly feedback?: string | undefined;
  onCreate(pubDress: string, role: "owner" | "maintainer"): void;
}

/** The Business Bonds this Bond stands behind, and a way to start another. */
export function DockOrganizations({
  organizations,
}: {
  readonly organizations: BondOrganizations;
}) {
  const { t } = useLocalization();
  const id = useId();
  const [address, setAddress] = useState("");
  const [role, setRole] = useState<"owner" | "maintainer">("owner");

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const pubDress = address.trim();
    if (pubDress !== "" && !organizations.busy) {
      organizations.onCreate(pubDress, role);
    }
  }

  function roleLabel(value: string): string {
    if (value === "owner") return t("business.owner");
    if (value === "maintainer") return t("business.maintainer");
    return value.replaceAll("_", " ");
  }

  return (
    <div className="dock-organizations">
      {organizations.loading ? (
        <p className="profile-edit__note" role="status">
          {t("business.loading")}
        </p>
      ) : organizations.error !== undefined ? (
        <p className="profile-edit__error" role="alert">
          {t("business.failed").replace("{reason}", organizations.error)}
        </p>
      ) : organizations.items.length === 0 ? (
        <p className="profile-edit__note">{t("business.empty")}</p>
      ) : (
        <DockList label={t("business.organizations")}>
          {organizations.items.map((item) => (
            <DockFactRow
              key={item.pubDress}
              icon="layers"
              label={item.pubDress}
              value={roleLabel(item.role)}
            />
          ))}
        </DockList>
      )}
      <form className="dock-card bond-organizations__form" onSubmit={submit}>
        <span className="interface-settings__eyebrow">
          {t("business.create")}
        </span>
        <label htmlFor={`${id}address`}>pub_dress</label>
        <input
          id={`${id}address`}
          type="text"
          value={address}
          placeholder="0xda-company"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={40}
          disabled={organizations.busy}
          onChange={(event) => setAddress(event.target.value)}
        />
        <label htmlFor={`${id}role`}>{t("business.role")}</label>
        <select
          id={`${id}role`}
          value={role}
          disabled={organizations.busy}
          onChange={(event) =>
            setRole(
              event.target.value === "maintainer" ? "maintainer" : "owner",
            )
          }
        >
          <option value="owner">{t("business.owner")}</option>
          <option value="maintainer">{t("business.maintainer")}</option>
        </select>
        <button
          className="profile-edit__save"
          type="submit"
          disabled={organizations.busy || address.trim() === ""}
        >
          {t(organizations.busy ? "business.creating" : "business.submit")}
        </button>
        {organizations.feedback === undefined ? null : (
          <p className="profile-edit__note" role="status">
            {organizations.feedback}
          </p>
        )}
      </form>
    </div>
  );
}
