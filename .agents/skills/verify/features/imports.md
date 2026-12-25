# Importing data

A user can load an option chain as JSON, in the dashboard or on the command line. Saved MarketData exports are converted offline, and can only be looked at: they never open a position.

## Sub-features

- `Import chain JSON` in the dashboard
- `validate --input`
- `import-marketdata` and `audit-marketdata`, without network
- Rejection of data that is broken or cannot be priced

## How to get to it (user POV)

Press `Import chain JSON` in the dashboard, or pass `--input` on the command line.

## Driving it with playwright-cli and the CLI

Preconditions: Doctor has passed and the helpers are pasted.

1. Import a file in the dashboard. It is the selloff scenario, so expect its ledger and `Imported ·` as the selected dataset.

   ```sh
   v_import() { v_do click "getByRole('button', { name: 'Import chain JSON' })"; v_do upload "$1"; v_look; }
   (cd "${CHECKED:?run Doctor first}" && cp fixtures/selloff.json "$EVIDENCE/selloff.json")
   v_do goto "$URL/"; v_import "$EVIDENCE/selloff.json"
   v_pw --raw eval '() => document.querySelector("select").selectedOptions[0].text'
   ```

2. Convert a saved export, and import the result. The CLI accepts it. The dashboard shows `observation only data`, 0 eligible and no `opened`.

   ```sh
   M=fixtures/providers/marketdata-historical
   v_ready && v_lab import-marketdata --input $M.json --metadata $M.meta.json > "$EVIDENCE/converted.json"
   v_ready && v_exit v_lab validate --input "$EVIDENCE/converted.json"
   v_import "$EVIDENCE/converted.json"
   v_lab audit-marketdata --input $M.json --metadata $M.meta.json | jq -c '[.fills_created, .iv_inversion]'
   ```

3. Break it: import a file that is not JSON. Expect `Input rejected` and no ledger. Validate one with a repeated key: expect `duplicate JSON key` and `exit 2`. Then choose another scenario: it works again.

   ```sh
   (cd "${CHECKED:?run Doctor first}" && echo 'not json' > "$EVIDENCE/broken.json" && sed '1s/{/{"schema_version": 1,/' fixtures/rally.json > "$EVIDENCE/repeated.json")
   v_import "$EVIDENCE/broken.json"
   v_exit v_lab validate --input "$EVIDENCE/repeated.json"
   v_dataset flat
   ```

4. Break it: contracts that expire in the year 9990, with a policy that allows them. No model can price that. Expect `outside the pricing model's range` and `exit 2`, then the same reason with `400`.

   ```sh
   (cd "${CHECKED:?run Doctor first}" && echo '{"max_dte": 10000000}' > "$RUN/far-policy.json" && jq '.events = [] | .settlements = [] | .snapshots[] |= (.rate = 0.5 | .dividend_yield = 0.5 | .contracts[] |= (.expires_at = "9990-01-01T00:00:00Z" | .last_trade_at = .expires_at))' fixtures/rally.json > "$RUN/far.json" && jq '{dataset: ., at: "2026-10-02T14:00:00Z", quantity: 1, policy: {max_dte: 10000000}}' "$RUN/far.json" > "$RUN/far-request.json")
   v_exit v_lab compare --input "$RUN/far.json" --policy "$RUN/far-policy.json"
   v_ready && curl -s -w ' %{http_code}\n' -H 'Content-Type: application/json' --data-binary @"$RUN/far-request.json" "$URL/api/analyze"
   ```

## Gotchas

- Use the files in `fixtures/` only. Never import real account data.
- Choosing the scenario that is already selected does nothing. Step 3 chooses another one.
