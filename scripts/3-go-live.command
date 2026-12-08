#!/bin/bash
# NimoSail - go live: send dev to main (Mac version of 3-go-live.bat)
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
echo "NimoSail - go live"; echo
BR=$(git branch --show-current)
[ "$BR" = "dev" ] || fail "STOP: you are on '$BR', not dev. Nothing went live."
[ -z "$(git status --porcelain)" ] || fail "STOP: there are changes not saved yet. Run 2-save-and-sync first. Nothing went live."
git fetch -q origin || fail "Couldn't reach GitHub. Nothing went live."
[ "$(git rev-parse HEAD)" = "$(git rev-parse origin/dev)" ] || fail "STOP: dev on this Mac and dev on GitHub are different. Nothing went live."
VER=$(sed -n "s/.*const APP_VERSION[^']*'\([^']*\)'.*/\1/p" docs/js/state-core.js | head -1)
echo "About to make version $VER LIVE for everyone on the web version."
read -r -p "Go live now? Type y for yes, then press Enter: " YN
case "$YN" in
  y|Y|yes|Yes|YES) ;;
  *) echo "Cancelled. Nothing changed."; finish 0 ;;
esac
# Sends dev straight to main on GitHub. You stay on dev the whole time. GitHub
# refuses if main has anything dev doesn't, so nothing on main can be lost.
git push origin dev:main || fail "The push to main failed. Nothing went live."
# Bring this Mac's own copy of main up to date too.
git fetch -q . dev:main || echo "(Live is fine. Only this Mac's own copy of main wasn't updated.)"
echo
echo "=============================================="
echo " LIVE: version $VER. The web version updates in 1-2 minutes."
echo " You are still on: $(git branch --show-current)"
echo "=============================================="
finish 0
