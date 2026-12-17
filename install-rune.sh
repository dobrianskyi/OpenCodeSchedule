#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
case "$(uname -s)" in
  Linux) data="${XDG_DATA_HOME:-$HOME/.local/share}" ;;
  Darwin) data="$HOME/Library/Application Support" ;;
  *) exit 1 ;;
esac
dest="$data/rune-opencode/plugins/opencode-schedule"
mkdir -p "$dest/icons"
install -m644 icons/calendar.svg "$dest/icons/"
cmp icons/calendar.svg "$dest/icons/calendar.svg"
install -m644 clock.js app.js init.js plugin.toml "$dest/"
for file in clock.js app.js init.js plugin.toml; do cmp "$file" "$dest/$file"; done
echo "$dest"
