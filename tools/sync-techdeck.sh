#!/bin/sh
# Keep the Tech Deck on stephenong.co.uk the same version as this one.
# The Playground's techdeck/ is the source: run this after changing it, then commit and push BOTH repos.
# Copies the shared files (sketch.js, art.js, lofi.js, obstacles.js, clip.js, decks, faces, fonts, lots, stickers; the model files are already identical). Each site keeps its own index.html.
SITE="${1:-$HOME/Developer/stephenonguk.github.io}/work/techdeck"
HERE="$(cd "$(dirname "$0")/../techdeck" && pwd)"
[ -d "$SITE" ] || { echo "site repo not found at $SITE (pass its path as the first argument)"; exit 1; }
for f in sketch.js art.js lofi.js obstacles.js clip.js; do cp "$HERE/$f" "$SITE/$f"; done
for d in decks faces fonts lots stickers; do rsync -a --delete "$HERE/$d/" "$SITE/$d/"; done
echo "synced $HERE -> $SITE"
echo "now bump the ?v= on sketch.js (and lofi.js, art.js if they changed) in BOTH index.html files (and work/techdeck/?v= in the site's index.html), commit and push both repos"
