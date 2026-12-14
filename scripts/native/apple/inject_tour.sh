#!/usr/bin/env bash
# Chèn tour.js (chụp màn hình sau đăng nhập với AI Gateway giả lập) vào thư mục giao diện đã build: CHỈ dùng trên CI.
#   inject_tour.sh <thư mục> <địa chỉ AI Gateway giả lập>
set -euo pipefail
DIR="$1"; HERE="$(cd "$(dirname "$0")" && pwd)"
sed -e "s#__GATEWAY__#$2#" "$HERE/tour.js" > "$DIR/apple-tour.js"
grep -q apple-tour.js "$DIR/index.html" || sed -i.bak 's#</body>#<script src="./apple-tour.js"></script></body>#' "$DIR/index.html"
rm -f "$DIR/index.html.bak"
grep -c apple-tour.js "$DIR/index.html"
