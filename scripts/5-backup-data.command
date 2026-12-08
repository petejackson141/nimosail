#!/bin/bash
# NimoSail - back up the database and photos only (Mac version of 5-backup-data.bat)
# On Mondays use "Back up ALL apps.command" instead: it includes this.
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
echo "Backing up all NimoSail data and photos from Supabase (read-only)..."; echo
node scripts/backup-data.mjs || fail "The data backup failed."
open "$HOME/NimoSail-backups"
finish 0
