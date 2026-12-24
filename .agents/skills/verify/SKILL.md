---
name: verify
description: Verify Paper Options Lab by serving the real dashboard on a spare loopback port, driving it in a headless browser, and attacking its CLI and /api/analyze. Use before shipping a change to pricing, replay, the policy limits, imports, the server or the dashboard; skip for docs-only or test-only changes.
---

# Verify Paper Options Lab

`make -j2 ci` covers the suites, but it rewrites the tracked screenshots in `output/playwright/`. This drives the running app instead and leaves them alone. All data is synthetic and nothing leaves the machine. Run everything from the repository root in one shell.

## Launch

Needs Python 3.11+, Node 24+ and port 4531 free.

```sh
OUT=$(mktemp -d); echo "evidence: $OUT"
[ -x .venv/bin/python ] || python3 -m venv .venv
.venv/bin/python -m pip install -q --only-binary=:all: -r requirements.txt
make ci-web-deps ci-build > "$OUT/build.log" 2>&1 || tail -20 "$OUT/build.log"
env -u PORTLESS_URL .venv/bin/python -m options_lab serve --port 4531 > "$OUT/server.log" 2>&1 & SERVER=$!
curl -s --retry 20 --retry-delay 1 --retry-connrefused http://127.0.0.1:4531/api/health; echo
kill -0 $SERVER || cat "$OUT/server.log"
lab() { .venv/bin/python -m options_lab "$@"; }
pw() { (cd "$OUT" && npx -y @playwright/cli@latest -s=options-lab "$@"); }
```

Ready when health returns `"status": "ok"` and `$SERVER` is still alive. If the port was taken, health may answer from someone else's server.

## Drive

1. Risk limit in the dashboard. Expect `6 eligible`, then `0 eligible` with `position risk limit` in the ledger and no `opened`, then `6 eligible` again.

   ```sh
   counts() { pw --raw eval "() => document.body.innerText.match(/\d+ eligible/)?.[0] + ' | ' + document.querySelector('.ledger tbody')?.innerText.replace(/\s+/g, ' ')"; }
   limit() { pw fill "getByLabel('Max loss / position (\$)')" "$1" > /dev/null; pw click "getByRole('button', { name: 'Compare & replay' })" > /dev/null; }
   pw open http://127.0.0.1:4531 > /dev/null; counts
   limit 50; counts
   limit 500; counts
   pw screenshot --filename="$OUT/dashboard.png" --full-page > /dev/null
   ```

   Open `$OUT/dashboard.png` and look at the payoff chart, spread table and ledger.

2. Bad market data must fail closed. Expect `0 eligible` with `stale quote`, then the held position with `Equity is unreported`.

   ```sh
   pw select "getByLabel('Dataset', { exact: true })" stale > /dev/null; counts
   pw select "getByLabel('Dataset', { exact: true })" pending > /dev/null
   pw --raw eval "() => document.querySelector('.provenance').innerText"
   pw console error
   ```

3. The CLI and the dashboard share one engine, so they must agree. Expect `6`, then three `PAPER_OPENED` and nothing later, then the full ledger with three settlements, then exit 2 twice.

   ```sh
   lab compare --scenario rally | jq '[.candidates[] | select(.eligible)] | length'
   lab replay --scenario rally --through 2026-10-02T14:00:03Z | jq -c '[.ledger[].action]'
   lab replay --scenario rally | jq -c '[.ledger[].action]'
   echo '{"schema_version":1,"snapshots":[]}' > "$OUT/bad.json"
   lab validate --input "$OUT/bad.json"; echo "exit $?"
   lab compare --input fixtures/rally.json --at 2026-10-02T14:00:00; echo "exit $?"
   ```

4. The server only answers its own origin. Expect `403 403 415 413 400 404`.

   ```sh
   api() { curl -s -o "$OUT/reply.json" -w '%{http_code} ' "$@"; }
   api -H 'Host: evil.example' http://127.0.0.1:4531/api/health
   api -H 'Origin: http://evil.example' -d '{}' http://127.0.0.1:4531/api/analyze
   api -d '{}' http://127.0.0.1:4531/api/analyze
   head -c 2097153 /dev/zero | api -H 'Content-Type: application/json' -H 'Expect:' --data-binary @- http://127.0.0.1:4531/api/analyze
   api -H 'Content-Type: application/json' -d '{"dataset":{},"at":"x","quantity":1,"policy":{}}' http://127.0.0.1:4531/api/analyze
   api --path-as-is http://127.0.0.1:4531/../../requirements.txt; echo
   ```

5. Now aim at your change. Useful edges: a quantity of 0 or 1.5, a negative fee, a crossed bid/ask, a leg with no quote (`--scenario missing`), and an event exactly at the `--through` instant. For a payoff or Greeks change, compare one number with a hand calculation.

## Clean up

```sh
pw close; kill $SERVER
```

## Report

Give each command, its output and the screenshot path. If the build or server failed, quote `$OUT/build.log` or `$OUT/server.log`. `make dev` (Portless, may ask for sudo) is not covered here.
