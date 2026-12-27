# Paper Options Lab

A local options risk workbench: compare defined-risk call/put debit spreads, inspect payoff and QuantLib Greeks, and replay local paper events with auditable rejection reasons.

**Paper only. No broker connectivity, account data, credentials, external inference, order submission, or live execution code.** The included scenarios are synthetic, not historical investment performance. No data subscription or deployment is required.

![Green and yellow paper strips trace payoff curves across a blue drafting mat.](docs/images/cover.jpg)

## Run locally

Python 3.11+, Node 24+ (the development version is in [.node-version](.node-version)), and an official QuantLib wheel for your platform. Python dependencies are pinned in [requirements.txt](requirements.txt); no C++ compilation is needed.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install --only-binary=:all: -r requirements.txt
npm --prefix web ci
npm --prefix web run build
make dev
```

Open the URL printed by the server, normally <https://paper-options-lab.localhost>. The first run may ask for `sudo` so [Portless](https://github.com/vercel-labs/portless) can bind port 443 and trust a local certificate. Rebuild the dashboard after frontend edits.

To use plain loopback without Portless, run `.venv/bin/python -m options_lab serve --port 8792` and open <http://127.0.0.1:8792>.

## CLI and imports

```sh
.venv/bin/python -m options_lab compare --scenario rally
.venv/bin/python -m options_lab replay --scenario pending
.venv/bin/python -m options_lab replay --scenario rally --through 2026-10-02T14:00:03Z
.venv/bin/python -m options_lab validate --input fixtures/rally.json
.venv/bin/python -m options_lab compare --input fixtures/rally.json --at 2026-10-02T14:00:00Z
```

Always specify `--at` for imported data; it defaults to the synthetic fixture's entry instant. Replay processes future scenario events too unless `--through` sets a cutoff. `--policy path.json` supplies a subset of the fields in [`Policy`](options_lab/engine.py).

Use [`fixtures/rally.json`](fixtures/rally.json) as the example for dashboard JSON imports. `import-marketdata --input <export> --metadata <manifest>` converts saved MarketData-shaped exports offline (see the example pairs in [`fixtures/providers/`](fixtures/providers)), and its output is always observation-only. Feed labels, provenance and usage rights are not verified. Do not include credentials or financial account data.

Paper events are plans, not recommendations. Eligible means only that a pair passed deterministic filters; it does not predict profitability or assure real fills. The model cannot represent equity-option assignment or stock delivery. Read the [research and modeling limits](docs/research.md) before interpreting results.

## Development checks

Run the full CI checks with Python 3.14, Node 26, and port 8792 free.

```sh
python3.14 -m venv .venv
make ci-python-deps ci-web-deps
make ci-browser-install   # fresh Ubuntu: add PLAYWRIGHT_SYSTEM_DEPS=--with-deps
make -j2 ci
```

For the Git hooks, install hk 2.15 and run `hk install`.
