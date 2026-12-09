#!/usr/bin/env bash
# Adds "Band" to the app menu (no root needed). Run once after `uv sync` in this folder.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
cd "$here" && uv sync --quiet
cd "$here/.." && [ -d node_modules ] || npm install
icons="$HOME/.local/share/icons/hicolor/scalable/apps"
mkdir -p "$icons" "$HOME/.local/share/applications"
cp "$here/band_app/icon.svg" "$icons/band-app.svg"
cat > "$HOME/.local/share/applications/band-app.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=Band
GenericName=Band stage display
Comment=Synced screens for the band: parts, line-ups, click, song editor
Exec="$here/.venv/bin/python" -m band_app
Path=$here
Icon=band-app
Terminal=false
Categories=AudioVideo;Audio;Music;
Keywords=band;music;tab;chords;lyrics;metronome;kapela;
StartupWMClass=band-app
StartupNotify=true
DESKTOP
update-desktop-database "$HOME/.local/share/applications" 2>/dev/null || true
echo "Installed: Band is in the app menu."
