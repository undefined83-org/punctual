#!/bin/sh
# SPDX-License-Identifier: AGPL-3.0-or-later
#
# punctual run <key or address> -- <command> [arguments...]
#
# Runs a command and tells Punctual when it started, how it ended and what it printed. The command's
# own output and exit code stay as they are, also when Punctual cannot be reached.
#
# PUNCTUAL_URL: your Punctual's address, needed when you give a key instead of a whole address.

usage() {
  echo 'usage: punctual run <key or check-in address> -- <command> [arguments...]' >&2
  exit 64
}

[ "$1" = run ] && [ -n "$2" ] && [ "$3" = -- ] && [ $# -gt 3 ] || usage
case $2 in
  http://* | https://*) address=${2%/} ;;
  *)
    if [ -z "$PUNCTUAL_URL" ]; then
      echo 'punctual: set PUNCTUAL_URL, or give the whole check-in address' >&2
      exit 64
    fi
    address=${PUNCTUAL_URL%/}/in/$2
    ;;
esac
shift 3

# Never let the check-in break the job: every call has a time limit, and its failure is only a warning.
call() {
  curl -fsS -o /dev/null "$@" || echo 'punctual: the check-in did not arrive' >&2
}

if ! dir=$(mktemp -d "${TMPDIR:-/tmp}/punctual.XXXXXX") || ! mkfifo "$dir/out" "$dir/err"; then
  # No room for the output: the job still runs, and still checks in.
  call -m 5 "$address/start"
  "$@"
  code=$?
  call -m 10 --retry 3 "$address/$code"
  exit "$code"
fi
: >"$dir/log"
trap 'rm -f "$dir/out" "$dir/err" "$dir/log"; rmdir "$dir"' EXIT

call -m 5 "$address/start"

# Both streams go on to where they went before, and also into one log.
# A stop signal is for the job; the two copies end when the job closes its streams.
(trap '' HUP INT TERM && exec tee -a "$dir/log" <"$dir/out") &
tee_out=$!
(trap '' HUP INT TERM && exec tee -a "$dir/log" <"$dir/err" >&2) &
tee_err=$!

exec 3<&0
"$@" <&3 3<&- >"$dir/out" 2>"$dir/err" &
job=$!
# The shell starts a background command deaf to INT, so the job gets TERM for it.
trap 'again=1; kill -HUP "$job" 2>/dev/null' HUP
trap 'again=1; kill -TERM "$job" 2>/dev/null' INT TERM

# A signal ends `wait` early, so wait again: only an undisturbed wait returns the job's own exit code.
again=1
while [ "$again" ]; do
  again=
  wait "$job"
  code=$?
done

# The last lines may still be on their way. Something the job left running can hold the streams open,
# so the check-in does not wait longer than 2 seconds for them.
tries=0
while [ "$tries" -lt 20 ] && { kill -0 "$tee_out" || kill -0 "$tee_err"; } 2>/dev/null; do
  sleep 0.1
  tries=$((tries + 1))
done

tail -c 100000 "$dir/log" | call -m 10 --retry 3 --data-binary @- "$address/$code"
exit "$code"
