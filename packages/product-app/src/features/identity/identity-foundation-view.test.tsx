// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { readFileSync } from "node:fs";

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { PubDressLabelResolutionResult } from "@nilx-one/application";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  IdentityFoundationView,
  calculateFieldReflection,
} from "./identity-foundation-view";
import type { RuntimeViewState } from "./identity-foundation-view-model";
import { chooseLocale } from "../../shell/localization";

afterEach(() => {
  vi.useRealTimers();
  chooseLocale("auto");
  window.localStorage.clear();
});

describe("progressive native identity form", () => {
  it("offers explicit confirmation after automatic address resolution", () => {
    vi.useFakeTimers();
    const onResolvePubDress = vi.fn();

    render(
      <IdentityFoundationView
        password=""
        selection={{ discriminator: "0", slug: "sky" }}
        viewModel={{
          hostLabel: "browser host",
          safeArea: { top: 0, right: 0, bottom: 0, left: 0 },
          showProviderRow: true,
          runtime: {
            tone: "ready",
            label: "Shared Core ready",
            detail: "Contract 1 is available to the Web client.",
          },
          identity: {
            kind: "form",
            mode: "register",
            status: {
              kind: "available",
              detail: "Available — create this identity",
            },
            busy: false,
          },
        }}

        onCredentialAutofill={vi.fn()}
        onForgetRemembered={vi.fn()}
        onLogout={vi.fn()}
        onPasswordChange={vi.fn()}
        onResolvePubDress={onResolvePubDress}
        onSelectionChange={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );

    expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();
    expect(screen.getByText("Available — create this identity")).toHaveClass(
      "visually-hidden",
    );

    act(() => vi.advanceTimersByTime(900));

    expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Edit 0x0sky" }),
    ).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Continue with 0x0sky" }),
    );
    expect(onResolvePubDress).toHaveBeenCalledOnce();
    act(() => vi.advanceTimersByTime(900));

    const password = screen.getByLabelText("Password");
    expect(screen.getByRole("button", { name: "Edit 0x0sky" })).toBeVisible();
    expect(password).toHaveFocus();

    fireEvent.click(screen.getByRole("button", { name: "Edit 0x0sky" }));

    expect(
      screen.getByLabelText("pub_dress hexadecimal discriminator"),
    ).toBeVisible();
    expect(screen.getByRole("textbox", { name: "pub_dress" })).toHaveFocus();
  });

  it("uses the mobile go action to resolve and then focus password", () => {
    vi.useFakeTimers();
    const onResolvePubDress = vi.fn();
    const sharedProps = {
      password: "",
      selection: { discriminator: "0", slug: "sky" },

      onCredentialAutofill: vi.fn(),
      onForgetRemembered: vi.fn(),
      onLogout: vi.fn(),
      onPasswordChange: vi.fn(),
      onResolvePubDress,
      onSelectionChange: vi.fn(),
      onSubmit: vi.fn(),
    };
    const viewModel = {
      hostLabel: "browser host",
      safeArea: { top: 0, right: 0, bottom: 0, left: 0 },
      showProviderRow: true,
      runtime: {
        tone: "ready" as const,
        label: "Shared Core ready" as const,
        detail: "Contract 1 is available to the Web client.",
      },
    };
    const { rerender } = render(
      <IdentityFoundationView
        {...sharedProps}
        viewModel={{
          ...viewModel,
          identity: {
            kind: "form",
            mode: "initial",
            status: {
              kind: "idle",
              detail: "Case-sensitive · 2–32 characters",
            },
            busy: false,
          },
        }}
      />,
    );

    const slug = screen.getByLabelText("pub_dress");
    expect(slug).toHaveAttribute("enterkeyhint", "go");
    fireEvent.keyDown(slug, { key: "Enter" });
    expect(onResolvePubDress).toHaveBeenCalledOnce();

    rerender(
      <IdentityFoundationView
        {...sharedProps}
        viewModel={{
          ...viewModel,
          identity: {
            kind: "form",
            mode: "register",
            status: {
              kind: "available",
              detail: "Available — create this identity",
            },
            busy: false,
          },
        }}
      />,
    );
    act(() => vi.advanceTimersByTime(900));

    expect(screen.getByLabelText("Password")).toHaveFocus();
  });

  it("emits one credential pair for same-identity password-manager autofill", async () => {
    const onPasswordChange = vi.fn();
    const onSelectionChange = vi.fn();
    const onCredentialAutofill = vi.fn();
    const onSubmit = vi.fn();
    const selection = { discriminator: "f", slug: "rSb2" };
    const viewModel = {
      hostLabel: "browser host",
      safeArea: { top: 0, right: 0, bottom: 0, left: 0 },
      showProviderRow: true,
      runtime: {
        tone: "ready" as const,
        label: "Shared Core ready" as const,
        detail: "Contract 1 is available to the Web client.",
      },
      identity: {
        kind: "form" as const,
        mode: "sign-in" as const,
        status: {
          kind: "registered" as const,
          detail: "Bond found — sign in" as const,
        },
        busy: false,
      },
    };
    const sharedProps = {
      selection,
      viewModel,

      onCredentialAutofill,
      onForgetRemembered: vi.fn(),
      onLogout: vi.fn(),
      onPasswordChange,
      onResolvePubDress: vi.fn(),
      onSelectionChange,
      onSubmit,
    };
    const { container } = render(
      <IdentityFoundationView {...sharedProps} password="" />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Continue with 0xfrSb2" }),
    );

    const slug = screen.getByRole("textbox", { name: "pub_dress" });
    const password = screen.getByLabelText("Password");
    const credentialUsername = container.querySelector<HTMLInputElement>(
      'input[name="username"]',
    );

    expect(slug).toHaveValue("0xfrSb2");
    expect(slug).not.toHaveAttribute("readonly");
    expect(slug).toHaveAttribute("autocomplete", "username");
    expect(credentialUsername).not.toBeNull();
    expect(credentialUsername).toHaveValue("0xfrSb2");

    fireEvent.input(credentialUsername!, {
      target: { value: "0xfrSb2" },
      inputType: "insertReplacementText",
    });
    fireEvent.input(password, {
      target: { value: "stored-secret" },
      inputType: "insertReplacementText",
    });

    expect(onSelectionChange).not.toHaveBeenCalled();
    expect(onPasswordChange).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(onCredentialAutofill).toHaveBeenCalledWith(
        selection,
        "stored-secret",
      ),
    );
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("does not auto-submit a manually typed sign-in password", () => {
    const onPasswordChange = vi.fn();
    const onSubmit = vi.fn();
    const selection = { discriminator: "f", slug: "rSb2" };
    const viewModel = {
      hostLabel: "browser host",
      safeArea: { top: 0, right: 0, bottom: 0, left: 0 },
      showProviderRow: true,
      runtime: {
        tone: "ready" as const,
        label: "Shared Core ready" as const,
        detail: "Contract 1 is available to the Web client.",
      },
      identity: {
        kind: "form" as const,
        mode: "sign-in" as const,
        status: {
          kind: "registered" as const,
          detail: "Bond found — sign in" as const,
        },
        busy: false,
      },
    };
    const sharedProps = {
      selection,
      viewModel,

      onCredentialAutofill: vi.fn(),
      onForgetRemembered: vi.fn(),
      onLogout: vi.fn(),
      onPasswordChange,
      onResolvePubDress: vi.fn(),
      onSelectionChange: vi.fn(),
      onSubmit,
    };
    const { rerender } = render(
      <IdentityFoundationView {...sharedProps} password="" />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Continue with 0xfrSb2" }),
    );
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "typed-secret" },
    });
    rerender(
      <IdentityFoundationView {...sharedProps} password="typed-secret" />,
    );

    expect(onPasswordChange).toHaveBeenCalledWith("typed-secret");
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("keeps explicit password validation stable and rejects malformed whitespace", () => {
    vi.useFakeTimers();
    const sharedProps = {
      selection: { discriminator: "0", slug: "sky" },

      onCredentialAutofill: vi.fn(),
      onForgetRemembered: vi.fn(),
      onLogout: vi.fn(),
      onPasswordChange: vi.fn(),
      onResolvePubDress: vi.fn(),
      onSelectionChange: vi.fn(),
      onSubmit: vi.fn(),
      viewModel: {
        hostLabel: "browser host",
        safeArea: { top: 0, right: 0, bottom: 0, left: 0 },
        showProviderRow: true,
        runtime: {
          tone: "ready" as const,
          label: "Shared Core ready" as const,
          detail: "Contract 1 is available to the Web client.",
        },
        identity: {
          kind: "form" as const,
          mode: "register" as const,
          status: {
            kind: "available" as const,
            detail: "Available — create this identity" as const,
          },
          busy: false,
        },
      },
    };

    const { rerender } = render(
      <IdentityFoundationView {...sharedProps} password="short" />,
    );
    fireEvent.keyDown(screen.getByLabelText("pub_dress"), { key: "Enter" });
    act(() => vi.advanceTimersByTime(900));

    const password = screen.getByLabelText("Password");
    expect(password.parentElement).toHaveAttribute(
      "data-validation",
      "invalid",
    );
    fireEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(password).toHaveAttribute("type", "text");
    expect(password.parentElement).toHaveAttribute(
      "data-validation",
      "invalid",
    );

    for (const invalidPassword of [
      "        ",
      "        12345678",
      "1234568\n78",
    ]) {
      rerender(
        <IdentityFoundationView {...sharedProps} password={invalidPassword} />,
      );
      expect(password.parentElement).toHaveAttribute(
        "data-validation",
        "invalid",
      );
      expect(
        screen.getByRole("button", { name: "Create 0x0sky" }),
      ).toBeDisabled();
    }

    rerender(<IdentityFoundationView {...sharedProps} password="four four" />);
    expect(password).toHaveValue("four four");
    expect(password.parentElement).toHaveAttribute("data-validation", "valid");
    expect(screen.getByRole("button", { name: "Create 0x0sky" })).toBeEnabled();
  });

  it("attenuates reflected light with distance and widens its footprint", () => {
    const source = {
      top: 0,
      right: 300,
      bottom: 66,
      left: 0,
      width: 300,
      height: 66,
    };
    const receiver = {
      top: 82,
      right: 300,
      bottom: 148,
      left: 0,
      width: 300,
      height: 66,
    };

    const near = calculateFieldReflection(source, receiver);
    const far = calculateFieldReflection(source, {
      ...receiver,
      top: 210,
      bottom: 276,
    });

    expect(near.x).toBe(150);
    expect(near.energy).toBeGreaterThan(far.energy);
    expect(near.spread).toBeLessThan(far.spread);
  });
});

describe("public address inside the identity form", () => {
  function renderForm(
    mode: "register" | "sign-in",
    selection: { discriminator: string; slug: string },
    pubDressUrlResolution?: PubDressLabelResolutionResult,
  ) {
    render(
      <IdentityFoundationView
        password=""
        selection={selection}
        pubDressLabelDerivation={{ kind: "label", label: "0xda-sha" }}
        {...(pubDressUrlResolution ? { pubDressUrlResolution } : {})}
        viewModel={{
          hostLabel: "browser host",
          safeArea: { top: 0, right: 0, bottom: 0, left: 0 },
          showProviderRow: false,
          runtime: {
            tone: "ready",
            label: "Shared Core ready",
            detail: "Contract 1 is available to the Web client.",
          },
          identity: {
            kind: "form",
            mode,
            status:
              mode === "register"
                ? {
                    kind: "available",
                    detail: "Available — create this identity",
                  }
                : { kind: "registered", detail: "Bond found — sign in" },
            busy: false,
          },
        }}

        onCredentialAutofill={vi.fn()}
        onForgetRemembered={vi.fn()}
        onLogout={vi.fn()}
        onPasswordChange={vi.fn()}
        onResolvePubDress={vi.fn()}
        onSelectionChange={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );
  }

  it("shows a registering Bond the address its pub_dress folds onto", () => {
    renderForm("register", { discriminator: "d", slug: "A-Sha" });

    expect(screen.getByText("public address")).toBeInTheDocument();
    expect(screen.getAllByText("0xda-sha")).not.toHaveLength(0);
    expect(
      screen.getByText(/Core maps this ASCII address/),
    ).toBeInTheDocument();
  });

  it("does not offer an address to a Bond that already has one", () => {
    renderForm("sign-in", { discriminator: "d", slug: "a-sha" });

    expect(screen.queryByText("public address")).not.toBeInTheDocument();
  });

  it("opens the second part when the folded address is already held", () => {
    renderForm(
      "register",
      { discriminator: "d", slug: "a-sha" },
      {
        kind: "registered",
        label: "0xda-sha",
      },
    );

    expect(
      screen.getByLabelText("Distinguishing part of 0xda-sha.nilx.one"),
    ).toBeInTheDocument();
  });

  it("keeps the folded stem out of the editable part", () => {
    renderForm(
      "register",
      { discriminator: "d", slug: "a-sha" },
      {
        kind: "registered",
        label: "0xda-sha",
      },
    );

    const suffix = screen.getByLabelText(
      "Distinguishing part of 0xda-sha.nilx.one",
    );
    fireEvent.change(suffix, { target: { value: "7412" } });

    expect(suffix).toHaveValue("7412");
    expect(screen.getByText("0xda-sha")).toBeInTheDocument();
  });
});

describe("identity surface in Ukrainian", () => {
  const handlers = {
    onCredentialAutofill: vi.fn(),
    onForgetRemembered: vi.fn(),
    onLogout: vi.fn(),
    onPasswordChange: vi.fn(),
    onResolvePubDress: vi.fn(),
    onSelectionChange: vi.fn(),
    onSubmit: vi.fn(),
  };
  const chrome = {
    hostLabel: "browser host",
    safeArea: { top: 0, right: 0, bottom: 0, left: 0 },
    runtime: {
      tone: "ready" as const,
      label: "Shared Core ready" as const,
      detail: "Contract 1 is available to the Web client.",
    },
  };

  it("presents the sign-in form, its status and its errors in Ukrainian", () => {
    chooseLocale("uk-UA");
    render(
      <IdentityFoundationView
        {...handlers}
        password=""
        selection={{ discriminator: "0", slug: "sky" }}
        viewModel={{
          ...chrome,
          showProviderRow: true,
          identity: {
            kind: "form",
            mode: "sign-in",
            status: { kind: "registered", detail: "Bond found — sign in" },
            busy: false,
            error: "The pub_dress or password is invalid.",
          },
        }}
      />,
    );

    expect(
      screen.getByRole("heading", { name: "З поверненням." }),
    ).toBeVisible();
    expect(screen.getByText("Bond знайдено — увійдіть")).toBeVisible();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Неправильний pub_dress або пароль.",
    );
    expect(
      screen.getByRole("button", { name: "Увійти через Telegram" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Увійти через")).toBeVisible();
    expect(screen.getByText("або")).toBeInTheDocument();
    expect(screen.getByText("Контракт 1 доступний вебклієнту.")).toBeVisible();
    expect(screen.getByText("Перейти до вмісту")).toBeInTheDocument();
    expect(
      screen.getByLabelText("шістнадцятковий дискримінатор pub_dress"),
    ).toBeInTheDocument();
  });

  it("presents the provider password step in Ukrainian", () => {
    chooseLocale("uk-UA");
    render(
      <IdentityFoundationView
        {...handlers}
        password=""
        selection={{ discriminator: "0", slug: "sky" }}
        viewModel={{
          ...chrome,
          showProviderRow: false,
          identity: {
            kind: "provider-password",
            pubDress: "0x0sky",
            provider: "Telegram",
            busy: false,
          },
        }}
      />,
    );

    expect(
      screen.getByText(
        "Цей пароль дає змогу входити в той самий Bond поза Telegram.",
      ),
    ).toBeVisible();
    expect(screen.getByLabelText("Підтвердьте пароль")).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Зберегти пароль" }),
    ).toBeDisabled();
  });
});

describe("provider password hand-off", () => {
  it("replaces the form with a hand-off to the origin that owns the password", () => {
    const open = vi.fn();
    const returned = vi.fn();
    const onSubmit = vi.fn();

    render(
      <IdentityFoundationView
        password=""
        selection={{ discriminator: "0", slug: "sky" }}
        viewModel={{
          hostLabel: "discord host",
          safeArea: { top: 0, right: 0, bottom: 0, left: 0 },
          showProviderRow: false,
          runtime: {
            tone: "ready",
            label: "Shared Core ready",
            detail: "Contract 1 is available to the Web client.",
          },
          identity: {
            kind: "provider-password",
            pubDress: "0x0sky",
            provider: "Discord",
            busy: false,
          },
        }}
        passwordHandoff={{ open, returned }}

        onCredentialAutofill={vi.fn()}
        onForgetRemembered={vi.fn()}
        onLogout={vi.fn()}
        onPasswordChange={vi.fn()}
        onResolvePubDress={vi.fn()}
        onSelectionChange={vi.fn()}
        onSubmit={onSubmit}
      />,
    );

    // No password field exists here for a password manager to file under
    // Discord's origin.
    expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();
    expect(screen.getByText("0x0sky")).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "Create on nilx.one" }));
    expect(open).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Password created" }));
    expect(returned).toHaveBeenCalledOnce();
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe("verified Telegram username suggestion", () => {
  it("requires an explicit onboarding decision", () => {
    const onApplySuggestedPubDress = vi.fn();
    const onChooseExistingIdentity = vi.fn();
    const onSubmit = vi.fn();
    render(
      <IdentityFoundationView
        password=""
        selection={{ discriminator: "1", slug: "" }}
        viewModel={{
          hostLabel: "browser host",
          safeArea: { top: 0, right: 0, bottom: 0, left: 0 },
          showProviderRow: true,
          runtime: {
            tone: "ready",
            label: "Shared Core ready",
            detail: "Contract 1 is available to the Web client.",
          },
          identity: {
            kind: "form",
            mode: "initial",
            status: {
              kind: "idle",
              detail: "Case-sensitive · 2–32 characters",
            },
            busy: false,
          },
        }}
        aisSignIn={{ href: "/api/v1/auth/aiaiaiai/start?return=%2F" }}
        browserProviderAuth={{
          available: { telegram: true, discord: true, github: false },
          pendingProvider: "telegram",
          suggestedPubDress: "0xboss_zhab",
          onAuthorize: vi.fn(),
          onApplySuggestedPubDress,
          onChooseExistingIdentity,
        }}

        onCredentialAutofill={vi.fn()}
        onForgetRemembered={vi.fn()}
        onLogout={vi.fn()}
        onPasswordChange={vi.fn()}
        onResolvePubDress={vi.fn()}
        onSelectionChange={vi.fn()}
        onSubmit={onSubmit}
      />,
    );

    expect(screen.getByLabelText("pub_dress")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Create 0xboss_zhab" }));
    expect(onApplySuggestedPubDress).toHaveBeenCalledWith("0xboss_zhab");
    fireEvent.click(
      screen.getByRole("button", { name: "Sign in to existing identity" }),
    );
    expect(onChooseExistingIdentity).toHaveBeenCalledOnce();
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe("sign in through aiaiaiai", () => {
  const view = (
    identity:
      { kind: "form"; mode: "sign-in"; busy: boolean; status: never } | object,
    aisSignIn?: {
      href: string;
      failure?: "address-taken" | "other";
      legacy?: boolean;
    },
  ) =>
    render(
      <IdentityFoundationView
        password=""
        selection={{ discriminator: "0", slug: "sky" }}
        viewModel={{
          hostLabel: "browser host",
          safeArea: { top: 0, right: 0, bottom: 0, left: 0 },
          showProviderRow: false,
          runtime: {
            tone: "ready",
            label: "Shared Core ready",
            detail: "Contract 1 is available to the Web client.",
          },
          identity: identity as never,
        }}
        {...(aisSignIn === undefined ? {} : { aisSignIn })}
        onCredentialAutofill={vi.fn()}
        onForgetRemembered={vi.fn()}
        onLogout={vi.fn()}
        onPasswordChange={vi.fn()}
        onResolvePubDress={vi.fn()}
        onSelectionChange={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );

  const form = {
    kind: "form",
    mode: "sign-in",
    status: {
      kind: "registered",
      detail: "Registered — sign in to this identity",
    },
    busy: false,
  };

  it("leads with a link to the host's start route, no password involved", () => {
    view(form, { href: "/api/v1/auth/aiaiaiai/start?return=%2F" });
    const link = screen.getByRole("link", { name: "Sign in with aiaiaiai" });
    expect(link).toHaveAttribute(
      "href",
      "/api/v1/auth/aiaiaiai/start?return=%2F",
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(
      document.querySelector('input[type="password"]'),
    ).not.toBeInTheDocument();
    const toggle = screen.getByRole("button", {
      name: "Have a Bond with a password here? Move it to aiaiaiai",
    });
    toggle.focus();
    fireEvent.click(toggle);
    expect(toggle).toHaveFocus();
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(
      document.querySelector('input[type="password"]'),
    ).toBeInTheDocument();
  });

  it("hands its gold to the password form for as long as that is unfolded", () => {
    view(form, { href: "/api/v1/auth/aiaiaiai/start?return=%2F" });
    const link = screen.getByRole("link", { name: "Sign in with aiaiaiai" });
    const toggle = screen.getByRole("button", {
      name: "Have a Bond with a password here? Move it to aiaiaiai",
    });
    const gold = () =>
      document.querySelectorAll(".sign-in-primary, .integrated-action");

    expect([...gold()]).toEqual([link]);

    fireEvent.click(toggle);
    expect(link).toHaveClass("sign-in-secondary");
    expect(link).toHaveAttribute("href");
    expect(gold()).toHaveLength(1);
    expect(gold()[0]).toHaveAttribute("type", "submit");

    fireEvent.click(toggle);
    expect([...gold()]).toEqual([link]);
  });

  it("says why the last return did not sign the person in, in their language", () => {
    chooseLocale("uk-UA");
    view(form, {
      href: "/api/v1/auth/aiaiaiai/start?return=%2F",
      failure: "address-taken",
    });
    expect(
      document.querySelector('input[type="password"]'),
    ).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Це ім’я вже належить іншому Bond",
    );
    expect(
      screen.getByRole("link", { name: "Увійти через aiaiaiai" }),
    ).toBeVisible();
  });

  it("is the only way in where the host offers no legacy sign-in, as in Telegram", () => {
    for (const failure of [undefined, "address-taken"] as const) {
      const { unmount } = view(form, {
        href: "/api/v1/auth/aiaiaiai/start?return=%2Ftelegram%2F",
        legacy: false,
        ...(failure === undefined ? {} : { failure }),
      });
      expect(
        screen.getByRole("link", { name: "Sign in with aiaiaiai" }),
      ).toHaveAttribute(
        "href",
        "/api/v1/auth/aiaiaiai/start?return=%2Ftelegram%2F",
      );
      expect(
        screen.queryByRole("button", {
          name: "Have a Bond with a password here? Move it to aiaiaiai",
        }),
      ).not.toBeInTheDocument();
      expect(
        document.querySelector('input[type="password"]'),
      ).not.toBeInTheDocument();
      expect(screen.queryByLabelText("pub_dress")).not.toBeInTheDocument();
      unmount();
    }
  });

  it("is absent where the host cannot redirect (no prop)", () => {
    view(form);
    expect(
      screen.queryByRole("link", { name: "Sign in with aiaiaiai" }),
    ).not.toBeInTheDocument();
  });

  it("keeps the password form folded away, only for moving an existing Bond", () => {
    view(
      {
        ...form,
        mode: "initial",
        status: { kind: "idle", detail: "Case-sensitive · 2–32 characters" },
      },
      { href: "/api/v1/auth/aiaiaiai/start?return=%2F" },
    );
    expect(
      screen.getByRole("button", {
        name: "Have a Bond with a password here? Move it to aiaiaiai",
      }),
    ).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByLabelText("pub_dress")).not.toBeInTheDocument();
  });

  it("holds its title still while the form unfolds under a title of its own", () => {
    view(
      {
        ...form,
        mode: "initial",
        status: { kind: "idle", detail: "Case-sensitive · 2–32 characters" },
      },
      { href: "/api/v1/auth/aiaiaiai/start?return=%2F" },
    );
    expect(
      screen.getByRole("heading", { level: 1, name: "Sign in to 0x1" }),
    ).toBeVisible();
    expect(screen.queryByRole("heading", { level: 2 })).toBeNull();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Have a Bond with a password here? Move it to aiaiaiai",
      }),
    );

    expect(
      screen.getByRole("heading", { level: 1, name: "Sign in to 0x1" }),
    ).toBeVisible();
    expect(
      screen.getByRole("heading", { level: 2, name: "Enter your pub_dress." }),
    ).toBeVisible();
  });

  it("never offers to create a Bond with a password when aiaiaiai signs people in", () => {
    view(
      {
        ...form,
        mode: "register",
        status: {
          kind: "available",
          detail: "Available — create this identity",
        },
      },
      { href: "/api/v1/auth/aiaiaiai/start?return=%2F" },
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: "Have a Bond with a password here? Move it to aiaiaiai",
      }),
    );
    expect(
      screen.queryByText("Available — create this identity"),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(
        "No Bond with this pub_dress. New Bonds are created through aiaiaiai.",
      ),
    ).toBeInTheDocument();
  });
});

describe("a page with one thing to say", () => {
  const view = (identity: object, onRetryContext?: () => void) =>
    render(
      <IdentityFoundationView
        password=""
        selection={{ discriminator: "0", slug: "" }}
        viewModel={{
          hostLabel: "Telegram host",
          safeArea: { top: 0, right: 0, bottom: 0, left: 0 },
          showProviderRow: false,
          runtime: {
            tone: "loading",
            label: "Loading shared Core",
            detail: "Checking the versioned WebAssembly boundary.",
          },
          identity: identity as never,
        }}
        {...(onRetryContext === undefined ? {} : { onRetryContext })}
        onCredentialAutofill={vi.fn()}
        onForgetRemembered={vi.fn()}
        onLogout={vi.fn()}
        onPasswordChange={vi.fn()}
        onResolvePubDress={vi.fn()}
        onSelectionChange={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );

  it("says it once, and out loud", () => {
    for (const [kind, detail] of [
      ["loading", "Checking this browser…"],
      ["provider-required", "Open 0x1 from Telegram to continue."],
    ] as const) {
      const { unmount } = view({ kind, detail });

      expect(screen.getByText(detail)).toHaveAttribute("role", "status");
      expect(screen.queryByRole("button")).toBeNull();
      unmount();
    }
  });

  it("offers another try under what went wrong", () => {
    const onRetryContext = vi.fn();
    view(
      {
        kind: "unavailable",
        detail: "Identity authentication is temporarily unavailable.",
      },
      onRetryContext,
    );

    const said = screen.getByText(
      "Identity authentication is temporarily unavailable.",
      { selector: "[role=status]" },
    );
    const retry = screen.getByRole("button", { name: "Try again" });
    expect(
      said.compareDocumentPosition(retry) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    fireEvent.click(retry);
    expect(onRetryContext).toHaveBeenCalledOnce();
  });
});

describe("the runtime line inside another app", () => {
  const styles = document.createElement("style");
  styles.textContent = readFileSync(
    "packages/product-app/src/features/identity/sign-in-stage.css",
    "utf8",
  );

  afterEach(() => {
    styles.remove();
    delete document.documentElement.dataset.host;
  });

  const labels = {
    loading: "Loading shared Core",
    ready: "Shared Core ready",
    blocked: "Shared Core required",
  } as const;
  const show = (tone: keyof typeof labels) =>
    render(
      <IdentityFoundationView
        password=""
        selection={{ discriminator: "0", slug: "" }}
        viewModel={{
          hostLabel: "Telegram host",
          safeArea: { top: 0, right: 0, bottom: 0, left: 0 },
          showProviderRow: false,
          runtime: {
            tone,
            label: labels[tone],
            detail: "What the runtime has to say.",
          } as RuntimeViewState,
          identity: { kind: "provider-required", detail: "Open 0x1 there." },
        }}
        onCredentialAutofill={vi.fn()}
        onForgetRemembered={vi.fn()}
        onLogout={vi.fn()}
        onPasswordChange={vi.fn()}
        onResolvePubDress={vi.fn()}
        onSelectionChange={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );

  it.each(["telegram", "discord", "native"])(
    "keeps a blocked Core in sight in %s and leaves out the rest",
    (host) => {
      document.head.append(styles);
      document.documentElement.dataset.host = host;

      for (const tone of ["loading", "ready"] as const) {
        const { unmount } = show(tone);
        expect(screen.getByText(labels[tone])).not.toBeVisible();
        unmount();
      }

      show("blocked");
      expect(screen.getByText(labels.blocked)).toBeVisible();
      expect(screen.getByText("What the runtime has to say.")).toBeVisible();
      expect(
        screen.getByRole("contentinfo", { hidden: true }),
      ).not.toBeVisible();
    },
  );
});
