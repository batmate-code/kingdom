#!/bin/bash
# runall.sh <data.json> <outdir> <prefix...> — каждый набор в своём процессе, итог в outdir/all.log
data="$1"; out="$2"; shift 2
mkdir -p "$out"
cd /c/Users/User/Desktop/vampire-game
for p in "$@"; do
  node docs/stats/2026-12-10-tokens/model.mjs "$data" "$p " > "$out/$p.log" 2>&1 &
done
wait
for p in "$@"; do tail -n +2 "$out/$p.log"; done > "$out/all.log"
echo done
