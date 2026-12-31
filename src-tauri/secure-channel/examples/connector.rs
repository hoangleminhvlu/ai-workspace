//! Chạy bộ kết nối ngoài ứng dụng để thử. Mỗi dòng nhập là một lệnh, mỗi lệnh in một dòng JSON:
//!   invite <tệp mời> [xem] | key | sign <tổ chức> <người dùng> <nonce> | save <tệp JSON> [người dùng] | start | status | stop | forget
//! connector <thư mục khóa> <https://ai-gateway> [CA thử .pem] [DNS thử IP:cổng]
use secure_channel::{Connector, Options, Vault};
use tokio::io::{AsyncBufReadExt, BufReader, stdin};

/// Máy thử không có kho khóa: tệp chỉ có quyền 0600. Đặt VAULT=system để dùng kho khóa thật.
struct Plain;
impl Vault for Plain {
    fn seal(&self, data: &[u8]) -> Option<Vec<u8>> {
        Some(data.to_vec())
    }
    fn open(&self, data: &[u8]) -> Option<Vec<u8>> {
        Some(data.to_vec())
    }
}

fn show<T: serde::Serialize>(r: secure_channel::Result<T>) {
    println!("{}", match r {
        Ok(v) => serde_json::to_string(&v).unwrap(),
        Err(e) => serde_json::json!({ "error": e.to_string() }).to_string(),
    });
}

/// Ứng dụng gọi các lệnh này từ luồng chính, ngoài tokio: thử đúng như vậy
fn outside<T: Send>(f: impl FnOnce() -> T + Send) -> T {
    std::thread::scope(|s| s.spawn(f).join().unwrap())
}

#[tokio::main]
async fn main() {
    let a: Vec<String> = std::env::args().collect();
    let gateway = &a[2];
    let c = Connector::new(Options {
        dir: a[1].clone().into(),
        origins: vec!["http://tauri.localhost".into()],
        test_ca: a.get(3).map(|f| std::fs::read(f).unwrap()),
        test_dns: a.get(4).map(|d| d.parse().unwrap()),
        vault: (std::env::var("VAULT").as_deref() != Ok("system")).then(|| std::sync::Arc::new(Plain) as _),
    }, |s| eprintln!("{}", serde_json::to_string(&s).unwrap()));
    let mut lines = BufReader::new(stdin()).lines();
    while let Ok(Some(line)) = lines.next_line().await {
        let w: Vec<&str> = line.split_whitespace().collect();
        match w.as_slice() {
            ["key"] => show(c.key(gateway)),
            ["sign", org, user, nonce] => show(c.sign(gateway, org, user, nonce)),
            ["save", file, user @ ..] => show(outside(|| c.save(gateway, user.first().unwrap_or(&""), serde_json::from_slice(&std::fs::read(file).unwrap()).unwrap()))),
            ["invite", file, look @ ..] => show(outside(|| c.invite(&std::fs::read_to_string(file).unwrap(), look.is_empty()))),
            ["start"] => show(c.start(gateway).await),
            ["status"] => show(Ok(c.status())),
            ["stop"] => { outside(|| c.stop()); show(Ok(())) }
            ["forget"] => show(outside(|| c.forget(gateway))),
            _ => println!("?"),
        }
    }
}
