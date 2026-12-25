---
name: verify
description: Verify Paper Options Lab by serving the real dashboard in a private copy, driving it in a headless browser, and attacking its CLI, imports and /api/analyze. Use before shipping a change to pricing, replay, the policy limits, imports, the server or the dashboard; skip for docs-only or test-only changes.
---

# Verify Paper Options Lab

`make -j2 ci` covers the suites, but it rewrites the tracked screenshots in `output/playwright/`. This drives the running app instead. All data is synthetic: there is no broker, account or key, and none may be added. Needs uv, Node 24+, `jq`, `lsof`, Chrome and network for the installs.

Run everything from the repository root in one zsh or bash shell. Every helper starts with `v_`.

## Launch

The run installs and builds a copy of your working tree in a temporary folder, with a temporary home and an empty environment. Ignored files and `.env*` files are not copied. The checkout stays untouched, and two runs can go side by side. The dashboard runs through portless with a private proxy, like `make dev`, but over plain HTTP so that nothing asks for `sudo`.

```sh
REPO=$PWD RUN=$(mktemp -d /tmp/verify.XXXXXX) APP= URL= PROXY= CHECKED=; COPY=$RUN/app; : > "$RUN/.verify-options-lab"
EVIDENCE=${VERIFY_EVIDENCE:-$(mktemp -d)}; mkdir -p "$EVIDENCE"; EVIDENCE=$(cd "$EVIDENCE" && pwd)
v_env() { exec env -i PATH="$PATH" HOME="${RUN:?}/home" TMPDIR="$RUN/tmp" LANG=en_US.UTF-8 PORTLESS_STATE_DIR="$RUN/portless" PORTLESS_HTTPS=0 PORTLESS_SYNC_HOSTS=0 PORTLESS_PORT="$PROXY" "$@"; }
v_iso() { (cd "${COPY:?}" && v_env "$@" < /dev/null); }
v_portless() { v_iso "$COPY/web/node_modules/.bin/portless" "$@"; }
v_files() { (cd "$REPO" && comm -23 <(git -c core.quotePath=false ls-files -co --exclude-standard | sort -u) <(git -c core.quotePath=false ls-files -d | sort -u) | awk '/\.env\.(schema|example)$/ || !/(^|\/)\.env[^\/]*$/'); }
v_sums() { (cd "$1" && tr '\n' '\0' < "$RUN/files" | xargs -0 shasum 2>&1); }
v_procs() { ps -axww -o pid=,command= | awk -v run="${RUN:?}/" 'index($0, run) && !/awk -v run/ { print $1 }'; }
v_build() {
  v_iso uv venv --python 3.14 .venv && v_iso uv pip install --python .venv/bin/python --only-binary :all: -r requirements.txt &&
    v_iso make ci-web-deps ci-build && v_iso npm install --silent --prefix "$RUN/cli" @playwright/cli@0.1.27
}
v_launch() {
  [ -f "$REPO/options_lab/server.py" ] && mkdir "$RUN/home" "$RUN/tmp" "$COPY" && v_files > "$RUN/files" || return 1
  tar -C "$REPO" -cf "$RUN/copy.tar" -T "$RUN/files" && tar -xf "$RUN/copy.tar" -C "$COPY" && v_build > "$EVIDENCE/build.log" 2>&1 || { tail -20 "$EVIDENCE/build.log"; return 1; }
  PROXY=$(node -e 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})'); URL=http://verify.options-lab.localhost:$PROXY
  (cd "$COPY" && v_env "$COPY/web/node_modules/.bin/portless" run --no-worktree --name verify.options-lab "$COPY/.venv/bin/python" -m options_lab serve) > "$EVIDENCE/server.log" 2>&1 < /dev/null & APP=$!
  for i in $(seq 60); do curl -sf -o /dev/null "$URL/" && return; kill -0 $APP 2> /dev/null || break; sleep 0.5; done; tail "$EVIDENCE/server.log"; return 1
}
v_launch; echo "launch $?"; printf 'RUN=%q REPO=%q EVIDENCE=%q\n' "$RUN" "$REPO" "$EVIDENCE"
```

`launch 0` means something answers. Doctor proves that it is this build. After any other result, clean up and stop.

## Doctor

```sh
v_browser() { (cd "$EVIDENCE" && v_env "$RUN/cli/node_modules/.bin/playwright-cli" -s="${RUN##*/}" "$@" < /dev/null); }
v_checks() {
  v_files | cmp - "$RUN/files" && [ -s "$RUN/files" ] && [ "$(v_sums "$REPO")" = "$(v_sums "$COPY")" ] && echo "build is current" &&
    v_portless doctor > "$EVIDENCE/portless.txt" && [ "$(v_portless list --json | jq -r '.routes[] | "\(.hostname) \(.pid)"')" = "verify.options-lab.localhost $APP" ] && echo "proxy and route are ours" &&
    v_procs | grep -qx "$(lsof -nP -t -iTCP:"$(v_portless list --json | jq '.routes[0].port')" -sTCP:LISTEN)" && echo "server is ours" &&
    ! lsof -nP -a -p "$(v_procs | paste -sd, -)" -iTCP -sTCP:LISTEN -Fn | grep '^n' | grep -vE '^n(127\.0\.0\.1|\[::1\]):' && echo "loopback only" &&
    [ "$(curl -sf "$URL/api/health")" = '{"status": "ok", "paper_only": true, "execution": "absent"}' ] && echo "paper only" &&
    curl -sf "$URL/" | cmp - "$COPY/web/dist/index.html" && echo "page is this build" &&
    v_browser open "$URL/" > /dev/null && [ "$(v_browser --raw eval '() => location.origin + " " + document.title')" = "\"$URL Paper Options Lab\"" ] && echo "browser shows it"
}
v_doctor() { CHECKED=; : "${EVIDENCE:?run Launch first}"; v_checks > "$EVIDENCE/doctor.txt" 2>&1 && CHECKED=$COPY; cat "$EVIDENCE/doctor.txt"; [ -n "$CHECKED" ] || { echo "STOP: Doctor failed"; return 1; }; }
v_doctor
```

Expect seven lines ending in `browser shows it`. The checks stop at the first failure, and every helper refuses to run until all have passed. An edit to the checkout makes Doctor fail: clean up and launch again.

## Drive

Paste the helpers from [features/README.md](features/README.md), then run the files your change touches. Run all four for a change to the engine.

## Clean up

Works after a crash or Ctrl-C too. It stops only processes started from this run's folder. In a new shell, first paste the `RUN=` line that Launch printed.

```sh
v_procs() { ps -axww -o pid=,command= | awk -v run="${RUN:?}/" 'index($0, run) && !/awk -v run/ { print $1 }'; }
v_clean() {
  [ -f "${RUN:-/nonexistent}/.verify-options-lab" ] || { echo "nothing to clean up"; return; }
  CHECKED=; for i in $(seq 40); do [ -z "$(v_procs)" ] && break; v_procs | xargs kill $([ "$i" -gt 20 ] && echo -9) 2> /dev/null; sleep 0.5; done
  [ -z "$(v_procs)" ] && rm -rf "$RUN" && echo "all processes stopped" || { echo "STILL RUNNING"; v_procs; }
  ls "$EVIDENCE"; echo "evidence: $EVIDENCE"; git --no-optional-locks -C "$REPO" status --short
}
v_clean
```

Expect `all processes stopped`. `git status` must list only your own changes. Keep `$EVIDENCE`.

## Report

Give each step, its output and the evidence path, and say which images you opened. Say that all data was synthetic. Not covered: `make dev` with its HTTPS certificate, and browsers other than Chrome.
