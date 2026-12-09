#!/usr/bin/env bash
# Cài App.app (bản trình giả lập) lên một iPhone và một iPad giả lập, mở ứng dụng, chụp màn hình.
#   sim_shots.sh <App.app> <thư mục ảnh>
set -euo pipefail
APP="$1"; OUT="$2"; BUNDLE=vn.aitech.aiworkspace
mkdir -p "$OUT"
pick() {   # thiết bị mới nhất có tên khớp mẫu, trên runtime iOS mới nhất
  xcrun simctl list devices available -j | python3 -c '
import json, re, sys
pat = sys.argv[1]
d = json.load(sys.stdin)["devices"]
rts = sorted((k for k in d if "iOS" in k), key=lambda k: [int(x) for x in re.findall(r"\d+", k)])
for rt in reversed(rts):
    devs = [x for x in d[rt] if re.search(pat, x["name"])]
    if devs:
        print(devs[-1]["udid"], devs[-1]["name"], rt.split(".")[-1], sep="|"); break
' "$1"
}
for kind in "iPhone" "iPad"; do
  IFS='|' read -r UDID NAME RT <<<"$(pick "^$kind")"
  [ -n "${UDID:-}" ] || { echo "Không có $kind giả lập"; continue; }
  echo "== $kind: $NAME ($RT) $UDID"
  xcrun simctl boot "$UDID" 2>/dev/null || true
  xcrun simctl bootstatus "$UDID" -b
  xcrun simctl install "$UDID" "$APP"
  xcrun simctl privacy "$UDID" grant camera "$BUNDLE" 2>/dev/null || true
  xcrun simctl privacy "$UDID" grant microphone "$BUNDLE" 2>/dev/null || true
  xcrun simctl launch "$UDID" "$BUNDLE"
  sleep 25
  xcrun simctl io "$UDID" screenshot "$OUT/${kind}-$(echo "$NAME" | tr ' ()' '___').png"
  xcrun simctl ui "$UDID" appearance dark
  sleep 4
  xcrun simctl io "$UDID" screenshot "$OUT/${kind}-dark.png"
  xcrun simctl shutdown "$UDID" || true
done
ls -la "$OUT"
