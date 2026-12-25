# Feature map

| Feature | File |
| --- | --- |
| Risk limits in the dashboard | [dashboard.md](dashboard.md) |
| Compare and replay on the command line | [command-line.md](command-line.md) |
| Importing data | [imports.md](imports.md) |
| Local API boundary | [api-boundary.md](api-boundary.md) |

## Baseline preconditions

Run Launch and Doctor from [SKILL.md](../SKILL.md) in the same shell, and see `browser shows it`. The files do not depend on each other.

## Helpers

Run this once, in the same shell.

```sh
v_ready() { [ -n "$CHECKED" ] || { echo "STOP: Doctor has not passed" >&2; return 97; }; }
v_lab() { v_ready && v_iso "$COPY/.venv/bin/python" -m options_lab "$@"; }
v_exit() { local code; "$@"; code=$?; echo "exit $code"; }
v_pw() { v_ready && v_browser "$@"; }
v_do() { local out; out=$(v_pw --raw "$@") || { echo "FAILED: $*"; echo "$out"; return 1; }; }
v_look() { v_pw --raw eval 'async () => { const text = s => document.querySelector(s)?.innerText.replace(/\s+/g, " "); for (let i = 0; i < 100 && /Computing/.test(text(".risk-controls .primary")); i++) await new Promise(r => setTimeout(r, 100)); const events = [...document.querySelectorAll(".ledger tbody tr")].map(r => r.cells[1].innerText + (r.querySelector(".negative")?.innerText ? ": " + r.querySelector(".negative").innerText : "")); return [text(".counts"), "alert: " + (text("[role=alert]") ?? "none"), ...events, text(".ledger-stats")].join(" | "); }'; }
v_limit() { v_do fill "getByLabel('Max loss / position (\$)')" "$1"; v_do click "getByRole('button', { name: 'Compare & replay' })"; v_look; }
v_dataset() { v_do select "getByLabel('Dataset', { exact: true })" "$1"; v_look; }
```

- `v_look` waits for the calculation, then prints the counts, the alert, each ledger event and the totals.
- `v_lab` runs the CLI of the copy, in the copy. Write files to `$RUN` or `$EVIDENCE`.
- Any `FAILED:` or `STOP:` line is a finding.

## Proof rules

- The page and the command line share one engine. If they disagree, one of them is wrong.
- Data that is missing or stale must block a position. A number in its place is a bug.
- No step may show an order, a broker, an account or a key.
