import { test } from "node:test";
import assert from "node:assert/strict";
import { audit, normalizePurchase, toNumber } from "../src/audit.js";

const good = (id, value = 50, extra = {}) => ({
  event: "purchase",
  ecommerce: { transaction_id: id, value, currency: "USD", items: [{ item_id: "a", price: 25, quantity: 2 }], ...extra },
});
const ids = (r) => r.findings.map((f) => f.id);

test("clean purchase has no findings", () => {
  const r = audit([good("T1")]);
  assert.equal(r.purchases, 1);
  assert.deepEqual(r.findings, []);
  assert.equal(r.ok, true);
});

test("ignores non-purchase events", () => {
  const r = audit([{ event: "page_view" }, { event: "add_to_cart", ecommerce: { value: 5 } }, "x", null, 7]);
  assert.equal(r.purchases, 0);
  assert.equal(r.ok, true);
});

test("detects a duplicate transaction_id and points at the first one", () => {
  const r = audit([good("T1"), { event: "page_view" }, good("T1")]);
  assert.deepEqual(ids(r), ["duplicate_purchase"]);
  assert.equal(r.findings[0].index, 2);
  assert.match(r.findings[0].message, /event #0/);
  assert.equal(r.ok, false);
});

test("missing transaction_id", () => {
  assert.deepEqual(ids(audit([good(undefined)])), ["missing_transaction_id"]);
  assert.deepEqual(ids(audit([good("")])), ["missing_transaction_id"]);
});

test("value as a formatted string is flagged", () => {
  assert.deepEqual(ids(audit([good("T1", "1,200.00", { items: undefined })])), ["value_not_numeric"]);
  assert.deepEqual(ids(audit([good("T1", "1.200,00", { items: undefined })])), ["value_not_numeric"]);
});

test("plain numeric string is accepted", () => {
  assert.deepEqual(audit([good("T1", "50.00")]).findings, []);
});

test("missing currency", () => {
  assert.deepEqual(ids(audit([good("T1", 50, { currency: undefined })])), ["missing_currency"]);
});

test("lowercase currency is a warning only", () => {
  const r = audit([good("T1", 50, { currency: "usd" })]);
  assert.deepEqual(ids(r), ["bad_currency"]);
  assert.equal(r.ok, true);
});

test("value that does not match the items is a warning", () => {
  const r = audit([good("T1", 80)]);
  assert.deepEqual(ids(r), ["value_mismatch"]);
  assert.equal(r.ok, true);
});

test("value may include shipping and/or tax", () => {
  assert.deepEqual(audit([good("T1", 60, { shipping: 10 })]).findings, []);
  assert.deepEqual(audit([good("T1", 54, { tax: 4 })]).findings, []);
  assert.deepEqual(audit([good("T1", 64, { tax: 4, shipping: 10 })]).findings, []);
});

test("tolerance is respected", () => {
  assert.deepEqual(ids(audit([good("T1", 50.2)])), ["value_mismatch"]);
  assert.deepEqual(audit([good("T1", 50.2)], { tolerance: 0.5 }).findings, []);
});

test("does not guess when item prices are not numeric", () => {
  const r = audit([good("T1", 99, { items: [{ price: "n/a", quantity: 1 }] })]);
  assert.deepEqual(r.findings, []);
});

test("zero value warns", () => {
  assert.ok(ids(audit([good("T1", 0, { items: undefined })])).includes("non_positive_value"));
});

test("normalizes flat, gtag-array and Universal Analytics shapes", () => {
  assert.equal(normalizePurchase({ event: "purchase", transaction_id: "F1", value: 5, currency: "USD" }).transaction_id, "F1");
  assert.equal(normalizePurchase(["event", "purchase", { transaction_id: "G1", value: 5 }]).transaction_id, "G1");
  const ua = normalizePurchase({ ecommerce: { currencyCode: "USD", purchase: { actionField: { id: "U1", revenue: "30.00" }, products: [{ price: "15", quantity: "2" }] } } });
  assert.equal(ua.transaction_id, "U1");
  assert.equal(ua.value, "30.00");
  assert.deepEqual(audit([{ ecommerce: { currencyCode: "USD", purchase: { actionField: { id: "U1", revenue: "30.00" }, products: [{ price: "15", quantity: "2" }] } } }]).findings, []);
});

test("arguments-like object from gtag() is handled", () => {
  function g() { return arguments; }
  assert.equal(normalizePurchase(g("event", "purchase", { transaction_id: "A1" })).transaction_id, "A1");
});

test("toNumber is strict", () => {
  assert.equal(toNumber(12.5), 12.5);
  assert.equal(toNumber("12.50"), 12.5);
  assert.ok(Number.isNaN(toNumber("12,50")));
  assert.ok(Number.isNaN(toNumber("")));
  assert.ok(Number.isNaN(toNumber(Infinity)));
  assert.ok(Number.isNaN(toNumber(null)));
});
