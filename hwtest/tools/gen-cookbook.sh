#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
# Refill the generated test tables of COOKBOOK.md from catalog/tests.js (needs node).
set -e
here=$(cd "$(dirname "$0")/.." && pwd)
tmp=$(mktemp)
node "$here/engine/cli.js" doc > "$tmp"
python3 -I - "$here/COOKBOOK.md" "$tmp" <<'PY'
import sys
path, table = sys.argv[1], open(sys.argv[2]).read().strip("\n")
s = open(path).read()
a, b = "<!-- catalog:begin -->", "<!-- catalog:end -->"
i, j = s.index(a) + len(a), s.index(b)
open(path, "w").write(s[:i] + "\n" + table + "\n" + s[j:])
PY
rm -f "$tmp"
echo "COOKBOOK.md updated"
