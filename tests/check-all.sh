#!/usr/bin/env bash
# Everything to run before a push (every push ships a Windows update), in one command:
#   1. unit tests (npm test)
#   2. browser tests (tests/e2e/*.e2e.js), several at once; a test that fails is run once more alone (load flakes)
#   3. the packaged desktop app (Linux build) and its checks (tests/desktop/*), after the browser tests (not under load)
#   4. what changed in the browser tests' output against tests/e2e/expected.log (times, dates and ids left out:
#      tools/normalize-log.js), and the commit rules: a DEVLOG entry for the change, no e-mail addresses in the diff
#
#   bash tests/check-all.sh                 everything (about 8-10 minutes on 4 cores)
#   bash tests/check-all.sh --quick         unit + browser tests only (no desktop build)
#   bash tests/check-all.sh --only gw-      only browser tests whose file name contains "gw-" (+ unit tests)
#   bash tests/check-all.sh --accept        and then keep this run's output as tests/e2e/expected.log (commit it)
#   JOBS=2 bash tests/check-all.sh          browser tests at once (default: cores - 1, at most 3)
#
# Output: .check/ (not committed): unit.log, e2e/<test>.log, e2e.log (all, in order), desktop.log, changes.diff.
# Exit code 0 only when every test ended cleanly. Differences in the output are shown, not failures: read them.
set -u
cd "$(dirname "$0")/.."
ROOT=$(pwd)
OUT=$ROOT/.check
QUICK=0; ACCEPT=0; ONLY=''
while [ $# -gt 0 ]; do
  case "$1" in
    --quick) QUICK=1 ;;
    --accept) ACCEPT=1 ;;
    --only) ONLY="$2"; shift ;;
    *) echo "unknown option $1"; exit 2 ;;
  esac
  shift
done
CORES=$(nproc 2>/dev/null || echo 2)
JOBS=${JOBS:-$(( CORES > 4 ? 3 : (CORES > 1 ? CORES - 1 : 1) ))}
[ "$JOBS" -gt 3 ] && JOBS=3
rm -rf "$OUT/e2e"; mkdir -p "$OUT/e2e"
START=$(date +%s)
fail=0
say() { printf '%s\n' "$*"; }

# ---------------------------------------------------------------- 1. unit tests
npm test > "$OUT/unit.log" 2>&1
UP=$(grep -E '^# pass' "$OUT/unit.log" | awk '{print $3}'); UF=$(grep -E '^# fail' "$OUT/unit.log" | awk '{print $3}')
if [ "${UF:-1}" = "0" ]; then say "unit tests: ${UP} passed"; else say "unit tests: FAILED (${UF:-?} failed) — see .check/unit.log"; grep -E '^not ok' "$OUT/unit.log" | head; fail=1; fi

# ---------------------------------------------------------------- 2. browser tests
python3 -m http.server 8766 >/dev/null 2>&1 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null' EXIT
sleep 1
TESTS=$(ls tests/e2e/*.e2e.js | grep -- "${ONLY}")
clean() { grep -q '^errors: \[\]' "$1"; }
run_one() { # test file -> .check/e2e/<name>.log (+ .s seconds)
  local t=$1 n; n=$(basename "$t" .e2e.js)
  local s0; s0=$(date +%s)
  timeout 600 node "$t" > "$OUT/e2e/$n.log" 2>&1
  echo $(( $(date +%s) - s0 )) > "$OUT/e2e/$n.s"
}
export -f run_one; export OUT
printf '%s\n' $TESTS | xargs -P "$JOBS" -I{} bash -c 'run_one {}'
RETRIED=''
for t in $TESTS; do
  n=$(basename "$t" .e2e.js)
  if ! clean "$OUT/e2e/$n.log"; then
    cp "$OUT/e2e/$n.log" "$OUT/e2e/$n.first.log" # (the failed try is kept for a look)
    run_one "$t"
    if clean "$OUT/e2e/$n.log"; then RETRIED="$RETRIED $n"; fi
  fi
done
: > "$OUT/e2e.log"
BAD=''
NE2E=0
for t in $TESTS; do
  n=$(basename "$t" .e2e.js)
  NE2E=$((NE2E + 1))
  { echo "== $t"; tail -25 "$OUT/e2e/$n.log"; } >> "$OUT/e2e.log"
  clean "$OUT/e2e/$n.log" || BAD="$BAD $n"
done
kill $SERVER 2>/dev/null
SLOW=$(for f in "$OUT"/e2e/*.s; do echo "$(cat "$f") $(basename "$f" .s)"; done | sort -rn | head -3 | awk '{printf "%s %ss, ", $2, $1}')
if [ -z "$BAD" ]; then say "browser tests: $NE2E clean (${JOBS} at once; slowest: ${SLOW%, })"; else say "browser tests: NOT CLEAN:$BAD — see .check/e2e/<name>.log"; fail=1; fi
[ -n "$RETRIED" ] && say "  passed only when run again alone (flaky under load):$RETRIED"

# ---------------------------------------------------------------- 3. desktop
if [ $QUICK = 0 ] && [ -z "$ONLY" ]; then
  : > "$OUT/desktop.log"
  if (cd desktop && npx electron-builder --linux dir --publish never) >> "$OUT/desktop.log" 2>&1; then
    DBAD=''
    for t in watcher overlay-test popout update-check picker-once gearfile autobackup shop; do
      ok=0
      for try in 1 2; do
        o=$(timeout 180 xvfb-run -a bash tests/desktop/withwm.sh "tests/desktop/$t.js" desktop/dist/linux-unpacked/epic7-engine-desktop 2>&1)
        { echo "== $t (try $try)"; echo "$o" | tail -15; } >> "$OUT/desktop.log"
        if echo "$o" | grep -q '^errors: \[\]'; then ok=1; break; fi
      done
      [ $ok = 1 ] || DBAD="$DBAD $t"
    done
    if [ -z "$DBAD" ]; then say "desktop: build + 8 checks clean"; else say "desktop: NOT CLEAN:$DBAD — see .check/desktop.log"; fail=1; fi
  else
    say "desktop: the build FAILED — see .check/desktop.log"; fail=1
  fi
fi

# ---------------------------------------------------------------- 4. what changed, commit rules
EXP=tests/e2e/expected.log
node tools/normalize-log.js < "$OUT/e2e.log" > "$OUT/e2e.norm"
if [ -z "$ONLY" ]; then
  if [ -f "$EXP" ]; then
    diff "$EXP" "$OUT/e2e.norm" > "$OUT/changes.diff"
    N=$(grep -c '^[<>]' "$OUT/changes.diff")
    if [ "$N" = 0 ]; then say "browser output: the same as tests/e2e/expected.log"
    else
      say "browser output: $N lines differ from tests/e2e/expected.log (< expected, > now; all in .check/changes.diff):"
      grep '^[<>]' "$OUT/changes.diff" | cut -c1-160 | head -30
    fi
  else say "browser output: no tests/e2e/expected.log yet (run with --accept)"; fi
  if [ $ACCEPT = 1 ] && [ -n "$BAD" ]; then say "NOT kept as tests/e2e/expected.log: a browser test failed (fix it, then --accept again)"
  elif [ $ACCEPT = 1 ]; then cp "$OUT/e2e.norm" "$EXP"; say "kept this run as tests/e2e/expected.log"; fi
fi
CHANGED=$(git status --porcelain | awk '{print $2}' | grep -v '^\.check/')
if [ -n "$CHANGED" ] && ! echo "$CHANGED" | grep -qx 'DEVLOG.md'; then say "commit rules: files changed but DEVLOG.md not (every change needs an entry)"; fi
if git diff HEAD -U0 | grep '^+' | grep -v '^+++' | grep -Ei '[a-z0-9._%+-]+@[a-z0-9-]+\.[a-z]{2,}' | grep -Eiv 'noreply|example\.(com|org)|@anthropic\.com|@types/|@[0-9]' | head -3 | grep -q .; then
  say "commit rules: an e-mail address is in the changes (privacy rule) — check: git diff HEAD | grep -E '@'"
fi
say "took $(( $(date +%s) - START )) s · logs in .check/"
exit $fail
