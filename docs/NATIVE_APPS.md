# AI Workspace: ứng dụng Windows 11, Linux, Android, iOS, macOS

Cùng một mã nguồn React/Vite (`src/`) được đóng gói thành:

| Nền tảng | Công nghệ | Thư mục | Build trong WSL |
|---|---|---|---|
| Windows 11 | Tauri 2 (WebView2) | `src-tauri/` | Có, biên dịch chéo bằng `cargo-xwin` |
| Linux x86_64, ARM64 (Ubuntu 22.04, Debian 12 trở lên; DGX OS) | Tauri 2 (WebKitGTK 4.1): AppImage, .deb | `src-tauri/` | Có, để thử; bản phát hành build trên GitHub Actions (`.github/workflows/linux.yml`, Ubuntu 22.04) |
| Android | Capacitor 8 | `android/` | Có (JDK 21 + Android SDK 36) |
| iOS, iPadOS | Capacitor 8 | `ios/` | Không: build trên GitHub Actions (`.github/workflows/apple.yml`) |
| macOS 11+ (Apple Silicon, Intel) | Tauri 2 (WKWebView) | `src-tauri/` | Không: build trên GitHub Actions |

Mã định danh ứng dụng (Windows, Linux, Android, iOS, macOS; thử nghiệm): `vn.aitech.aiworkspace`.
Phiên bản lấy theo `package.json` (hiện `6.12.9`): Tauri đọc trực tiếp; Android versionCode / iOS build ghi `61209`
(cập nhật tay trong `android/app/build.gradle` và `ios/App/App.xcodeproj/project.pbxproj` khi đổi phiên bản).

## Kết nối AI Gateway

Các ứng dụng native là "ứng dụng máy trạm" (`isClientApp()` trong `src/services/api.js`): người dùng chọn AI Gateway
trên trang Đăng nhập. Origin của từng ứng dụng đã nằm trong `CLIENT_APP_ORIGINS` của AI Platform (`config.py`):

| Nơi làm việc | Giao thức tới AI Gateway |
|---|---|
| Ngay trên DGX Spark (bản DGX) | `http://localhost` |
| LAN / WAN nội bộ (IP riêng, tên máy một nhãn, `.local`, `.lan`, `.internal`, `.corp`...) | `http://` hoặc `https://` |
| Internet, Windows, Linux, Android | Secure Contact Points khi Tổ chức bật, không thì `https://` |
| Internet, macOS, iOS | `https://` (chưa có Secure Contact Points) |

`http://` tới địa chỉ Internet bị từ chối (`normalizeGatewayUrl`). Origin của từng ứng dụng:

- Windows (Tauri): `http://tauri.localhost`
- Android: `http://localhost` (`server.androidScheme = "http"` trong `capacitor.config.json`, để gọi được AI Gateway
  On-Premise `http://IP-nội-bộ` mà không vướng Mixed Content; `usesCleartextTraffic` đã bật)
- iOS: `capacitor://localhost` (ATS: `NSAllowsLocalNetworking`, `NSAllowsArbitraryLoadsInWebContent` để WebView gọi AI Gateway
  On-Premise qua http; `normalizeGatewayUrl` vẫn bắt https cho địa chỉ Internet)
- macOS (Tauri): `tauri://localhost`; ATS và quyền camera, micro trong `src-tauri/Info.plist`

Quyền camera và micro (cho gọi thoại/video và Face ID) đã khai báo trong `AndroidManifest.xml` và `Info.plist`.

**Người dùng tự nhập địa chỉ AI Gateway**, ứng dụng không có danh sách AI Gateway / Tổ chức sẵn: lần đầu mở, trang Đăng
nhập chỉ có ô nhập địa chỉ do Quản trị viên của Tổ chức cung cấp (`https://<tên miền>` hoặc `http://<địa chỉ IP>:<cổng>`).
Kết nối được thì hiện khung Tổ chức (tên, mã, đọc từ `/api/org/info`; không phân biệt On-Premise / On-Clouds) và nút
"Nhập địa chỉ AI Gateway khác". Ô nhập che ký tự (nút mắt để xem khi gõ), chặn sao chép. Địa chỉ chỉ được ghi nhớ (một địa
chỉ, khóa `tara_gateway`) sau khi đăng nhập thành công trọn vẹn: PassCode trong thời hạn PassTime, hoặc FaceID sau khi Tổ chức
chấp nhận thiết bị (mã xác nhận Email); danh sách `tara_gateways` của bản 6.12.8 trở về trước bị xóa khi ghi nhớ. Thông báo lỗi, chú thích thanh bên, trang Tích hợp MCP không có địa chỉ; menu chuột phải mặc định của WebView bị tắt ngoài ô nhập. Bản phát hành không có
công cụ gỡ lỗi (Tauri release, `webContentsDebuggingEnabled: false`). Giới hạn: địa chỉ vẫn nằm trong bộ nhớ ứng dụng
(localStorage) trên máy và lộ qua lưu lượng mạng (DNS, kết nối TCP); bảo vệ thật sự là xác thực của AI Gateway, TLS, tường lửa / VPN.

**Cỡ chữ và phóng to trên Windows**: hai nút ở cuối thanh bên trái của AI Chat/Work và cuối danh sách hội thoại của
Trao đổi trực tuyến (`src/components/ZoomControl.jsx`, `src/services/appZoom.js`):
- **Cỡ chữ** (85% đến 175%): chỉ phóng chữ, khung và biểu tượng giữ nguyên, giống cỡ chữ hệ thống trên Android. Phím
  Ctrl Shift + / Ctrl Shift - / Ctrl Shift 0, Ctrl Shift + lăn chuột. Cách làm: biến CSS `--font-scale` trên `<html>`, các
  cỡ `text-xs` ... `text-4xl`, `text-[9px]` ... `text-[15px]` và `prose` nhân với biến này (`src/index.css`). Cỡ chữ viết
  thẳng mới (vd. `text-[14px]`) phải thêm vào danh sách đó, nếu không sẽ không đổi theo.
- **Cỡ hiển thị** (80% đến 200%): phóng cả giao diện. Phím Ctrl + / Ctrl - / Ctrl 0, Ctrl + lăn chuột (`Webview.setZoom`,
  quyền `core:webview:allow-set-webview-zoom` trong `src-tauri/capabilities/default.json`).

Hai mức được ghi nhớ trên máy. Bản Web dùng phóng to của trình duyệt; Android / iOS theo cỡ chữ của hệ điều hành.

## Lệnh

```bash
npm run native:doctor     # kiểm tra môi trường
npm run win:dev           # Vite dev (hot reload) + bản debug .exe mở trên Windows
npm run win:build         # bộ cài NSIS: src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/
npm run linux:dev         # Vite dev (hot reload) + bản debug Linux, cửa sổ hiện qua WSLg
npm run linux:build       # AppImage + .deb để thử trên máy này: src-tauri/target/release/bundle/{appimage,deb}/
npm run android:build     # APK debug: android/app/build/outputs/apk/debug/app-debug.apk
npm run android:emulator  # bật trình giả lập Android (KVM, hiện qua WSLg), cài và mở APK debug
npm run android:install   # cài APK lên thiết bị đang kết nối: trình giả lập, hoặc điện thoại qua Gỡ lỗi không dây
npm run android:release   # APK/AAB release (cần khóa ký, xem bên dưới)
npm run ios:sync          # đồng bộ dist/ vào ios/ (sau đó build trên macOS)
npm run release           # bộ phát hành dùng thử: release/<phiên bản>/ và .zip (thêm -- --copy-windows để chép vào Downloads)
```

## Bộ phát hành dùng thử (`npm run release`)

`scripts/native/release.sh` build bộ cài Windows và APK Android bản phát hành, kiểm tra chữ ký APK (không chấp nhận khóa
debug), rồi tạo `release/<phiên bản>/` (thư mục bị bỏ qua trong git):

| Tệp | Nội dung |
|---|---|
| `iThunder-AI-Workspace-<pb>-Windows-x64-setup.exe` | Bộ cài NSIS, cài cho người dùng hiện tại, chưa ký số |
| `iThunder-AI-Workspace-<pb>-Android.apk` | APK ký bằng khóa phát hành, không debuggable, tắt sao lưu dữ liệu |
| `HUONG_DAN_CAI_DAT.txt` | Hướng dẫn cho người dùng thử (mẫu: `scripts/native/release/HUONG_DAN_CAI_DAT.txt`) |
| `SHA256SUMS.txt` | Mã SHA-256 của hai tệp cài đặt |

và `release/iThunder-AI-Workspace-<pb>.zip` để gửi đi. Trước khi đóng gói, đổi phiên bản trong `package.json` và
versionCode/versionName trong `android/app/build.gradle` (script dừng nếu hai nơi khác nhau).

**Khóa ký Android** nằm NGOÀI repo: `~/.config/ithunder-signing/aiworkspace-release.jks` và
`android-release.properties` (mật khẩu), quyền 600. `android/app/build.gradle` đọc tệp này (đổi đường dẫn bằng biến
`ITHUNDER_ANDROID_SIGNING`). Mọi bản cập nhật phải ký bằng đúng khóa này, nếu không Android từ chối cài đè: hãy sao lưu
cả hai tệp ở nơi an toàn (két mật khẩu, ổ mã hóa). Dấu vân tay SHA-256 của chứng thư được in trong `HUONG_DAN_CAI_DAT.txt`.

**Windows** chưa có chứng thư ký mã: SmartScreen cảnh báo khi cài. Khi có chứng thư, khai báo
`bundle.windows.signCommand` trong `src-tauri/tauri.conf.json`.

Sau mỗi lần sửa giao diện, Android và iOS cần `npm run build` rồi `npx cap sync` (các lệnh trên đã gộp sẵn).


**Chỉ Windows, kèm tài liệu TL1** (`bash scripts/native/release.sh --windows [--copy-windows]`): build bộ cài Windows rồi tạo
`release/<pb>-Windows/` và `release/iThunder-AI-Workspace-<pb>-Windows.zip` gồm bộ cài, tài liệu Hướng dẫn sử dụng AI
Workspace (TL1, PDF, đặt tên theo số phiên bản đọc từ trang bìa), `HUONG_DAN_CAI_DAT.txt` (mẫu
`scripts/native/release/HUONG_DAN_CAI_DAT_WINDOWS.txt`) và `SHA256SUMS.txt`. TL1 lấy từ biến `TL1_PDF` (mặc định
`~/ai-reference/aios-docs/iThunder_AI_OS_TL1_Huong_dan_su_dung_AI_Workspace.pdf`). `--copy-windows` chép tệp ZIP vào
thư mục Downloads của Windows.

**Chỉ Android, kèm tài liệu TL1** (`bash scripts/native/release.sh --android [--copy-windows]`): build và ký APK bản phát
hành (cùng các kiểm tra khóa ký, `webContentsDebuggingEnabled` như trên) rồi tạo `release/<pb>-Android/` và
`release/iThunder-AI-Workspace-<pb>-Android.zip` gồm APK, TL1 (PDF), `HUONG_DAN_CAI_DAT.txt` (mẫu
`scripts/native/release/HUONG_DAN_CAI_DAT_ANDROID.txt`, có dấu vân tay chứng thư ký) và `SHA256SUMS.txt`.

## iOS, iPadOS, macOS trên GitHub Actions (Giai đoạn 1: chưa ký)

Apple chỉ cho build bằng Xcode trên macOS, nên bản Apple được build trên máy `macos-26` của GitHub (kho công khai: không
tốn phí). Quy trình `.github/workflows/apple.yml` chạy khi đẩy nhánh `apple-*`, khi PR sửa `ios/`, `src-tauri/`,
`scripts/native/apple/`, hoặc bấm Run workflow:

- **iOS**: `npm run build && npx cap sync ios`; biên dịch Release cho thiết bị thật không ký (lưu `…-iOS-unsigned.ipa`,
  chưa cài được); build Debug cho trình giả lập, chạy trên iPhone và iPad giả lập mới nhất, chụp màn hình sáng / tối.
- **macOS**: `tauri build --target universal-apple-darwin --bundles app,dmg` (Apple Silicon + Intel), lưu `.dmg`,
  `.app.zip`, `SHA256SUMS.txt`, kiến trúc (`lipo`) và Info.plist; build thêm bản Apple Silicon có chẩn đoán, mở và chụp.
- Kết quả tải về ở mục Artifacts của lần chạy (`ios-unsigned`, `macos-unsigned`, giữ 14 ngày), hoặc
  `gh run download <mã lần chạy> -R hoangleminhvlu/ai-workspace`.

Bản chạy thử (trình giả lập iOS, bản macOS chụp màn hình) được chèn `scripts/native/apple/diag.js` bằng
`inject_diag.sh`: khung chữ xanh ở cuối màn hình ghi secure context, WebCrypto + IndexedDB (khóa thiết bị FaceID), API
camera, kết quả gọi `https://aigate.is-tech.vn/api/org/info`, http IP nội bộ và http loopback (máy chủ
`diag_server.py` trên máy CI, cũng nhận báo cáo JSON in ra ở bước "Kết quả chẩn đoán"). Bản `.dmg`, `.app.zip`, `.ipa` không có chẩn đoán.

Giai đoạn 2 (cần Apple Developer Program): ký iOS, đẩy TestFlight bằng khóa API App Store Connect; ký macOS bằng
Developer ID (`src-tauri/Entitlements.plist`: camera, micro, mạng) và notarize. Chứng thư, khóa để trong GitHub Secrets.

## Linux (Tauri, WebKitGTK)

Ứng dụng Linux chạy độc lập như bản Windows: giao diện đóng gói bên trong (nguồn `tauri://localhost`, `clientKind()` =
`desktop`), gọi thẳng AI Gateway do người dùng nhập; không cần NGINX hay bản Web trên `http://localhost`. AI Platform
đã nhận nguồn `tauri://localhost` trong `CLIENT_APP_ORIGINS`.

- WebKitGTK mặc định tắt camera, micro và từ chối yêu cầu quyền: `src-tauri/src/lib.rs` (mô-đun `linux_media`) bật
  `enable-media-stream`, `enable-webrtc` và cho phép yêu cầu camera / micro (FaceID, gọi thoại / video). Các quyền khác giữ
  mặc định.
- Khóa thiết bị (CryptoKey trong IndexedDB) cần dịch vụ khóa của máy (GNOME Keyring / libsecret); không có thì ứng dụng
  quét FaceID theo kiểu kiểm tra người thật như bản Web.
- **Bản phát hành build trên CI** (`.github/workflows/linux.yml`, máy `ubuntu-22.04` và `ubuntu-22.04-arm`, glibc 2.35), chạy khi đẩy nhánh
  `linux-*`, khi PR sửa `src-tauri/`…, hoặc Run workflow. Gói build trong WSL Ubuntu 26.04 cần glibc mới hơn, không chạy trên
  Ubuntu 22.04, 24.04 của người dùng. Artifact `linux-x86_64`, `linux-aarch64` (giữ 14 ngày): AppImage, .deb, `SHA256SUMS.txt`, `glibc.txt`,
  thông tin gói, ảnh chụp ứng dụng (Xvfb) và kết quả chẩn đoán (`diag.js` như bản Apple, chỉ trong bản chạy thử).
- Đóng gói phát hành: tải artifact rồi `LINUX_DIR=<thư mục> bash scripts/native/release.sh --linux` (kiểm tra glibc
  <= 2.35, tạo `…-Linux.zip` gồm AppImage, .deb, TL1, `HUONG_DAN_CAI_DAT.txt`, `SHA256SUMS.txt` xuống dòng LF).
- **ARM64 (NVIDIA DGX Spark)**: `LINUX_DIR=<thư mục> bash scripts/native/release.sh --linux-arm64`, ra `…-Linux-arm64.zip`. Build
  ngay trên DGX Spark để thử: `npm run linux:build`. CI cài và mở gói ARM64 trên Ubuntu 24.04 (nền của DGX OS), không có GPU.
  Trên ARM64 có driver NVIDIA, `linux_graphics` (`src-tauri/src/lib.rs`) đặt `WEBKIT_DISABLE_DMABUF_RENDERER=1` để tránh cửa
  sổ trắng; đặt sẵn biến này thì ứng dụng giữ giá trị của người dùng.
- **Bản riêng cho DGX Spark** (`src/dgx/`, `.env.dgx`, `src-tauri/tauri.dgx.conf.json`): gói `i-thunder-ai-workspace-dgx`, lệnh
  `ai-workspace-dgx`, cài song song được với bản thường. AI Platform cài trên chính máy này: ứng dụng dò `http://localhost` rồi
  `http://localhost:8088`, không có ô nhập địa chỉ. Đăng nhập bằng PassCode rồi FaceID; không trình khóa thiết bị nên AI Platform
  kiểm tra người thật mỗi lần quét và không đòi mã qua Email. Quản trị viên đăng nhập xong vào trang Quản trị AI Platform
  (`/admin`) và có thanh quản trị ở mọi trang; "Làm việc" mở giao diện chung. Vai trò khác vào thẳng giao diện chung như trên các máy khác.
  `npm run dgx:dev` để phát triển, `npm run dgx:build` (trên máy ARM64) để đóng gói .deb; CI đưa gói vào `dgx/` của artifact
  `linux-aarch64`. DGX Spark không có camera sẵn: cần camera USB cho FaceID.
- Thư viện build (sudo): `libwebkit2gtk-4.1-dev libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev patchelf file`.
  Người dùng cuối: gói .deb tự kéo `libwebkit2gtk-4.1-0`; AppImage cần `libfuse2` (Ubuntu 24.04: `libfuse2t64`).

## Kết nối bảo mật qua Contact Point (Windows, Linux, Android)

Lõi viết bằng Rust, dùng chung: `src-tauri/secure-channel`. Bộ kết nối mở một cổng chỉ nghe ở `127.0.0.1`, đưa yêu cầu của ứng dụng
qua SSH tới Contact Point rồi tới AI Gateway; nội dung vẫn là HTTPS từ đầu đến cuối. Chỉ chạy khi AI Platform báo có; kênh ngắt thì ứng dụng
gửi qua HTTPS như trước. macOS, iOS chưa có.

Tổ chức đặt chế độ Tăng cường thì riêng thao tác quản trị không tự chuyển sang HTTPS: ứng dụng dừng lại và báo lý do, trừ khi đang ở mạng nội bộ
của Tổ chức (`src/services/gatewayMode.js`).

| | Gọi từ giao diện | Nơi cất khóa thiết bị |
|---|---|---|
| Windows | lệnh Tauri (`src-tauri/src/channel.rs`) | DPAPI |
| Linux | lệnh Tauri | Secret Service (GNOME Keyring, KWallet) |
| Android | plugin Capacitor `SecureChannel`, JNI ở `src-tauri/secure-channel-android` | Android Keystore |

- Máy không có nơi cất khóa thì không lưu khóa và không mở kênh, chỉ dùng HTTPS.
- Thư viện Android build bằng `scripts/native/android-channel.sh` (`android-build.sh` tự gọi), ra `android/app/src/main/jniLibs` (không đưa
  vào git). `ABIS=x86_64` để build nhanh cho trình giả lập. `CHANNEL_FEATURES=channel-test` chỉ để thử, không dùng cho bản phát hành.
- `org.rustls:rustls-platform-verifier` trong `android/app/build.gradle` phải cùng phiên bản với `rustls-platform-verifier-android` trong
  `src-tauri/secure-channel-android/Cargo.lock`.
- `res/xml/network_security_config.xml` phải giữ: thư viện trên mang theo tệp cùng tên cấm http, thiếu tệp của ứng dụng thì mất cả AI Gateway
  `http://IP-nội-bộ` lẫn cổng `127.0.0.1`.

## Toolchain trong WSL (thư mục nhà, không cần sudo)

- Rust stable + target `x86_64-pc-windows-msvc`, `cargo-xwin` (`~/.cargo`). Lần build đầu, cargo-xwin tải
  MSVC CRT và Windows SDK về `~/.cache/cargo-xwin`; việc tải này nghĩa là chấp nhận giấy phép của Microsoft.
- JDK 21 Temurin: `~/.local/opt/jdk-21`
- Android SDK: `~/Android/Sdk` (cmdline-tools, platform-tools, platforms;android-36, build-tools;36.0.0, ndk;29.0.14206865)
- Rust target Android: `aarch64-linux-android`, `armv7-linux-androideabi`, `x86_64-linux-android`
- Biến môi trường nằm trong khối "iThunder AI Workspace native toolchain" ở `~/.bashrc`

Cần cài bằng sudo cho bản Windows: `clang lld llvm nsis`.

## Ghi chú

- WSL đang ở chế độ mạng NAT: Windows gọi được `localhost:5173` của WSL, nhưng điện thoại không gọi được. Vì vậy
  Android dùng APK đã build (không dùng live reload). `adb connect` từ WSL tới điện thoại vẫn hoạt động.
- Trình giả lập Android: máy ảo `AIWorkspace_API36` (khung Pixel 7, màn hình hạ còn 720×1600 @320dpi; Android 16 /
  API 36 AOSP `default` x86_64, không có Google Play Services; RAM 2 GB), tăng tốc bằng KVM (người dùng `local` thuộc
  nhóm `kvm`; nếu nhóm chưa có hiệu lực, script tự chạy qua `sg kvm`). WSLg không có GPU thật (chỉ llvmpipe) nên đồ họa
  giả lập bằng CPU (`swiftshader_indirect`, đổi bằng `EMU_GPU=`), hiệu ứng chuyển cảnh được tắt. Khởi động mất 2 đến 3
  phút; vài phút đầu máy ảo rất chậm, có thể hiện "System UI isn't responding" (chọn Wait) và lần dò AI Gateway đầu
  tiên quá 8 giây (bấm "Thử lại"). Gỡ lỗi WebView:
  `adb forward tcp:9333 localabstract:webview_devtools_remote_<pid>` rồi mở `chrome://inspect` trên Windows.
- Biểu tượng tạm (đám mây và tia sét theo màu logo iThunder Clouds) vẽ bằng `scripts/native/icon/make_icon.py`
  (cần Pillow) vào `assets/`. Khi có biểu tượng chính thức 1024×1024, thay các tệp trong `assets/` rồi chạy
  `npx tauri icon assets/icon.png` (xóa `src-tauri/icons/android`, `src-tauri/icons/ios` sinh thừa) và
  `npx @capacitor/assets generate --android --ios --iconBackgroundColor '#061430' --splashBackgroundColor '#060b13'`.
- iOS, macOS: build trên GitHub Actions (mục trên); ký và phát hành cần tài khoản Apple Developer (Giai đoạn 2).
