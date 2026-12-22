#!/usr/bin/env bash
set -euo pipefail

phase=$1
start=$SECONDS
status=0
./scripts/build.sh "$phase" || status=$?
elapsed=$((SECONDS - start))
printf '%s %d %d\n' "$phase" "$elapsed" "$status" >> "$RUNNER_TEMP/oect-times"
exit "$status"
