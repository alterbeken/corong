#!/usr/bin/env bash
# Makes the demo data new again, so its history ends today. Runs from the workflow
# demo.yml. Does nothing, and does not fail, as long as the secrets are not all there.
set -euo pipefail

missing=()
for name in DATABASE_URL DATA_SECRET SEED_PASSWORD SEED_VIEWER_PASSWORD; do
  [ -n "${!name:-}" ] || missing+=("$name")
done
if [ ${#missing[@]} -gt 0 ]; then
  echo "::notice title=The demo was not renewed::Not set in the environment demo: ${missing[*]}. See docs/deploy.md."
  exit 0
fi

# GitHub hides a secret only where it appears as a whole. A failed connection names the
# server and the user, which are parts of the address, and the log is public.
address=${DATABASE_URL#*://}
address=${address%%\?*}
login=${address%@*}
place=${address##*@}
server=${place%%/*}
for part in "${login%%:*}" "${login#*:}" "$server" "${server%%:*}" "${place#*/}"; do
  # Too short a part would hide half of the log.
  [ ${#part} -lt 5 ] || echo "::add-mask::$part"
done

cd "$(dirname "$0")/../api"
# The day of the demo businesses, not the one of the server that runs this.
go run ./cmd/seed -replace -until "$(TZ=Asia/Jakarta date +%F)"
