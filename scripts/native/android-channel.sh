#!/usr/bin/env bash
# Build bộ kết nối bảo mật (Rust, src-tauri/secure-channel-android) thành thư viện .so cho Android. android-build.sh tự gọi.
# ABIS="x86_64" chỉ build cho trình giả lập; CHANNEL_FEATURES=channel-test chỉ để thử LOCAL.
set -euo pipefail
. "$(dirname "$0")/env.sh"
NDK="${ANDROID_NDK_HOME:-$(ls -d "$ANDROID_HOME"/ndk/* 2>/dev/null | sort -V | tail -1)}"
[ -d "$NDK" ] || { echo "Chưa có Android NDK: sdkmanager \"ndk;29.0.14206865\""; exit 1; }
BIN="$NDK/toolchains/llvm/prebuilt/linux-x86_64/bin"
API=24   # = minSdkVersion trong android/variables.gradle
OUT="$ROOT/android/app/src/main/jniLibs"
cd "$ROOT/src-tauri/secure-channel-android"
export CARGO_TARGET_DIR="$PWD/target"
rm -rf "$OUT"
for ABI in ${ABIS:-arm64-v8a armeabi-v7a x86_64}; do
  case "$ABI" in
    arm64-v8a) T=aarch64-linux-android CC=aarch64-linux-android;;
    armeabi-v7a) T=armv7-linux-androideabi CC=armv7a-linux-androideabi;;
    x86_64) T=x86_64-linux-android CC=x86_64-linux-android;;
    *) echo "ABI lạ: $ABI"; exit 1;;
  esac
  V=${T//-/_}
  # Trang nhớ 16 KB: Android 15 trở lên cần
  env "CC_$V=$BIN/$CC$API-clang" "AR_$V=$BIN/llvm-ar" "CARGO_TARGET_${V^^}_LINKER=$BIN/$CC$API-clang" \
    "CARGO_TARGET_${V^^}_RUSTFLAGS=-C link-arg=-Wl,-z,max-page-size=16384" \
    cargo build --release --locked --target "$T" ${CHANNEL_FEATURES:+--features "$CHANNEL_FEATURES"}
  install -D -m 644 "$CARGO_TARGET_DIR/$T/release/libsecure_channel.so" "$OUT/$ABI/libsecure_channel.so"
done
ls -la "$OUT"/*/
