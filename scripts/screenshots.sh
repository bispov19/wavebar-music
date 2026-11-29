#!/usr/bin/env bash
# Wavebar Music
# Copyright (c) 2026 Vinícius de Souza Bispo
# SPDX-License-Identifier: LicenseRef-MIT-Attribution
# see LICENSE file
#
# Refaz as imagens da ficha de publicação (store/): capturas e ícones PNG.
#
# Tudo roda num GNOME Shell de teste, sem janela, com configurações, cache e
# D-Bus temporários (os seus não mudam), o papel de parede padrão do GNOME e
# música, capa e letra de exemplo.

set -euo pipefail
cd "$(dirname "$0")/.."
ROOT=$PWD
UUID=wavebar-music@vinicius
WORK=$(mktemp -d -t wavebar-shots-XXXXXX)
trap 'rm -rf "$WORK"' EXIT
EXT="$WORK/data/gnome-shell/extensions"
OUT="$WORK/out"
mkdir -p "$WORK/config" "$WORK/cache" "$OUT" "$EXT/$UUID"

./scripts/build.sh
unzip -q "build/$UUID.shell-extension.zip" -d "$EXT/$UUID"
glib-compile-schemas "$EXT/$UUID/schemas"
cp -r scripts/shots/wavebar-shots@local "$EXT/"
magick -background none scripts/shots/cover.svg -resize 600x600 "$WORK/cover.png"

cat > "$WORK/session.sh" <<INNER
#!/usr/bin/env bash
cd "$ROOT"
dconf write /org/gnome/shell/enabled-extensions "['$UUID', 'wavebar-shots@local']"
dconf write /org/gnome/shell/disable-user-extensions false
dconf write /org/gnome/shell/welcome-dialog-last-shown-version "'999'"
dconf write /org/gnome/desktop/background/picture-uri "'file:///usr/share/backgrounds/gnome/blobs-d.svg'"
dconf write /org/gnome/desktop/background/picture-uri-dark "'file:///usr/share/backgrounds/gnome/blobs-d.svg'"
dconf write /org/gnome/desktop/interface/color-scheme "'prefer-dark'"
gjs -m scripts/fake-player.js --identity 'Demo Player' --title 'Evening Tide' --artist 'Paper Lanterns' \
    --album 'Slow Waves' --length 214 --art "file://$WORK/cover.png" &
PLAYER=\$!
timeout 120 gnome-shell --headless --virtual-monitor 2560x1800 --wayland --no-x11 \
    --force-animations --wayland-display=wavebar-shots &
SHELL_PID=\$!
for _ in \$(seq 180); do [ -e "$OUT/done" ] && break; sleep 0.5; done
WAYLAND_DISPLAY=wavebar-shots GDK_BACKEND=wayland GSETTINGS_BACKEND=memory \
GI_TYPELIB_PATH=/usr/lib64/gnome-shell/girepository-1.0:/usr/lib64/gnome-shell \
LD_LIBRARY_PATH=/usr/lib64/gnome-shell \
    timeout 60 gjs -m scripts/shots/render-prefs.js "$EXT/$UUID" "$OUT" || echo 'WAVESHOT FAIL preferências'
kill \$PLAYER \$SHELL_PID
wait \$SHELL_PID || true
INNER
chmod +x "$WORK/session.sh"
env -u WAYLAND_DISPLAY -u DISPLAY WAVEBAR_SHOTS_OUT="$OUT" \
    XDG_CONFIG_HOME="$WORK/config" XDG_DATA_HOME="$WORK/data" XDG_CACHE_HOME="$WORK/cache" \
    dbus-run-session -- "$WORK/session.sh" > "$WORK/log" 2>&1 || true
grep -E 'WAVESHOT|^PASS|^FAIL|JS ERROR' "$WORK/log" || true

mkdir -p store/screenshots
cp "$OUT/card-dark.png" store/screenshots/01-card.png
cp "$OUT/panel.png" store/screenshots/02-panel-pill.png
cp "$OUT/card-light.png" store/screenshots/03-card-light.png
cp "$OUT/prefs-1.png" store/screenshots/04-preferences.png
[ -z "${KEEP:-}" ] || cp -r "$OUT" "$WORK/log" "$KEEP"
for size in 256 512; do
    magick -background none -density $((size * 96 / 256)) store/icon.svg -resize "${size}x${size}" -strip -define png:exclude-chunks=date,time "store/icon-$size.png"
done
echo "Ficha pronta em store/"
