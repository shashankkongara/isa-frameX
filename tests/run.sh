#!/bin/bash
# Runs every test with Node (no dependencies). Usage: bash tests/run.sh
set -e
cd "$(dirname "$0")"
for t in *.test.js; do echo "== $t"; node "$t"; done
