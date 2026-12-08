#!/bin/bash
# NimoSail - save this round to dev and sync to Android (Mac version of 2-save-and-sync.bat)
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"   # so node, npx and git are found

# Keeps the window open so you can read the result.
finish() { echo; read -r -p "Press Enter to finish. " _; exit "$1"; }
fail() {
  echo
  echo "! $1"
  echo "Copy ALL the text above and send it to Claude."
  finish 1
}
cd "$(dirname "$0")/.." || fail "Can't find the nimosail folder."
echo "NimoSail - save and sync"; echo
BR=$(git branch --show-current)
[ "$BR" = "dev" ] || fail "STOP: you are on '$BR', not dev. Nothing was saved."
[ -d node_modules/@capacitor/cli ] || fail "node_modules is missing or incomplete. In Terminal, go to this app's folder and run:  npm ci   Then try again."
# Stop BEFORE saving if GitHub has work this Mac doesn't (e.g. pushed from the
# Windows laptop), so the two copies can't split apart.
git fetch -q origin || fail "Couldn't reach GitHub. Nothing was saved. Check the internet."
BEHIND=$(git rev-list --count "HEAD..origin/dev") || fail "Couldn't compare with GitHub. Nothing was saved."
[ "$BEHIND" = "0" ] || fail "GitHub has $BEHIND newer change(s) that this Mac doesn't have. Nothing was saved."
VER=$(sed -n "s/.*const APP_VERSION[^']*'\([^']*\)'.*/\1/p" docs/js/state-core.js | head -1)
[ -n "$VER" ] || fail "Couldn't read APP_VERSION in docs/js/state-core.js. Nothing was saved."
echo "Version in your folder: $VER"
read -r -p "Describe this round in a few words, then press Enter: " MSG
MSG="${MSG:-Round $VER} (v$VER)"
git add -A || fail "git add failed."
if git diff --cached --quiet; then
  echo "No file changes to save."
else
  git commit -m "$MSG" || fail "git commit failed."
fi
git push origin dev || fail "The upload to GitHub failed."
npx cap sync || fail "Saved to GitHub, but npx cap sync failed."
echo
echo "=============================================="
echo " Saved to dev on GitHub (NOT live) and synced."
echo " Now click Run in Android Studio and test."
echo "=============================================="
finish 0
