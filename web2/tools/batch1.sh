#!/bin/zsh
cd "~/work/equator-agent/web2"
g() { [ -f assets/src/$1.png ] && { echo "skip $1"; return; }; node tools/gen.mjs "$@"; }
( g obj-jacket-real 1600x1600 tools/prompts/jacket-real.txt & g obj-ring-real 1600x1600 tools/prompts/ring-real.txt & wait )
( g globe-ink 2048x1024 tools/prompts/globe.txt & g obj-drone-sketch 1600x1600 tools/prompts/sketch.txt assets/src/obj-drone-real.png & wait )
( g obj-jacket-sketch 1600x1600 tools/prompts/sketch.txt assets/src/obj-jacket-real.png & g obj-ring-sketch 1600x1600 tools/prompts/sketch.txt assets/src/obj-ring-real.png & wait )
for k in drone speaker; do g obj-$k-exploded 1600x1600 tools/prompts/$k-exploded.txt assets/src/obj-$k-real.png & done; wait
for k in plush flask; do g obj-$k-exploded 1600x1600 tools/prompts/$k-exploded.txt assets/src/obj-$k-real.png & done; wait
for k in jacket ring; do g obj-$k-exploded 1600x1600 tools/prompts/$k-exploded.txt assets/src/obj-$k-real.png & done; wait
echo BATCH-DONE
