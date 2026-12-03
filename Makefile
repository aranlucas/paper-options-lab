.PHONY: dev

PYTHON ?= .venv/bin/python

dev:
	web/node_modules/.bin/portless run --name paper-options-lab $(PYTHON) -m options_lab serve

.PHONY: ci ci-checks ci-python-deps ci-web-deps ci-browser-install \
	ci-python ci-fixture ci-provider ci-lint ci-web-test ci-format ci-typecheck ci-build \
	ci-prove-timestamp ci-prove-browser ci-browser ci-e2e

REGRESSION_BASE := 4fc831c6d9e9aac5fb2d2916d1ff691997f273d7
WEB_NPM := npm --prefix web
WEB_BUILD := $(WEB_NPM) run build
PLAYWRIGHT_SYSTEM_DEPS ?=

ci:
	$(MAKE) ci-prove-timestamp
	$(MAKE) -k ci-checks
	$(MAKE) ci-prove-browser
	$(MAKE) ci-build
	$(MAKE) ci-browser
	$(MAKE) ci-e2e

ci-checks: ci-python ci-fixture ci-provider ci-lint ci-web-test ci-format ci-typecheck ci-build

ci-python-deps:
	$(PYTHON) -m pip install --only-binary=:all: -r requirements.txt

ci-web-deps:
	$(WEB_NPM) ci --ignore-scripts --no-audit --no-fund

ci-browser-install:
	$(WEB_NPM) exec -- playwright-core install $(PLAYWRIGHT_SYSTEM_DEPS) --only-shell chromium

ci-python:
	$(PYTHON) -m unittest discover -s test -v

ci-fixture:
	$(PYTHON) -m options_lab validate --input fixtures/rally.json

ci-provider:
	@set -eu; \
	converted=$$(mktemp); \
	trap 'rm -f "$$converted"' EXIT; \
	$(PYTHON) -m options_lab import-marketdata --input fixtures/providers/marketdata-historical.json --metadata fixtures/providers/marketdata-historical.meta.json > "$$converted"; \
	$(PYTHON) -m options_lab validate --input "$$converted"; \
	$(PYTHON) -m options_lab audit-marketdata --input fixtures/providers/marketdata-historical.json --metadata fixtures/providers/marketdata-historical.meta.json

ci-lint:
	$(WEB_NPM) run lint

ci-web-test:
	BROWSER_TEST= $(WEB_NPM) test

ci-format:
	$(WEB_NPM) run format:check

ci-typecheck:
	$(WEB_NPM) run check

ci-build:
	$(WEB_BUILD)

ci-prove-timestamp:
	@set -eu; \
	scratch=$$(mktemp -d); \
	cp -p options_lab/schema.py "$$scratch/schema.py"; \
	trap 'cp -p "$$scratch/schema.py" options_lab/schema.py; rm -rf "$$scratch"' EXIT; \
	git show $(REGRESSION_BASE):options_lab/schema.py > options_lab/schema.py; \
	if $(PYTHON) -m unittest discover -s test -p test_engine.py -k test_timestamp_utc_range_rejected_as_input_error > "$$scratch/baseline.log" 2>&1; then \
		cat "$$scratch/baseline.log"; \
		echo "Baseline unexpectedly passed"; \
		exit 1; \
	fi; \
	cat "$$scratch/baseline.log"; \
	grep 'OverflowError' "$$scratch/baseline.log"

# The server prints its address after binding. A closed pipe fails the recipe before any tests run.
define start-dashboard
	mkfifo "$$scratch/ready"; \
	$(PYTHON) -m options_lab serve --port 8792 > "$$scratch/ready" & \
	dashboard_pid=$$!; \
	IFS= read -r address < "$$scratch/ready"; \
	printf '%s\n' "$$address"
endef

define stop-dashboard
	if [ -n "$$dashboard_pid" ]; then \
		kill "$$dashboard_pid" 2>/dev/null || :; \
		wait "$$dashboard_pid" 2>/dev/null || :; \
	fi
endef

ci-prove-browser:
	@set -eu; \
	scratch=$$(mktemp -d); \
	dashboard_pid=; \
	cp -p web/src/app.tsx "$$scratch/app.tsx"; \
	trap '$(stop-dashboard); cp -p "$$scratch/app.tsx" web/src/app.tsx; rm -rf "$$scratch"' EXIT; \
	git show $(REGRESSION_BASE):web/src/app.tsx > web/src/app.tsx; \
	$(WEB_BUILD); \
	$(start-dashboard); \
	if BROWSER_TEST=1 $(WEB_NPM) test > "$$scratch/baseline-browser.log" 2>&1; then \
		cat "$$scratch/baseline-browser.log"; \
		echo "Baseline unexpectedly passed"; \
		exit 1; \
	fi; \
	cat "$$scratch/baseline-browser.log"; \
	grep -F 'expected false to be true' "$$scratch/baseline-browser.log"

ci-browser: DASHBOARD_TEST = BROWSER_TEST=1 $(WEB_NPM) test
ci-e2e: DASHBOARD_TEST = cd web && E2E_TELEMETRY_DISABLED=1 npx --no-install e2e run --reporter list,junit
ci-browser ci-e2e:
	@set -eu; \
	scratch=$$(mktemp -d); \
	dashboard_pid=; \
	trap '$(stop-dashboard); rm -rf "$$scratch"' EXIT; \
	$(start-dashboard); \
	$(DASHBOARD_TEST)
