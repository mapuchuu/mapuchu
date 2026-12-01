#!/bin/sh
# Rebuild pet.min.js from pet.js and bump its ?v= number in index.html
# so browsers fetch the new file. Needs Node (npx fetches terser on first run).
set -e
cd "$(dirname "$0")"

npx --yes terser@5 pet.js --compress --mangle --output pet.min.js
node --check pet.min.js

old=$(sed -n 's/.*pet\.min\.js?v=\([0-9][0-9]*\).*/\1/p' index.html)
if [ -z "$old" ]; then
  echo "Couldn't find pet.min.js?v=N in index.html" >&2
  exit 1
fi
new=$((old + 1))
perl -pi -e "s/pet\.min\.js\?v=$old\b/pet.min.js?v=$new/" index.html

echo "pet.js $(wc -c < pet.js | tr -d ' ') bytes -> pet.min.js $(wc -c < pet.min.js | tr -d ' ') bytes"
echo "index.html now loads pet.min.js?v=$new"
