#!/usr/bin/env bash
# Sets or replaces ADMIN_PASSWORD_HASH in an env file (default: ./.env in the repository root).
# Run it in your own terminal: the password is typed without echo and never written anywhere.
#
#   scripts/set-admin-password.sh [path/to/.env]
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
env_file="${1:-$root/.env}"

export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
# shellcheck disable=SC1091
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh" >/dev/null

# The prompts go to stderr; stdout carries only the ADMIN_PASSWORD_HASH=... line.
line="$(cd "$root" && pnpm --silent --filter @p1/api admin:hash | grep '^ADMIN_PASSWORD_HASH=')" || {
  echo "No hash created; $env_file is unchanged." >&2
  exit 1
}

touch "$env_file"
tmp="$(mktemp "$env_file.XXXXXX")"
trap 'rm -f "$tmp"' EXIT
# Keep all other lines (and the file mode), drop any old hash line, then add the new one.
grep -v '^ADMIN_PASSWORD_HASH=' "$env_file" >"$tmp" || true
printf '%s\n' "$line" >>"$tmp"
chmod --reference="$env_file" "$tmp"
mv "$tmp" "$env_file"
trap - EXIT

echo "ADMIN_PASSWORD_HASH updated in $env_file." >&2
echo "Restart the API for the new password to take effect." >&2
