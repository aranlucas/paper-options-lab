# Risk limits in the dashboard

The dashboard compares call and put spreads against a risk budget, and replays paper events into a local ledger. A limit that is exceeded blocks the position and says why.

## Sub-features

- Risk budget and `Compare & replay`
- Spread table and detail, with payoff and Greeks
- Paper ledger with totals
- Scenarios with stale, missing or pending data

## How to get to it (user POV)

Run `make dev` and open the printed address. The Rally scenario is already loaded.

## Driving it with playwright-cli

Preconditions: Doctor has passed and the helpers are pasted.

1. Read the first page. Expect `6 eligible`, three `opened`, one `rejected: position count limit`, three `settled` and one `observed`, with 0 open positions.

   ```sh
   v_do goto "$URL/"; v_look
   ```

2. Lower the limit to 50, then restore it. Expect `0 eligible` with `position risk limit` four times, no `opened` and $10,000.00 of cash, then the result of step 1 again.

   ```sh
   v_limit 50; v_limit 500
   ```

3. Change an input without comparing. Expect `Inputs changed` and no ledger: an old result may not stay next to new limits.

   ```sh
   v_do fill "getByLabel('Screen quantity')" 2; v_look
   v_do click "getByRole('button', { name: 'Compare & replay' })"; v_look
   ```

4. Pick one spread and take a screenshot. `Reserved maximum loss` is debit plus twice the fees: `$200.07`. Open `dashboard.png` and look at the payoff chart, the table and the ledger.

   ```sh
   v_do fill "getByLabel('Screen quantity')" 1; v_limit 500 > /dev/null
   v_do click "getByRole('button', { name: /^Call 100 \/ 105/ })"
   v_pw --raw eval '() => document.querySelector(".inspector").innerText.split("\n").slice(0, 9).join(" ")'
   v_do screenshot --filename=dashboard.png --full-page
   ```

5. Break it: stale quotes, missing bids, then a missing settlement. Expect `0 eligible` twice with `stale quote` and `missing quote`. The last one keeps 3 open positions, and says that equity is unreported.

   ```sh
   v_dataset stale; v_dataset missing; v_dataset pending
   v_pw --raw eval '() => document.querySelector(".provenance").innerText'
   v_dataset rally > /dev/null; v_pw console error
   ```

## Gotchas

- `Screen quantity` changes the spread table only. The ledger replays the quantities in the dataset.
- `make ci` rewrites `output/playwright/*.png`. This file does not.
