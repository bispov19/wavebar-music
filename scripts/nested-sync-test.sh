#!/usr/bin/env bash
# Wavebar Music
# Copyright (c) 2026 Vinícius de Souza Bispo
# SPDX-License-Identifier: LicenseRef-MIT-Attribution
# see LICENSE file
#
# Teste de regressão no Shell aninhado (precisa do dev-nested.sh rodando), com
# vários players ao mesmo tempo, cada um com um mau comportamento real:
#   - a linha acesa bate com a posição REAL de cada player (falha de Position no
#     início, segundos inteiros, duração atrasada, seek sem aviso);
#   - trocar de player nunca mistura as letras;
#   - comando ignorado pelo player não deixa o estado errado;
#   - a Wavebar NUNCA pausa sem um clique: passa por troca de faixa, de player,
#     card, menus e mudança de opções contando os Pause que chegam aos players.
#
# Uso: ./scripts/nested-sync-test.sh

set -euo pipefail
cd "$(dirname "$0")/.."
OUT=$(mktemp -d)
PIDS=()
trap 'kill "${PIDS[@]}" 2>/dev/null || true; rm -rf "$OUT"' EXIT
player() {
    local name=$1; shift
    ./scripts/nested-run.sh gjs -m scripts/fake-player.js --name "$name" --identity "$name" \
        --artist "Artista $name" --title "Musica $name" --album x "$@" > "$OUT/$name" 2>&1 &
    PIDS+=($!)
}
player normal --length 300
player erros --length 310 --position-errors 4
player segundos --length 320 --position-seconds
player atrasada --length 330 --late-length 3500
player silencioso --length 340 --silent-seek
player teimoso --length 350 --ignore-pause
sleep 2

EVAL_TIMEOUT=150 ./scripts/nested-eval.sh "$(cat scripts/lib/sync-test.js)" > "$OUT/eval"
PAUSES=$(cat "$OUT"/{normal,erros,segundos,atrasada,silencioso,teimoso} | grep -cE 'recebi (Pause|PlayPause)' || true)
python3 -I - "$OUT/eval" "$PAUSES" <<'PY'
import json, sys
raw = open(sys.argv[1]).read()
if not raw.startswith('(true'):
    print('Falha no Eval:', raw); sys.exit(1)
d = json.loads(raw[raw.index('{'):raw.rindex('}') + 1])
ok = True
for name, value in d['testes'].items():
    good = value is True
    ok &= good
    print(('  ✓ ' if good else '  ✗ ') + name + ('' if good else f'  → {value}'))
want = d['pausasPedidas']
good = int(sys.argv[2]) == want
ok &= good
print(('  ✓ ' if good else '  ✗ ') + f'os players receberam só as pausas pedidas ({sys.argv[2]} de {want})')
print('RESULTADO:', 'OK' if ok else 'FALHOU')
sys.exit(not ok)
PY
