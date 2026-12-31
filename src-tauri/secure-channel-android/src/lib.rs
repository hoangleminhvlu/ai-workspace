//! Cầu JNI giữa SecureChannelPlugin.java và bộ kết nối (../secure-channel). Mỗi lệnh nhận và trả một chuỗi JSON như lệnh Tauri
//! ở src-tauri/src/channel.rs. Khóa kênh được mã hóa bằng Android Keystore (ChannelVault.java).
#![cfg(target_os = "android")]
use jni::objects::{Global, JByteArray, JClass, JObject, JString, JValue};
use jni::strings::JNIStr;
use jni::{Env, EnvUnowned, JavaVM, jni_sig, jni_str};
use secure_channel::{Connector, Options, Vault};
use serde::Deserialize;
use std::sync::{Arc, OnceLock};

struct App {
    connector: Connector,
    runtime: tokio::runtime::Runtime,
}
static APP: OnceLock<App> = OnceLock::new();

/// Lớp Java giữ sẵn: luồng của Rust không tìm được lớp của ứng dụng qua FindClass
struct Java {
    vm: JavaVM,
    class: Global<JClass<'static>>,
}

impl Java {
    fn bytes(&self, method: &'static JNIStr, data: &[u8]) -> Option<Vec<u8>> {
        self.vm.attach_current_thread(|env| -> jni::errors::Result<Option<Vec<u8>>> {
            let input = env.byte_array_from_slice(data)?;
            let called = env.call_static_method(&self.class, method, jni_sig!("([B)[B"), &[JValue::Object(&input)]);
            if env.exception_check() {
                env.exception_clear();
                return Ok(None);
            }
            let out = called?.l()?;
            if out.is_null() {
                return Ok(None);
            }
            let out = env.cast_local::<JByteArray>(out)?;
            env.convert_byte_array(&out).map(Some)
        }).ok().flatten()
    }

    fn status(&self, text: &str) {
        let _ = self.vm.attach_current_thread(|env| -> jni::errors::Result<()> {
            let text = env.new_string(text)?;
            let called = env.call_static_method(&self.class, jni_str!("onStatus"), jni_sig!("(Ljava/lang/String;)V"), &[JValue::Object(&text)]);
            if env.exception_check() {
                env.exception_clear();
                return Ok(());
            }
            called.map(drop)
        });
    }
}

impl Vault for Java {
    fn seal(&self, data: &[u8]) -> Option<Vec<u8>> {
        self.bytes(jni_str!("seal"), data)
    }
    fn open(&self, data: &[u8]) -> Option<Vec<u8>> {
        self.bytes(jni_str!("open"), data)
    }
}

#[derive(Deserialize)]
struct Setup {
    dir: String,
    origin: String,
    #[cfg(feature = "channel-test")]
    test_dns: Option<String>,
}

fn start(env: &mut Env, class: JClass, context: JObject, setup: &str) -> Result<(), Box<dyn std::error::Error>> {
    if APP.get().is_some() {
        return Ok(()); // Activity được tạo lại trong cùng tiến trình
    }
    let setup: Setup = serde_json::from_str(setup)?;
    let vm = env.get_java_vm()?;
    // Đọc DNS của mạng đang dùng (hickory) và kiểm chứng chỉ bằng hệ thống (rustls-platform-verifier) đều cần Context.
    // Tham chiếu này sống suốt tiến trình.
    let kept = Box::leak(Box::new(env.new_global_ref(&context)?));
    // SAFETY: vm và kept còn hiệu lực tới khi tiến trình kết thúc; APP bảo đảm chỉ chạy một lần (init gọi từ luồng giao diện).
    unsafe { ndk_context::initialize_android_context(vm.get_raw().cast(), kept.as_raw().cast()) };
    rustls_platform_verifier::android::init_with_env(env, context)?;
    let java = Arc::new(Java { vm, class: env.new_global_ref(&class)? });
    let options = Options {
        dir: setup.dir.into(),
        origins: vec![setup.origin],
        vault: Some(java.clone()),
        #[cfg(feature = "channel-test")]
        test_dns: setup.test_dns.and_then(|a| a.parse().ok()),
        ..Default::default()
    };
    let connector = Connector::new(options, move |status| java.status(&serde_json::to_string(&status).unwrap_or_default()));
    let runtime = tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build()?;
    let _ = APP.set(App { connector, runtime });
    Ok(())
}

#[derive(Deserialize)]
struct Args {
    #[serde(default)]
    gateway: String,
    #[serde(default)]
    org: String,
    #[serde(default)]
    user: String,
    #[serde(default)]
    nonce: String,
    #[serde(default)]
    text: String,
    #[serde(default)]
    apply: bool,
    certificates: Option<secure_channel::Certificates>,
}

fn run(command: &str, args: &str) -> Result<serde_json::Value, String> {
    let app = APP.get().ok_or("Bộ kết nối chưa sẵn sàng")?;
    let a: Args = serde_json::from_str(args).map_err(|e| e.to_string())?;
    let c = &app.connector;
    let text = |e: secure_channel::Error| e.to_string();
    fn json(v: impl serde::Serialize) -> Result<serde_json::Value, String> {
        serde_json::to_value(v).map_err(|e| e.to_string())
    }
    match command {
        "channel_start" => json(app.runtime.block_on(c.start(&a.gateway)).map_err(text)?),
        "channel_stop" => json(c.stop()),
        "channel_key" => json(c.key(&a.gateway).map_err(text)?),
        "channel_sign" => json(c.sign(&a.gateway, &a.org, &a.user, &a.nonce).map_err(text)?),
        "channel_save" => json(c.save(&a.gateway, &a.user, a.certificates.ok_or("Thiếu chứng thư")?).map_err(text)?),
        "channel_forget" => json(c.forget(&a.gateway).map_err(text)?),
        "channel_invite" => json(c.invite(&a.text, a.apply).map_err(text)?),
        _ => Err("Lệnh không có".into()),
    }
}

/// Trả chuỗi rỗng khi được, lỗi thì trả nội dung lỗi: ứng dụng vẫn chạy bằng HTTPS.
#[unsafe(no_mangle)]
pub extern "system" fn Java_vn_aitech_aiworkspace_SecureChannel_init<'a>(mut env: EnvUnowned<'a>, class: JClass<'a>, context: JObject<'a>, setup: JString<'a>) -> JString<'a> {
    env.with_env(|env| -> jni::errors::Result<JString<'a>> {
        let setup = setup.try_to_string(env)?;
        let error = start(env, class, context, &setup).err().map(|e| e.to_string()).unwrap_or_default();
        env.new_string(error)
    }).resolve::<jni::errors::ThrowRuntimeExAndDefault>()
}

#[unsafe(no_mangle)]
pub extern "system" fn Java_vn_aitech_aiworkspace_SecureChannel_call<'a>(mut env: EnvUnowned<'a>, _: JClass<'a>, command: JString<'a>, args: JString<'a>) -> JString<'a> {
    env.with_env(|env| -> jni::errors::Result<JString<'a>> {
        let (command, args) = (command.try_to_string(env)?, args.try_to_string(env)?);
        let reply = match run(&command, &args) {
            Ok(value) => serde_json::json!({ "value": value }),
            Err(error) => serde_json::json!({ "error": error }),
        };
        env.new_string(reply.to_string())
    }).resolve::<jni::errors::ThrowRuntimeExAndDefault>()
}
