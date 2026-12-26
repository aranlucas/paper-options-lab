---
name: verify
description: Verify Paper Options Lab by serving the real dashboard in a private copy, driving it in a headless browser, and attacking its CLI, imports and /api/analyze. Use before shipping a change to pricing, replay, the policy limits, imports, the server or the dashboard; skip for docs-only or test-only changes.
---

# Verify Paper Options Lab

`make -j2 ci` covers the suites, but it rewrites the tracked screenshots in `output/playwright/`. This drives the running app instead. All data is synthetic: there is no broker, account or key, and none may be added. Needs uv, Node 24+, `jq`, `lsof`, Chrome and network for the installs.

Run everything from the repository root in one zsh or bash shell. Every helper starts with `v_`. Keep the last printed `RUN=` line for recovery.

## Launch

The run installs and builds a copy of your working tree in a temporary folder, with a temporary home and an empty environment. Ignored files and `.env*` files are not copied. The checkout stays untouched, and two runs can go side by side. The dashboard runs through portless with a private proxy, like `make dev`, but over plain HTTP so that nothing asks for `sudo`.

```sh
v_guard() {
  case "$RUN" in /*/verify.??????) ;; *) return 1;; esac
  [ "$RUN" != "$REPO" ] || return 1
  case "$EVIDENCE/" in "$RUN/"*) return 1;; esac
  [ -n "$REPO" ] && [ -n "$EVIDENCE" ] && [ "$COPY" = "$RUN/app" ] &&
    [ "$(cd -P "$RUN" && pwd -P)" = "$RUN" ] && [ "$(cd -P "$EVIDENCE" && pwd -P)" = "$EVIDENCE" ] &&
    [ -f "$RUN/.verify-options-lab" ] && [ ! -L "$RUN/.verify-options-lab" ] && printf '%s\n' "$RUN" "$REPO" "$EVIDENCE" "$APP" "$BORN" | cmp - "$RUN/.verify-options-lab"
}
v_procs() {
  v_guard && LC_ALL=C node - "$RUN" "$$" "$APP" "$BORN" <<'JS'
const [r,shell,app,born]=process.argv.slice(2), a=r+"/app", me=String(process.pid)
function read(cmd,...args){
  const {status,stdout}=require("child_process").spawnSync(cmd,args,{encoding:"utf8",maxBuffer:32<<20})
  if(status!==0 || !stdout?.endsWith("\n")) throw Error("incomplete "+cmd)
  return stdout
}
const cwd=new Map(), ps=new Map()
for(const [,p,d] of read("lsof","-nP","-a","-u",String(process.getuid()),"-d","cwd","-Fpn").matchAll(/^p(\d+)\nfcwd\nn(.+)$/gm)) cwd.set(p,d)
for(const [,p,c] of read("ps","-axww","-o","pid=,lstart=,command=").matchAll(/^ *(\d+) +(.{24} +.+)$/gm)) ps.set(p,c)
for(const p of [me,shell]) if(!ps.has(p)||!cwd.has(p)) throw Error("incomplete inspection")
const fs=require("fs"), file=r+"/portless/proxy.pid"
let proxy
try { proxy=fs.readFileSync(file,"utf8").trim(); if(!proxy || proxy===app) throw Error("invalid proxy PID") }
catch(e) { if(e.code!=="ENOENT") throw e; proxy="" }
for(const p of [app,proxy]){
  if(p==="") continue
  if(!/^[1-9]\d*$/.test(p) || Number(p)>2147483647) throw Error("invalid PID")
  if(ps.has(p) || cwd.has(p)) continue
  try { process.kill(Number(p),0) }
  catch(e) { if(e.code==="ESRCH") continue; throw e }
  throw Error("incomplete inspection: "+p)
}
const owners=[]
for(const p of new Set([...cwd.keys(),...ps.keys()])){
  const id=ps.get(p), cmd=id?.slice(24).trimStart()||"", d=cwd.get(p)
  const args=cmd.replace(/^\S*\/[Pp]ython[0-9.]* +/,"")
  const server=args!==cmd && args==="-X verify="+r+" -m options_lab serve"
  const [exe,script]=cmd.split(" ")
  const portless=/^(?:\S*\/)?node$/.test(exe) && script?.startsWith(r+"/app/web/node_modules/") && /\/portless(?:\/|$)/.test(script)
  const owned=p===app ? portless && cmd.includes(" run --no-worktree --name verify.options-lab ") : server || (portless && p===proxy)
  if(p===app && id?.slice(0,24)!==born.trim()) throw Error("stale PID")
  if(owned && (d===a || (p===proxy && d==="/"))) owners.push(p+" "+id)
  else if(p===app || p===proxy || d===r || d?.startsWith(r+"/") || owned || portless) throw Error("check process "+p)
}
console.log(owners.join("\n") || "clear")
JS
}

v_setup() {
  REPO=$PWD RUN= EVIDENCE= COPY= CHECKED= APP= BORN= URL= PROXY=
  EVIDENCE=${VERIFY_EVIDENCE:-$(mktemp -d "${TMPDIR:-/tmp}/evidence.XXXXXX")} && [ -n "$EVIDENCE" ] && mkdir -p "$EVIDENCE" && EVIDENCE=$(cd "$EVIDENCE" && pwd -P) || return 1
  RUN=$(mktemp -d "${TMPDIR:-/tmp}/verify.XXXXXX") && [ -n "$RUN" ] && RUN=$(cd "$RUN" && pwd -P) || { RUN=; return 1; }
  case "$RUN" in /*/verify.??????) COPY=$RUN/app; v_save;; *) RUN=; return 1;; esac
}
v_save() {
  printf '%s\n' "$RUN" "$REPO" "$EVIDENCE" "$APP" "$BORN" > "$RUN/.verify-options-lab" &&
    printf 'RUN=%q REPO=%q EVIDENCE=%q COPY=%q APP=%q BORN=%q\n' "$RUN" "$REPO" "$EVIDENCE" "$COPY" "$APP" "$BORN"
}
v_env() { exec env -i PATH="$PATH" HOME="${RUN:?}/home" TMPDIR="$RUN/tmp" LANG=en_US.UTF-8 PORTLESS_STATE_DIR="$RUN/portless" PORTLESS_HTTPS=0 PORTLESS_SYNC_HOSTS=0 PORTLESS_PORT="$PROXY" "$@"; }
v_iso() { (cd "${COPY:?}" && v_env "$@" < /dev/null); }
v_portless() { v_iso "$COPY/web/node_modules/.bin/portless" "$@"; }
v_files() { (cd "$REPO" && comm -23 <(git -c core.quotePath=false ls-files -co --exclude-standard | sort -u) <(git -c core.quotePath=false ls-files -d | sort -u) | awk '/\.env\.(schema|example)$/ || !/(^|\/)\.env[^\/]*$/'); }
v_sums() { (cd "$1" && tr '\n' '\0' < "$RUN/files" | xargs -0 shasum 2>&1); }
v_build() {
  v_iso uv venv --python 3.14 .venv && v_iso uv pip install --python .venv/bin/python --only-binary :all: -r requirements.txt &&
    v_iso make ci-web-deps ci-build && v_iso npm install --silent --prefix "$RUN/cli" @playwright/cli@0.1.27
}
v_launch() {
  v_setup && [ -f "$REPO/options_lab/server.py" ] && mkdir "$RUN/home" "$RUN/tmp" "$COPY" && v_files > "$RUN/files" || return 1
  tar -C "$REPO" -cf "$RUN/copy.tar" -T "$RUN/files" && tar -xf "$RUN/copy.tar" -C "$COPY" && v_build > "$EVIDENCE/build.log" 2>&1 || { tail -20 "$EVIDENCE/build.log"; return 1; }
  PROXY=$(node -e 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})') && [ -n "$PROXY" ] || return 1
  URL=http://verify.options-lab.localhost:$PROXY
  (cd "$COPY" && v_env "$COPY/web/node_modules/.bin/portless" run --no-worktree --name verify.options-lab "$COPY/.venv/bin/python" -X "verify=$RUN" -m options_lab serve) > "$EVIDENCE/server.log" 2>&1 < /dev/null & APP=$!
  BORN=$(LC_ALL=C ps -p "$APP" -o lstart=) || BORN=
  v_save && [ -n "$BORN" ] || return 1
  for i in $(seq 60); do curl -sf -o /dev/null "$URL/" && return; [ "$(LC_ALL=C ps -p "$APP" -o lstart=)" = "$BORN" ] || break; sleep 0.5; done; tail "$EVIDENCE/server.log"; return 1
}
v_launch && echo "launch 0"
```

`launch 0` means something answers. Doctor proves that it is this build. After any other result, clean up and stop.

## Doctor

```sh
v_browser() { (cd "$EVIDENCE" && v_env "$RUN/cli/node_modules/.bin/playwright-cli" -s="${RUN##*/}" "$@" < /dev/null); }
v_checks() {
  local owned sockets routes port
  [ "$URL" = "http://verify.options-lab.localhost:$PROXY" ] &&
  owned=$(v_procs) && [ -n "$APP" ] && printf '%s\n' "$owned" | grep -q "^$APP " &&
  v_files | cmp - "$RUN/files" && [ -s "$RUN/files" ] && [ "$(v_sums "$REPO")" = "$(v_sums "$COPY")" ] && echo "build is current" &&
    routes=$(v_portless list --json) && v_portless doctor > "$EVIDENCE/portless.txt" && grep -q "PID file points to the responding proxy" "$EVIDENCE/portless.txt" && [ "$(printf '%s' "$routes" | jq -r '.routes[] | "\(.hostname) \(.pid)"')" = "verify.options-lab.localhost $APP" ] && echo "proxy and route are ours" &&
    port=$(printf '%s' "$routes" | jq -er '.routes[0].port') &&
    sockets=$(lsof -nP -a -p "$(printf '%s\n' "$owned" | cut -d' ' -f1 | paste -sd, -)" -iTCP -sTCP:LISTEN -Fn) &&
    printf '%s\n' "$sockets" | grep -Fqx "n127.0.0.1:$port" && printf '%s\n' "$sockets" | grep -Eq "^n(127\.0\.0\.1|\[::1\]):$PROXY$" && echo "server is ours" &&
    printf '%s\n' "$sockets" | awk '/^n/ && !/^n(127\.0\.0\.1|\[::1\]):/ {exit 1}' && echo "loopback only" &&
    [ "$(curl -sf "$URL/api/health")" = '{"status": "ok", "paper_only": true, "execution": "absent"}' ] && echo "paper only" &&
    curl -sf "$URL/" | cmp - "$COPY/web/dist/index.html" && echo "page is this build" &&
    cp "$RUN/.verify-options-lab" "$RUN/browser" && v_browser open "$URL/" > /dev/null && [ "$(v_browser --raw eval '() => location.origin + " " + document.title')" = "\"$URL Paper Options Lab\"" ] && echo "browser shows it"
}
v_doctor() { CHECKED=; v_guard || return 1; v_checks > "$EVIDENCE/doctor.txt" 2>&1 && CHECKED=$COPY; cat "$EVIDENCE/doctor.txt"; [ -n "$CHECKED" ] || { echo "STOP: Doctor failed"; return 1; }; }
v_doctor
```

Expect seven lines ending in `browser shows it`. The checks stop at the first failure, and every helper refuses to run until all have passed. An edit to the checkout makes Doctor fail: clean up and launch again.

## Drive

Paste the helpers from [features/README.md](features/README.md), then run the files your change touches. Run all four for a change to the engine.

## Clean up

In a fresh shell, paste the last printed assignments and the Launch definitions through `v_procs` first. Cleanup checks the marker, start time, command and working directory before signaling. On inspection errors, keep the run for diagnosis.

```sh
v_clean() {
  local rows row pid current i
  CHECKED=
  rows=$(v_procs) && [ -n "$rows" ] || return 1
  if [ -f "$RUN/browser" ]; then
    [ ! -L "$RUN/browser" ] && cmp "$RUN/browser" "$RUN/.verify-options-lab" || return 1
    (cd "$EVIDENCE" && env -i PATH="$PATH" HOME="$RUN/home" TMPDIR="$RUN/tmp" "$RUN/cli/node_modules/.bin/playwright-cli" -s="${RUN##*/}" close) || return 1
  fi
  for i in $(seq 20); do
    rows=$(v_procs) && [ -n "$rows" ] || return 1
    [ "$rows" = clear ] && break
    IFS= read -r row <<< "$rows" || return 1
    pid=${row%% *}
    current=$(LC_ALL=C ps -ww -p "$pid" -o lstart=,command=) && [ "$current" = "${row#* }" ] && kill "$pid" || return 1
    sleep 0.25
  done
  [ "$rows" = clear ] && v_guard && rm -rf "${RUN:?}" && echo "all processes stopped" &&
    ls "$EVIDENCE" && echo "evidence: $EVIDENCE" && git --no-optional-locks -C "$REPO" status --short
}
v_clean
```

Expect `all processes stopped`. `git status` must list only your own changes. Keep `$EVIDENCE`.

## Report

Give each step, its output and the evidence path, and say which images you opened. Say that all data was synthetic. Not covered: `make dev` with its HTTPS certificate, and browsers other than Chrome.
