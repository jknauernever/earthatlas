#!/bin/zsh
# Bring the PRODUCTION users database up to date with lib/accounts/sql/ (scripts/accounts/migrate.mjs), in one go:
#   1. reads the production users-database address from the clipboard (copied with "Copy Snippet" on Vercel; never shown or saved)
#   2. shows what is pending (dry run) and asks before applying
# Same clipboard step and checks as scripts/content/shoreline-to-prod.sh.
# Run from the repo:  zsh scripts/accounts/migrate-prod.sh
set -e
cd "$(dirname "$0")/../.."

echo "In Chrome, on the Vercel page for earthatlas-users: click \"Show secret\", then \"Copy Snippet\"."
echo "Don't paste it here. Just come back to this window and press Enter."
read -rs "?Press Enter when copied. "
echo
CLIP="$(pbpaste)"
PROD="$(printf '%s\n' "$CLIP" | grep -E '^DATABASE_URL=' | head -1 | cut -d= -f2-)"
[[ -z "$PROD" ]] && PROD="$(printf '%s\n' "$CLIP" | grep -oE 'postgres(ql)?://[^[:space:]"]+' | head -1)"
unset CLIP
PROD="${PROD//\"/}"; PROD="${PROD//\'/}"
if [[ "$PROD" == \** ]]; then echo "The copied text has stars instead of the address. Click \"Show secret\" first, then \"Copy Snippet\", then run this again. Nothing done."; exit 1; fi
if [[ -z "$PROD" ]]; then echo "Didn't find DATABASE_URL in what you copied. On the Vercel page, click \"Copy Snippet\", then run this again. Nothing done."; exit 1; fi
if [[ "$PROD" != postgres* ]]; then echo "That doesn't look like a connection string (should start with postgresql://). Nothing done."; exit 1; fi
if [[ "$PROD" == *ep-proud-mountain* ]]; then echo "That's the DEV database, not production. Nothing done."; exit 1; fi
if [[ "$PROD" != *ep-summer-morning* ]]; then echo "This isn't the production users database I expected (ep-summer-morning…). Nothing done."; exit 1; fi

quiet() { grep -v -i -E "ssl|libpq|prepare|trace-warn|explicitly|See https|^$" || true; }

echo "What production is missing (nothing changed yet):"
USERS_DATABASE_URL="$PROD" node --env-file=.env.local scripts/accounts/migrate.mjs 2>&1 | quiet
echo
read -r "ok?Apply these to production? (y/n) "
if [[ "$ok" != y ]]; then echo "Nothing done."; pbcopy < /dev/null; exit 0; fi
USERS_DATABASE_URL="$PROD" node --env-file=.env.local scripts/accounts/migrate.mjs --apply 2>&1 | quiet
echo
echo "After:"
USERS_DATABASE_URL="$PROD" node --env-file=.env.local scripts/accounts/migrate.mjs 2>&1 | quiet
unset PROD
pbcopy < /dev/null
echo "Done. Clipboard cleared."
