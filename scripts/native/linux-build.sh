#!/usr/bin/env bash
# Đóng gói ứng dụng Linux (AppImage + .deb) ngay trong WSL / máy Linux, để THỬ trên chính máy này.
# Bản phát hành phải build trên CI (.github/workflows/linux.yml, Ubuntu 22.04): gói build trên hệ mới hơn cần glibc mới
# hơn và không chạy trên Ubuntu 22.04, 24.04 của người dùng.
set -euo pipefail
. "$(dirname "$0")/env.sh"
cd "$ROOT"
pkg-config --exists webkit2gtk-4.1 || { echo "Thiếu libwebkit2gtk-4.1-dev (xem docs/NATIVE_APPS.md, mục Linux)"; exit 1; }
npx tauri build --bundles appimage,deb "$@"
ls -la src-tauri/target/release/bundle/appimage/*.AppImage src-tauri/target/release/bundle/deb/*.deb
echo "Glibc của máy build: $(ldd --version | head -1 | awk '{print $NF}') (bản phát hành dùng CI, glibc 2.35)"
