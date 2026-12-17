// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { useEffect, useRef, useState } from "react";
import type {
  CoreInventoryAnswer,
  CoreInventoryCommand,
  SubscriptionStatusPort,
  CourierPlan,
} from "@nilx-one/application";
import { useLocalization } from "../../shell/localization";
import { DockWindow } from "../../shell/dock-window";
import { marketPointTitle } from "./market-points";
import "./market-dock.css";

export interface EmbeddedMarketProduct {
  readonly id: string;
  readonly name: string;
  readonly price: string | null;
}

export interface PaidSpecialItem {
  readonly order_id: string;
  readonly sku: string;
  readonly state: "paid" | "in_transit" | "stored";
  readonly slot_x: number | null;
  readonly slot_y: number | null;
}

/**
 * Core would not activate: the Bond still holds this much Special, running or
 * paused behind Exclusive. Nothing changed. Activating again with
 * `confirm: true` adds the item's term to the end of it.
 */
export class SpecialStillRunning extends Error {
  constructor(readonly remainingMs: number) {
    super("Special is still running");
    this.name = "SpecialStillRunning";
  }
}

/** The host supplies only the 0x1 catalog projection. It owns the transport. */
export interface EmbeddedMarketCatalogPort {
  items?(): Promise<readonly PaidSpecialItem[]>;
  changeItem?(
    id: string,
    command:
      | { op: "activate"; confirm?: true }
      | {
          op: "deliver";
          carry: string;
          things: readonly { id: string; x: number; y: number }[];
        },
  ): Promise<void>;
  inventoryCommand?(
    state: string,
    command: CoreInventoryCommand,
  ): Promise<CoreInventoryAnswer>;
  subscriptions?: SubscriptionStatusPort;
  load(locale: string): Promise<readonly EmbeddedMarketProduct[]>;
  beginVisit?(input: {
    point: string;
    pickupOrderId?: string;
    avaia: { longitude: number; latitude: number };
    /** Present only when an actual xPing flight is the visit's origin. */
    plan?: CourierPlan;
    /** Abort a stale handoff if the selected arrival changes. */
    signal?: AbortSignal;
  }): Promise<void>;
  /**
   * The 0x1 side of a return from Market: whether Identity confirms the order
   * named by this page's address. Undefined when the page is not a return.
   */
  confirmReturn?(): Promise<
    | {
        confirmed: boolean;
        itemId?: string;
        /** The xPing route this tab flew out on, to fly back along. */
        trip?: CourierPlan;
        /**
         * Unconfirmed, but the order may be asked about again: after each of
         * these delays while the page is open (Core's policy).
         */
        recheckMs?: readonly number[];
      }
    | undefined
  >;
}

export interface EmbeddedMarketOffer {
  readonly sku: string;
  readonly priceId: string;
  readonly amountMinor: number;
}

export interface EmbeddedMarketOrder {
  readonly id: string;
  readonly status:
    "pending" | "processing" | "fulfilled" | "rejected" | "cancelled";
  readonly rejectionCode?: string;
  readonly visitId?: string;
}

/**
 * Market's seeds checkout for this visit. The Dock picks a Special SKU and its
 * current price; Identity settles it and the order reports the outcome.
 */
type IonOffer =
  | { status: "available" | "paid" | "review" }
  | {
      status: "pending";
      orderId: string;
      instructions: string;
      network: string;
      destination: string;
      ttlSeconds: number;
      expiresAt: string;
    };

export interface EmbeddedMarketCheckoutPort {
  ion?(buy: boolean): Promise<IonOffer>;
  offers(): Promise<readonly EmbeddedMarketOffer[]>;
  order(input: {
    sku: string;
    priceId: string;
    amountMinor: number;
    idempotencyKey: string;
  }): Promise<EmbeddedMarketOrder>;
  read(id: string): Promise<EmbeddedMarketOrder>;
}

const ORDER_POLL_MS = 2_000;
// Market holds a pending authorization for 15 minutes.
const ORDER_WAIT_MS = 15 * 60_000;

const messages = {
  "uk-UA": {
    back: "До маркету",
    preview: "Розташування точки ще не підтверджено",
    loading: "Завантаження товарів…",
    failed: "Не вдалося завантажити товари.",
    retry: "Повторити",
    empty: "Товарів 0x1 наразі немає.",
    unavailable: "Ціна недоступна",
    browseOnly: "Придбання за seeds ще не підключено.",
    license: "0xda-market · ліцензія MIT",
    buy: "Купити за {amount} seeds",
    seeds: "{amount} seeds",
    placing: "Оформлюємо замовлення…",
    waiting: "Очікуємо підтвердження від 0x1…",
    purchased: "Придбано. Повертаємось до 0x1…",
    rejected: "Покупку відхилено.",
    insufficient: "Недостатньо seeds.",
    purchaseFailed: "Не вдалося оформити покупку.",
    tryAgain: "Спробувати ще раз",
  },
  "ru-RU": {
    back: "К маркету",
    preview: "Расположение точки ещё не подтверждено",
    loading: "Загрузка товаров…",
    failed: "Не удалось загрузить товары.",
    retry: "Повторить",
    empty: "Товаров 0x1 пока нет.",
    unavailable: "Цена недоступна",
    browseOnly: "Покупка за seeds ещё не подключена.",
    license: "0xda-market · лицензия MIT",
    buy: "Купить за {amount} seeds",
    seeds: "{amount} seeds",
    placing: "Оформляем заказ…",
    waiting: "Ожидаем подтверждения от 0x1…",
    purchased: "Куплено. Возвращаемся в 0x1…",
    rejected: "Покупка отклонена.",
    insufficient: "Недостаточно seeds.",
    purchaseFailed: "Не удалось оформить покупку.",
    tryAgain: "Попробовать ещё раз",
  },
  en: {
    back: "Back to market",
    preview: "Point location is not verified yet",
    loading: "Loading products…",
    failed: "Unable to load products.",
    retry: "Retry",
    empty: "No 0x1 products are available yet.",
    unavailable: "Price unavailable",
    browseOnly: "Purchases with seeds are not connected yet.",
    license: "0xda-market · MIT License",
    buy: "Buy for {amount} seeds",
    seeds: "{amount} seeds",
    placing: "Placing the order…",
    waiting: "Waiting for 0x1 to confirm…",
    purchased: "Purchased. Returning to 0x1…",
    rejected: "The purchase was declined.",
    insufficient: "Not enough seeds.",
    purchaseFailed: "Unable to complete the purchase.",
    tryAgain: "Try again",
  },
};

type CatalogState =
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "ready"; products: readonly EmbeddedMarketProduct[] };

type PurchaseState =
  | { kind: "idle" }
  | { kind: "placing" }
  | { kind: "waiting" }
  | { kind: "purchased" }
  | { kind: "rejected"; code: string | undefined }
  | { kind: "failed" };

/** Native 0x1 Dock content. No iframe, marketplace tabs or category selector. */
export function MarketDock({
  plan,
  catalog,
  checkout,
  note,
  onPurchased,
  onClose,
}: {
  plan: CourierPlan;
  catalog: EmbeddedMarketCatalogPort;
  /** Absent, the Dock only browses: no purchase is offered. */
  checkout?: EmbeddedMarketCheckoutPort;
  /** A line the host wants inside the Dock, under the point's own notice. */
  note?: string;
  /** A fulfilled order; the host takes the tab back to 0x1. */
  onPurchased?(order: EmbeddedMarketOrder): void;
  onClose(): void;
}) {
  const { resolved: locale } = useLocalization();
  const copy = messages[locale];
  const [retry, setRetry] = useState(0);
  const [state, setState] = useState<CatalogState>({ kind: "loading" });
  const [selectedId, setSelectedId] = useState<string>();
  const [ion, setIon] = useState<IonOffer>();
  useEffect(() => {
    if (ion?.status !== "pending") return;
    // Market supplies the remaining time. Device clock skew cannot prolong an offer.
    const deadline = Date.now() + ion.ttlSeconds * 1000;
    let timeout: ReturnType<typeof setTimeout>;
    const expire = () => {
      const remaining = deadline - Date.now();
      if (remaining > 0) {
        timeout = setTimeout(expire, Math.min(remaining, 2 ** 31 - 1));
      } else {
        setIon((value) => (value === ion ? { status: "review" } : value));
      }
    };
    timeout = setTimeout(expire, Math.min(ion.ttlSeconds * 1000, 2 ** 31 - 1));
    return () => clearTimeout(timeout);
  }, [ion]);
  const [ionBusy, setIonBusy] = useState(false);
  const [ionError, setIonError] = useState(false);
  const ionCopy = {
    "uk-UA": {
      benefits: "Швидкість +20% · безлімітний форсаж · без диму й поломок",
      order: "Оформити за 11.99 USDT",
      verify: "Перевірити оплату",
      paid: "Оплату підтверджено. Відкрий xPing у 0x1 і натисни «Перевірити покупку Ion».",
      review: "Не плати повторно. Перевір стан замовлення в маркеті.",
      deadline: "Сплатити до",
    },
    "ru-RU": {
      benefits: "Скорость +20% · бесконечный форсаж · без дыма и поломок",
      order: "Оформить за 11.99 USDT",
      verify: "Проверить оплату",
      paid: "Оплата подтверждена. Открой xPing в 0x1 и нажми «Проверить покупку Ion».",
      review: "Не плати повторно. Проверь заказ в маркете.",
      deadline: "Оплатить до",
    },
    en: {
      benefits: "20% faster · unlimited boost · no smoke or breakdowns",
      order: "Order for 11.99 USDT",
      verify: "Check payment",
      paid: "Payment confirmed. Open xPing in 0x1 and select Check Ion purchase.",
      review: "Do not pay again. Check the order with Market.",
      deadline: "Pay by",
    },
  }[locale];
  useEffect(() => {
    let live = true;
    void checkout
      ?.ion?.(false)
      .then((value) => {
        if (live) setIon(value);
      })
      .catch(() => {
        if (live) setIon(undefined);
      });
    return () => {
      live = false;
    };
  }, [checkout, retry]);
  const checkIon = async () => {
    if (!checkout?.ion || ionBusy) return;
    // A lost POST reply is recovered with a read, never an automatic second buy.
    const buyNow = ion?.status === "available" && !ionError;
    setIonBusy(true);
    setIonError(false);
    try {
      setIon(await checkout.ion(buyNow));
    } catch {
      setIonError(true);
    } finally {
      setIonBusy(false);
    }
  };
  const [offers, setOffers] = useState<readonly EmbeddedMarketOffer[]>([]);
  const [purchase, setPurchase] = useState<PurchaseState>({ kind: "idle" });
  // One key per chosen offer: a retry after a lost reply replays the order.
  const attempt = useRef<{ sku: string; key: string }>(undefined);

  useEffect(() => {
    if (!checkout) return;
    let live = true;
    void checkout.offers().then(
      (list) => {
        if (live) setOffers(list);
      },
      () => {
        // Without offers the Dock still browses the catalog.
        if (live) setOffers([]);
      },
    );
    return () => {
      live = false;
    };
  }, [checkout, retry]);

  useEffect(() => {
    let live = true;
    void catalog.load(locale).then(
      (products) => {
        if (live) setState({ kind: "ready", products });
      },
      () => {
        if (live) setState({ kind: "failed" });
      },
    );
    return () => {
      live = false;
    };
  }, [catalog, locale, retry]);

  const selected =
    state.kind === "ready"
      ? state.products.find((product) => product.id === selectedId)
      : undefined;
  const offer = selected && offers.find((item) => item.sku === selected.id);
  // A product sold for seeds has no fiat price in the catalog: it is priced by
  // its offer, which is what the Buy button charges.
  const priceOf = (product: EmbeddedMarketProduct) => {
    if (product.price !== null) return product.price;
    const seeds = offers.find((item) => item.sku === product.id);
    return seeds
      ? copy.seeds.replace("{amount}", String(seeds.amountMinor))
      : copy.unavailable;
  };
  // Another product is another purchase: its attempt and outcome start over.
  const select = (id: string | undefined) => {
    attempt.current = undefined;
    setPurchase({ kind: "idle" });
    setSelectedId(id);
  };

  const buy = async (chosen: EmbeddedMarketOffer) => {
    if (!checkout) return;
    if (attempt.current?.sku !== chosen.sku)
      attempt.current = { sku: chosen.sku, key: crypto.randomUUID() };
    const { key } = attempt.current;
    setPurchase({ kind: "placing" });
    try {
      let order = await checkout.order({
        sku: chosen.sku,
        priceId: chosen.priceId,
        amountMinor: chosen.amountMinor,
        idempotencyKey: key,
      });
      const deadline = Date.now() + ORDER_WAIT_MS;
      setPurchase({ kind: "waiting" });
      while (order.status === "pending" || order.status === "processing") {
        if (Date.now() > deadline) throw new Error("Order not settled");
        await new Promise((resolve) => setTimeout(resolve, ORDER_POLL_MS));
        if (attempt.current?.key !== key) return;
        order = await checkout.read(order.id);
      }
      if (attempt.current?.key !== key) return;
      // A settled order is final; another try is a new order.
      attempt.current = undefined;
      if (order.status === "fulfilled") {
        setPurchase({ kind: "purchased" });
        onPurchased?.(order);
      } else {
        setPurchase({ kind: "rejected", code: order.rejectionCode });
      }
    } catch {
      if (attempt.current?.key === key) setPurchase({ kind: "failed" });
    }
  };
  const busy = purchase.kind === "placing" || purchase.kind === "waiting";

  return (
    <section className="market-dock" aria-label="0xda-market 0x1">
      <DockWindow screen="market" depth={1}>
        <header className="market-dock__header">
          <button type="button" onClick={onClose}>
            {copy.back}
          </button>
          <strong>{marketPointTitle(plan.destination, locale)}</strong>
        </header>
        {!plan.destination.isVerified && (
          <p className="market-dock__notice">{copy.preview}</p>
        )}
        {note !== undefined && <p className="market-dock__notice">{note}</p>}
        <div className="market-dock__body">
          <h2 className="market-dock__category">0x1</h2>
          {ion && (
            <section className="market-dock__detail" aria-live="polite">
              <h3>xPing Ion · 11.99 USDT</h3>
              <p>{ionCopy.benefits}</p>
              {ion.status === "pending" && !ionError && (
                <p>
                  {ion.instructions}
                  <br />
                  USDT · {ion.network}
                  <br />
                  <code style={{ overflowWrap: "anywhere" }}>
                    {ion.destination}
                  </code>
                  <br />
                  Memo ·{" "}
                  <code style={{ overflowWrap: "anywhere" }}>
                    {ion.orderId}
                  </code>
                  <br />
                  {ionCopy.deadline}{" "}
                  {new Date(ion.expiresAt).toLocaleString(locale)}
                </p>
              )}
              {ion.status === "paid" ? (
                <p>{ionCopy.paid}</p>
              ) : (
                <button
                  type="button"
                  className="market-dock__buy"
                  disabled={busy || ionBusy}
                  onClick={() => void checkIon()}
                >
                  {ionBusy
                    ? copy.placing
                    : ion.status === "available" && !ionError
                      ? ionCopy.order
                      : ionCopy.verify}
                </button>
              )}
              {(ionError || ion.status === "review") && (
                <p role="alert">{ionCopy.review}</p>
              )}
            </section>
          )}
          {state.kind === "loading" && <p role="status">{copy.loading}</p>}
          {state.kind === "failed" && (
            <div role="alert">
              <p>{copy.failed}</p>
              <button
                type="button"
                onClick={() => {
                  setState({ kind: "loading" });
                  select(undefined);
                  setRetry((value) => value + 1);
                }}
              >
                {copy.retry}
              </button>
            </div>
          )}
          {state.kind === "ready" && state.products.length === 0 && !ion && (
            <p role="status">{copy.empty}</p>
          )}
          {state.kind === "ready" && state.products.length > 0 && (
            <div className="market-dock__products">
              {state.products.map((product) => (
                <button
                  type="button"
                  className="market-dock__product"
                  key={product.id}
                  aria-pressed={selectedId === product.id}
                  onClick={() =>
                    select(selectedId === product.id ? undefined : product.id)
                  }
                >
                  <strong>{product.name}</strong>
                  <span>{priceOf(product)}</span>
                </button>
              ))}
            </div>
          )}
          {selected && (
            <section className="market-dock__detail" aria-live="polite">
              <h3>{selected.name}</h3>
              <p>{priceOf(selected)}</p>
              {offer ? (
                <>
                  {purchase.kind !== "purchased" && (
                    <button
                      type="button"
                      className="market-dock__buy"
                      disabled={busy}
                      onClick={() => void buy(offer)}
                    >
                      {purchase.kind === "failed" ||
                      purchase.kind === "rejected"
                        ? copy.tryAgain
                        : copy.buy.replace(
                            "{amount}",
                            String(offer.amountMinor),
                          )}
                    </button>
                  )}
                  {purchase.kind !== "idle" && (
                    <p
                      role={
                        purchase.kind === "failed" ||
                        purchase.kind === "rejected"
                          ? "alert"
                          : "status"
                      }
                    >
                      {purchase.kind === "placing"
                        ? copy.placing
                        : purchase.kind === "waiting"
                          ? copy.waiting
                          : purchase.kind === "purchased"
                            ? copy.purchased
                            : purchase.kind === "rejected"
                              ? purchase.code === "insufficient_seeds"
                                ? copy.insufficient
                                : copy.rejected
                              : copy.purchaseFailed}
                    </p>
                  )}
                </>
              ) : (
                <p>{copy.browseOnly}</p>
              )}
            </section>
          )}
          <a
            className="market-dock__license"
            href="/market-license.txt"
            target="_blank"
            rel="noopener noreferrer"
          >
            {copy.license}
          </a>
        </div>
      </DockWindow>
    </section>
  );
}
