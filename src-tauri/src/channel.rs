//! Lệnh cho giao diện dùng bộ kết nối Secure Gateway (src/services/channelState.js, src/auth/secureChannel.js).
//! Lệnh chạy ngoài luồng giao diện (async): kho khóa của Linux có thể hỏi mật khẩu.
use secure_channel::{Certificates, ChannelKey, Connector, Invited, Options, Status};
use tauri::{Emitter, Manager, State};

type Reply<T> = Result<T, String>;

pub fn setup(app: &mut tauri::App) -> tauri::Result<()> {
  let mut options = Options {
    dir: app.path().app_local_data_dir()?.join("secure-channel"),
    // Windows (WebView2): tauri.localhost; Linux (WebKitGTK): tauri://localhost
    origins: ["http://tauri.localhost", "https://tauri.localhost", "tauri://localhost"].map(String::from).to_vec(),
    ..Default::default()
  };
  #[cfg(feature = "channel-test")]
  {
    options.test_ca = std::env::var("SGW_TEST_CA").ok().and_then(|f| std::fs::read(f).ok());
    options.test_dns = std::env::var("SGW_TEST_DNS").ok().and_then(|a| a.parse().ok());
  }
  if cfg!(debug_assertions) {
    options.origins.push("http://localhost:5173".into());
  }
  let handle = app.handle().clone();
  app.manage(Connector::new(options, move |status| {
    let _ = handle.emit("secure-channel", status);
  }));
  Ok(())
}

#[tauri::command]
pub async fn channel_start(connector: State<'_, Connector>, gateway: String) -> Reply<Status> {
  connector.start(&gateway).await.map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn channel_stop(connector: State<'_, Connector>) {
  connector.stop();
}

#[tauri::command(async)]
pub fn channel_key(connector: State<'_, Connector>, gateway: String) -> Reply<ChannelKey> {
  connector.key(&gateway).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn channel_sign(connector: State<'_, Connector>, gateway: String, org: String, user: String, nonce: String) -> Reply<String> {
  connector.sign(&gateway, &org, &user, &nonce).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn channel_save(connector: State<'_, Connector>, gateway: String, user: String, certificates: Certificates) -> Reply<()> {
  connector.save(&gateway, &user, certificates).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn channel_forget(connector: State<'_, Connector>, gateway: String) -> Reply<()> {
  connector.forget(&gateway).map_err(|e| e.to_string())
}

/// Tệp mời do Quản trị viên cấp. apply false: chỉ đọc, để giao diện hỏi người dùng trước.
#[tauri::command(async)]
pub fn channel_invite(connector: State<'_, Connector>, text: String, apply: bool) -> Reply<Invited> {
  connector.invite(&text, apply).map_err(|e| e.to_string())
}
