#!/bin/zsh
# Batch six: eight more popular products (robot mower, pool robot, high-speed hair dryer, portable projector, wireless lavalier mic, smart litter box, 40 oz tumbler, vinyl plush charm)
cd "~/work/equator-agent/web2"
g() { [ -f assets/src/$1.png ] && { echo "skip $1"; return; }; node tools/gen.mjs "$@"; }
run() {
  for k in "$@"; do g obj-$k-real 1600x1600 tools/prompts/$k-real.txt & done; wait
  for k in "$@"; do g obj-$k-sketch 1600x1600 tools/prompts/sketch.txt assets/src/obj-$k-real.png & done; wait
  for k in "$@"; do g obj-$k-exploded 1600x1600 tools/prompts/$k-exploded.txt assets/src/obj-$k-real.png & done; wait
  for k in "$@"; do for v in real sketch exploded; do [ -f assets/src/obj-$k-$v.png ] && sips -Z 1400 -s format jpeg -s formatOptions 86 assets/src/obj-$k-$v.png --out assets/obj/$k-$v.jpg >/dev/null; done; done
}
run mower pool dryer projector
run mic litter tumbler charm
echo BATCH6-DONE
