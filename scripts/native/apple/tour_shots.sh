#!/usr/bin/env bash
# Chạy tour.js với AI Gateway giả lập và chụp từng trang.
#   tour_shots.sh <địa chỉ AI Gateway giả lập> <thư mục ảnh> <tiền tố tên ảnh> <lệnh chụp ... (đường dẫn ảnh thêm vào cuối)>
# Ứng dụng phải ĐANG MỞ (đã chèn tour.js): kịch bản "arm" tour, chờ ứng dụng báo từng trang rồi chụp.
set -uo pipefail
GW="$1"; OUT="$2"; PREFIX="$3"; shift 3
mkdir -p "$OUT"
state() { curl -s --max-time 5 "$GW/tour/state"; }
field() { python3 -c 'import json,sys; d=json.load(sys.stdin); print(d.get(sys.argv[1], ""))' "$1"; }
curl -s -X POST "$GW/tour/arm" >/dev/null
i=0
while :; do
  waited=0
  while :; do
    S=$(state)
    [ "$(echo "$S" | field ready)" = "$i" ] && break
    [ "$(echo "$S" | field done)" = "True" ] && { echo "Tour xong: $i trang"; curl -s -X POST "$GW/tour/disarm" >/dev/null; exit 0; }
    sleep 2; waited=$((waited + 2))
    [ $waited -ge 120 ] && { echo "Hết giờ chờ trang $i: $S"; curl -s -X POST "$GW/tour/disarm" >/dev/null; exit 1; }
  done
  NAME=$(echo "$S" | field name)
  sleep 1
  "$@" "$OUT/$PREFIX-$(printf %02d "$i")-$NAME.png" && echo "Đã chụp $PREFIX $i $NAME"
  i=$((i + 1))
  curl -s -X POST "$GW/tour/go?i=$i" >/dev/null
done
