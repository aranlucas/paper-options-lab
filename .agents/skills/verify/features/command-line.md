# Compare and replay on the command line

`python -m options_lab` runs the same engine without a browser, for one scenario or one file.

## Sub-features

- `compare`, `replay`, `validate` and `fixture`
- `--through` to stop a replay at one moment
- `--policy` for other limits
- One-line errors with exit 2

## How to get to it (user POV)

`.venv/bin/python -m options_lab replay --scenario rally`

## Driving it with the CLI

Preconditions: Doctor has passed and the helpers are pasted.

1. Compare and replay Rally. Expect `6`, the same number as the dashboard, then three opened, one rejected, three settled and one observed.

   ```sh
   v_lab compare --scenario rally | jq '[.candidates[] | select(.eligible)] | length'
   v_lab replay --scenario rally | jq -c '[.ledger[].action]'
   ```

2. Check one trade by hand. `expected` is the cash that the ledger's own debits, fees and credits give. Expect `true`, and `10271.99` for both: the short leg must lower the settlement.

   ```sh
   v_lab replay --scenario rally | jq -c '([.ledger[] | (.credit // 0) - (.debit // 0) - (if .action == "PAPER_OPENED" then .fees else 0 end)] | add + 10000) as $expected | {cash, $expected, same: ((.cash - $expected) | fabs < 0.005)}'
   ```

3. Stop the replay after three seconds. Expect three `PAPER_OPENED` and nothing later, with `null` equity.

   ```sh
   v_lab replay --scenario rally --through 2026-10-02T14:00:03Z | jq -c '[[.ledger[].action], .equity]'
   ```

4. Break it: allow one position only. Expect one `PAPER_OPENED`, then three `PAPER_REJECTED`.

   ```sh
   (cd "${CHECKED:?run Doctor first}" && echo '{"max_positions": 1}' > "$RUN/one.json" && echo '{"max_positon": 1}' > "$RUN/typo.json")
   v_lab replay --scenario rally --policy "$RUN/one.json" | jq -c '[.ledger[].action][:4]'
   ```

5. Break it: a misspelled limit, no quantity, a time without a zone, and a port that is not allowed. Expect one line and `exit 2` each time, never a traceback.

   ```sh
   v_exit v_lab replay --policy "$RUN/typo.json"
   v_exit v_lab compare --quantity 0
   v_exit v_lab compare --at 2026-10-02T14:00:00
   v_exit v_lab serve --port 80
   ```

## Gotchas

- `--at` defaults to the moment of the built-in scenarios. Always give it for your own data.
- For a payoff or Greeks change, also compare one number with a hand calculation.
