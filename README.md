# purchase-audit

Find duplicate, missing and wrongly valued `purchase` events in a GA4 / GTM
dataLayer export. Zero dependencies. Runs in Node (CLI + library) and in the
browser.

Wrong purchase tracking is quiet: revenue in GA4 or Google Ads drifts away
from the store's real revenue and nobody notices until a budget decision is
made on the wrong number. This checks the events themselves.

## What it checks

| Rule | Level | Meaning |
| --- | --- | --- |
| `duplicate_purchase` | error | the same `transaction_id` was sent more than once |
| `missing_transaction_id` | error | no `transaction_id`, so GA4 cannot de-duplicate |
| `missing_value` | error | no `value` on a purchase |
| `value_not_numeric` | error | `value` is something like `"1,200.00"` or `"1.200,00"` |
| `missing_currency` | error | `value` set but `currency` missing |
| `bad_currency` | warn | currency is not a 3-letter uppercase code |
| `non_positive_value` | warn | value is 0 or negative |
| `value_mismatch` | warn | `value` differs from the items (price x quantity), with or without shipping and tax |

It does not guess: if item prices are not numeric it skips the value check.

Accepted shapes: GA4 dataLayer (`{ event: "purchase", ecommerce: {...} }`),
flat parameters, `gtag("event", "purchase", {...})` calls, and Universal
Analytics `ecommerce.purchase.actionField`.

## CLI

```bash
npx @abdullahisactive/purchase-audit events.json
```

```
4 purchase event(s) checked.
ERROR  #2  duplicate_purchase: transaction_id 1001 was already sent at event #1. Counting it twice inflates revenue.
ERROR  #3  value_not_numeric: value "1,200.00" is not a plain number ...
ERROR  #4  missing_currency: value is set but currency is missing, so GA4 may not report revenue for it.
warn   #4  value_mismatch: value 80 does not match the items (price x quantity = 50), with or without shipping 0 and tax 0.
```

Exit code is `1` when any error is found, so it can gate a CI job. `--json`
prints machine-readable output; `--tolerance 0.5` loosens the value check.

Get the input in a browser console with `copy(JSON.stringify(window.dataLayer))`.

## Library

```js
import { audit } from "@abdullahisactive/purchase-audit";

const { purchases, findings, ok } = audit(window.dataLayer);
```

## Related

- `datalayer-inspector`: a browser extension that records the dataLayer as you
  browse and runs this audit on it.
- `purchase-audit-web`: paste an export into a web page and get the same report.
- `wc-analytics-guard`: a WordPress plugin that fixes the WooCommerce causes.

## Tests

```bash
npm test
```

MIT licensed.
