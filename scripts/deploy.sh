#!/usr/bin/env bash
set -euo pipefail
APP=zapohteh
PASSWORD_FILE="${DEPLOY_PASSWORD_FILE:-$HOME/.config/vps-stats/password}"
[ "$#" -eq 1 ] && [ -n "$1" ] || { echo "Usage: $0 commit-message" >&2; exit 2; }
cd "$(git rev-parse --show-toplevel)"
[ "$(git branch --show-current)" = main ] || { echo "Deployments must start from main." >&2; exit 1; }
[ -r "$PASSWORD_FILE" ] || { echo "Cannot read deployment password: $PASSWORD_FILE" >&2; exit 1; }
git add -A
if ! git diff --cached --quiet; then git commit -m "$1"; fi
git fetch origin
git merge --no-edit origin/main
git push origin main
python3 -c 'import json,sys; print(json.dumps({"password":sys.stdin.read().strip()}))' < "$PASSWORD_FILE" |
  curl --fail --silent --show-error --max-time 1800 -X POST "https://vps.shrood.app/deploy/$APP" -H 'Content-Type: application/json' -H 'Origin: https://vps.shrood.app' --data-binary @-
