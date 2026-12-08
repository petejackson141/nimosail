#!/bin/bash
# NimoSail - put a backup back into Supabase (Mac version of 7-restore-data.bat)
# Only if Supabase is lost, or to practise into a spare test project.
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
echo "Puts a backup from $HOME/NimoSail-backups back into a Supabase project."
echo "It asks which backup and which project before changing anything."; echo
node scripts/restore-data.mjs || fail "Stopped."
finish 0
