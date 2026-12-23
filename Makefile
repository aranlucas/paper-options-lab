.PHONY: dev

PYTHON ?= .venv/bin/python

dev:
	web/node_modules/.bin/portless run --name paper-options-lab $(PYTHON) -m options_lab serve

.PHONY: ci ci-checks ci-python-deps ci-web-deps ci-browser-install \
	ci-python ci-fixture ci-provider ci-lint ci-web-test ci-format ci-typecheck ci-build \
	ci-browser ci-e2e

WEB_NPM := npm --prefix web
WEB_BUILD := $(WEB_NPM) run build
PLAYWRIGHT_SYSTEM_DEPS ?=

ci:
	$(MAKE) -k ci-checks
	$(MAKE) ci-browser
	$(MAKE) ci-e2e

ci-checks: ci-python ci-fixture ci-provider ci-lint ci-web-test ci-format ci-typecheck ci-build

ci-python-deps:
	$(PYTHON) -m pip install --only-binary=:all: -r requirements.txt

ci-web-deps:
	$(WEB_NPM) ci --ignore-scripts --no-audit --no-fund

ci-browser-install:
	$(WEB_NPM) exec -- playwright-core install $(PLAYWRIGHT_SYSTEM_DEPS) --only-shell chromium
	node web/node_modules/@e2e-dev/web/node_modules/playwright-core/cli.js install $(PLAYWRIGHT_SYSTEM_DEPS) --only-shell chromium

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

ci-browser: DASHBOARD_TEST = BROWSER_TEST=1 $(WEB_NPM) test -- browser.test.ts
ci-e2e: DASHBOARD_TEST = cd web && E2E_TELEMETRY_DISABLED=1 npx --no-install e2e run --reporter list,junit
ci-browser ci-e2e:
	@set -eu; \
	scratch=$$(mktemp -d); \
	dashboard_pid=; \
	trap '$(stop-dashboard); rm -rf "$$scratch"' EXIT; \
	$(start-dashboard); \
	$(DASHBOARD_TEST)
