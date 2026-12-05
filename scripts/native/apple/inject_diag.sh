#!/usr/bin/env bash
# Chèn diag.js vào một thư mục giao diện đã build (dist/ hoặc ios/App/App/public): CHỈ dùng trên CI.
#   inject_diag.sh <thư mục> <LAN_URL> <LOOP_URL>
set -euo pipefail
DIR="$1"; HERE="$(cd "$(dirname "$0")" && pwd)"
sed -e "s#__LAN_URL__#$2#" -e "s#__LOOP_URL__#$3#" "$HERE/diag.js" > "$DIR/apple-diag.js"
grep -q apple-diag.js "$DIR/index.html" || sed -i.bak 's#</body>#<script src="./apple-diag.js"></script></body>#' "$DIR/index.html"
rm -f "$DIR/index.html.bak"
grep -c apple-diag.js "$DIR/index.html"
