#[cfg(any(windows, target_os = "linux"))]
mod channel;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  #[cfg(target_os = "linux")]
  linux_graphics::prepare();
  let builder = tauri::Builder::default();
  #[cfg(any(windows, target_os = "linux"))]
  let builder = builder.invoke_handler(tauri::generate_handler![
    channel::channel_start,
    channel::channel_stop,
    channel::channel_key,
    channel::channel_sign,
    channel::channel_save,
    channel::channel_forget,
    channel::channel_invite
  ]);
  builder
    // Liên kết ngoài (src/services/externalLinks.js) mở bằng trình duyệt mặc định
    .plugin(tauri_plugin_opener::init())
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      #[cfg(any(windows, target_os = "linux"))]
      channel::setup(app)?;
      #[cfg(target_os = "linux")]
      linux_media::enable(app)?;
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}

/// NVIDIA DGX Spark (ARM64, driver NVIDIA): WebKitGTK không tạo được bộ đệm DMA-BUF nên cửa sổ trắng. Tắt bộ dựng DMA-BUF,
/// đổi lại dựng hình chậm hơn. Máy x86_64 giữ nguyên. Người dùng đặt sẵn biến này (kể cả "0") thì ứng dụng không đổi.
#[cfg(target_os = "linux")]
mod linux_graphics {
  const DMABUF: &str = "WEBKIT_DISABLE_DMABUF_RENDERER";

  pub fn prepare() {
    let nvidia = std::path::Path::new("/proc/driver/nvidia/version").exists();
    if cfg!(target_arch = "aarch64") && nvidia && std::env::var_os(DMABUF).is_none() {
      // SAFETY: gọi đầu tiên trong run(), chưa có luồng nào khác và WebKitGTK chưa khởi động
      unsafe { std::env::set_var(DMABUF, "1") };
    }
  }
}

/// Linux: WebKitGTK mặc định tắt camera / micro (getUserMedia không có) và từ chối mọi yêu cầu quyền khi không có ai xử lý.
/// Windows (WebView2) và macOS (WKWebView) đã cho phép sẵn. Ứng dụng chỉ nạp giao diện đóng gói bên trong (liên kết ngoài mở
/// bằng trình duyệt), nên cho phép camera, micro cho FaceID và gọi thoại / video; các quyền khác (vị trí, thông báo...) giữ
/// mặc định của WebKitGTK.
#[cfg(target_os = "linux")]
mod linux_media {
  use tauri::Manager;
  use webkit2gtk::glib::prelude::*;
  use webkit2gtk::{PermissionRequestExt, SettingsExt, UserMediaPermissionRequest, WebViewExt};

  pub fn enable(app: &mut tauri::App) -> tauri::Result<()> {
    let Some(window) = app.get_webview_window("main") else {
      return Ok(());
    };
    window.with_webview(|webview| {
      let view = webview.inner();
      if let Some(settings) = WebViewExt::settings(&view) {
        settings.set_enable_media_stream(true);
        settings.set_enable_webrtc(true);
        settings.set_media_playback_requires_user_gesture(false);
      }
      view.connect_permission_request(|_, request| {
        if request.is::<UserMediaPermissionRequest>() {
          request.allow();
          true
        } else {
          false
        }
      });
    })
  }
}
