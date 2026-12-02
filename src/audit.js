// purchase-audit core. Pure functions, no dependencies, works in Node and in browsers.
// This file is copied verbatim into the web app and the browser extension (see scripts/sync.js).

/** @typedef {{ id: string, level: "error"|"warn", message: string, index: number, transaction_id?: string }} Finding */

const PURCHASE = "purchase";

/**
 * Turn the many shapes a purchase event can arrive in into one flat object, or null if the
 * input is not a purchase.
 * Supported shapes:
 *   GA4 dataLayer:  { event: "purchase", ecommerce: { transaction_id, value, currency, items, shipping, tax } }
 *   Flat params:    { event: "purchase", transaction_id, value, currency, items }
 *   gtag array:     ["event", "purchase", { transaction_id, value, ... }]
 *   Universal Analytics: { ecommerce: { purchase: { actionField: { id, revenue, tax, shipping }, products } } }
 */
export function normalizePurchase(raw) {
  if (!raw) return null;
  if (Array.isArray(raw) || (typeof raw === "object" && typeof raw.length === "number" && !raw.event)) {
    const a = Array.from(raw);
    if (a[0] === "event" && a[1] === PURCHASE && a[2] && typeof a[2] === "object") return pick(a[2]);
    return null;
  }
  if (typeof raw !== "object") return null;
  const ua = raw.ecommerce && raw.ecommerce.purchase && raw.ecommerce.purchase.actionField;
  if (ua) {
    return {
      transaction_id: ua.id,
      value: ua.revenue,
      tax: ua.tax,
      shipping: ua.shipping,
      coupon: ua.coupon,
      currency: raw.ecommerce.currencyCode,
      items: (raw.ecommerce.purchase.products || []).map((p) => ({ price: p.price, quantity: p.quantity })),
    };
  }
  if (raw.event === PURCHASE) return pick(raw.ecommerce && typeof raw.ecommerce === "object" ? raw.ecommerce : raw);
  return null;
}

function pick(o) {
  return { transaction_id: o.transaction_id, value: o.value, currency: o.currency, items: o.items, tax: o.tax, shipping: o.shipping, coupon: o.coupon };
}

/** A strict number: finite JS number, or a string that is a plain decimal. Anything else is NaN. */
export function toNumber(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : NaN;
  if (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v.trim())) return Number(v);
  return NaN;
}

const round2 = (n) => Math.round(n * 100) / 100;

/**
 * Audit a list of dataLayer / gtag events. Non-purchase events are ignored.
 * @param {unknown[]} events
 * @param {{ tolerance?: number }} [opts]  allowed difference in currency units between value and the item total (default 0.05)
 * @returns {{ purchases: number, findings: Finding[], ok: boolean }}
 */
export function audit(events, opts = {}) {
  const tolerance = opts.tolerance ?? 0.05;
  const findings = [];
  const seen = new Map(); // transaction_id -> first index
  let purchases = 0;

  (events || []).forEach((raw, index) => {
    const p = normalizePurchase(raw);
    if (!p) return;
    purchases += 1;
    const add = (id, level, message) => findings.push({ id, level, message, index, transaction_id: p.transaction_id });

    const tid = p.transaction_id == null || p.transaction_id === "" ? null : String(p.transaction_id);
    if (tid === null) add("missing_transaction_id", "error", "Purchase has no transaction_id, so GA4 cannot de-duplicate it.");
    else if (seen.has(tid)) add("duplicate_purchase", "error", `transaction_id ${tid} was already sent at event #${seen.get(tid)}. Counting it twice inflates revenue.`);
    else seen.set(tid, index);

    if (p.value === undefined || p.value === null || p.value === "") {
      add("missing_value", "error", "Purchase has no value.");
    } else {
      const value = toNumber(p.value);
      if (Number.isNaN(value)) add("value_not_numeric", "error", `value ${JSON.stringify(p.value)} is not a plain number (thousand separators or a comma decimal are a common cause of wrong revenue).`);
      else {
        if (value <= 0) add("non_positive_value", "warn", `value is ${value}.`);
        if (p.currency === undefined || p.currency === null || p.currency === "") add("missing_currency", "error", "value is set but currency is missing, so GA4 may not report revenue for it.");
        else if (!/^[A-Z]{3}$/.test(String(p.currency))) add("bad_currency", "warn", `currency ${JSON.stringify(p.currency)} is not a 3-letter uppercase ISO 4217 code.`);

        const itemsTotal = sumItems(p.items);
        if (itemsTotal !== null) {
          const tax = numOr0(p.tax);
          const ship = numOr0(p.shipping);
          const candidates = [itemsTotal, itemsTotal + ship, itemsTotal + tax, itemsTotal + ship + tax];
          const matches = candidates.some((c) => Math.abs(c - value) <= tolerance);
          if (!matches) {
            add(
              "value_mismatch",
              "warn",
              `value ${value} does not match the items (price x quantity = ${round2(itemsTotal)}), with or without shipping ${ship} and tax ${tax}.`,
            );
          }
        }
      }
    }
  });

  return { purchases, findings, ok: !findings.some((f) => f.level === "error") };
}

function numOr0(v) {
  const n = toNumber(v);
  return Number.isNaN(n) ? 0 : n;
}

function sumItems(items) {
  if (!Array.isArray(items) || items.length === 0) return null;
  let total = 0;
  for (const it of items) {
    const price = toNumber(it && it.price);
    const qty = it && it.quantity !== undefined ? toNumber(it.quantity) : 1;
    if (Number.isNaN(price) || Number.isNaN(qty)) return null; // cannot reason about it; do not guess
    total += price * qty;
  }
  return round2(total);
}
