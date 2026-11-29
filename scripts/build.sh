#!/usr/bin/env bash
# Wavebar Music
# Copyright (c) 2026 Vinícius de Souza Bispo
# SPDX-License-Identifier: LicenseRef-MIT-Attribution
# see LICENSE file
#
# Gera o pacote .zip da extensão em build/ com a ferramenta OFICIAL
# (`gnome-extensions pack`) — o mesmo formato aceito pelo extensions.gnome.org.
#
# O pack inclui sozinho: metadata.json, extension.js, prefs.js e stylesheet.css.
# Todo o resto precisa ser listado com --extra-source.

set -euo pipefail
cd "$(dirname "$0")/.."

mkdir -p build
gnome-extensions pack --force --out-dir=build \
    --extra-source=lib \
    --extra-source=prefs \
    --extra-source=prefs.css \
    --extra-source=icons \
    --extra-source=README.md \
    --extra-source=LICENSE \
    --schema=schemas/org.gnome.shell.extensions.wavebar-music.gschema.xml \
    .
echo "Pacote: build/wavebar-music@vinicius.shell-extension.zip"
