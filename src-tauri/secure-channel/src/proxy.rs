//! Cổng 127.0.0.1 cho giao diện. Mỗi kết nối phục vụ một yêu cầu HTTP hoặc một WebSocket, rồi đi HTTPS đầu cuối tới AI Gateway trong kênh SSH.
//! Chương trình khác trên máy không dùng ké được: đường dẫn phải bắt đầu bằng mã bí mật của lần chạy này, và Origin phải là ứng dụng.
use crate::{Error, Inner, Pulse, Result, WINDOW};
use std::sync::Arc;
use std::sync::atomic::Ordering::Relaxed;
use std::time::Duration;
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt, copy};
use tokio::net::TcpStream;
use tokio::time::timeout;

const MAX_HEAD: usize = 64 << 10;
const HEAD_WAIT: Duration = Duration::from_secs(15);
const OPEN_WAIT: Duration = Duration::from_secs(12);
/// Phần thân còn đọc bỏ sau khi đã trả lời
const DRAIN: u64 = 256 << 20;
const DRAIN_WAIT: Duration = Duration::from_secs(10);

/// So sánh không để lộ vị trí sai qua thời gian
fn same(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |d, (x, y)| d | (x ^ y)) == 0
}

pub(crate) struct Head {
    /// Phần đầu gửi tới AI Gateway
    pub bytes: Vec<u8>,
    pub origin: String,
    /// Câu hỏi CORS của trình duyệt (OPTIONS): các dòng trả lời. Bộ kết nối tự trả lời vì khi kênh đứt, trình duyệt phải được phép gửi
    /// yêu cầu thật thì giao diện mới nhận được X-Sgw-Local. AI Gateway vẫn kiểm Origin ở yêu cầu thật.
    pub preflight: Option<String>,
}

/// Err((mã HTTP, Origin nếu được phép))
pub(crate) fn rewrite(head: &str, token: &str, local: &str, gateway_host: &str, origins: &[String]) -> std::result::Result<Head, u16> {
    let mut lines = head.split("\r\n");
    let mut first = lines.next().unwrap_or("").split(' ');
    let (Some(method), Some(target), Some("HTTP/1.1"), None) = (first.next(), first.next(), first.next(), first.next()) else { return Err(400) };
    if method.is_empty() || !method.bytes().all(|b| b.is_ascii_uppercase()) {
        return Err(400);
    }
    let (mut out, mut host, mut origin, mut upgrade) = (String::new(), None, None, false);
    let (mut ask_method, mut ask) = (false, String::new());
    for line in lines.filter(|l| !l.is_empty()) {
        // Dòng nối tiếp hoặc ký tự lạ: AI Gateway và bộ kết nối có thể hiểu khác nhau
        let Some((name, value)) = line.split_once(':') else { return Err(400) };
        if name.is_empty() || !name.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_".contains(&b)) || value.contains(['\r', '\n', '\0']) {
            return Err(400);
        }
        let (lower, value) = (name.to_ascii_lowercase(), value.trim());
        match lower.as_str() {
            "access-control-request-method" => { ask_method = true; ask.push_str(&format!("Access-Control-Allow-Methods: {value}\r\n")); }
            "access-control-request-headers" => ask.push_str(&format!("Access-Control-Allow-Headers: {value}\r\n")),
            "access-control-request-private-network" => ask.push_str("Access-Control-Allow-Private-Network: true\r\n"),
            "host" => { if host.replace(value.to_string()).is_some() { return Err(400) } }
            "origin" => { if origin.replace(value.to_string()).is_some() { return Err(400) } }
            "upgrade" => {
                if !value.eq_ignore_ascii_case("websocket") { return Err(400) }
                upgrade = true;
            }
            // Do nginx của kênh đặt; giao diện không được tự khai
            "connection" | "keep-alive" | "proxy-connection" | "forwarded" | "x-real-ip" | "x-sgw-device" => {}
            n if n.starts_with("x-forwarded-") => {}
            _ => out.push_str(&format!("{name}: {value}\r\n")),
        }
    }
    let path = target.strip_prefix('/').and_then(|t| t.split_at_checked(token.len()));
    let Some((sent, path)) = path.filter(|(_, p)| p.starts_with('/')) else { return Err(403) };
    let Some(origin) = origin.filter(|o| origins.contains(o)) else { return Err(403) };
    if !same(sent.as_bytes(), token.as_bytes()) || host.as_deref() != Some(local) {
        return Err(403);
    }
    let connection = if upgrade { "Upgrade: websocket\r\nConnection: Upgrade" } else { "Connection: close" };
    let bytes = format!("{method} {path} HTTP/1.1\r\nHost: {gateway_host}\r\nOrigin: {origin}\r\n{out}{connection}\r\n\r\n").into_bytes();
    Ok(Head { bytes, origin, preflight: (method == "OPTIONS" && ask_method).then_some(ask) })
}

async fn read_head(s: &mut TcpStream) -> Result<(String, Vec<u8>)> {
    let mut buf = Vec::with_capacity(4096);
    loop {
        if let Some(i) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
            let rest = buf.split_off(i + 4);
            buf.truncate(i);
            return Ok((String::from_utf8(buf).map_err(|_| Error::new("Phần đầu không hợp lệ"))?, rest));
        }
        if buf.len() > MAX_HEAD || s.read_buf(&mut buf).await.map_err(Error::io)? == 0 {
            return Err(Error::new("Phần đầu quá dài hoặc bị cắt"));
        }
    }
}

async fn refuse(s: &mut TcpStream, code: u16, origin: Option<&str>) {
    // X-Sgw-Local: yêu cầu CHƯA tới AI Gateway, giao diện gửi lại bằng đường khác mà không sợ làm hai lần
    let cors = origin.map(|o| format!("Access-Control-Allow-Origin: {o}\r\nAccess-Control-Expose-Headers: X-Sgw-Local\r\nX-Sgw-Local: down\r\n"));
    let text = format!("HTTP/1.1 {code} X\r\nContent-Length: 0\r\nCache-Control: no-store\r\nConnection: close\r\n{}\r\n", cors.unwrap_or_default());
    finish(s, &text).await;
}

/// Trả lời rồi đọc bỏ phần thân còn lại: đóng khi còn dữ liệu chưa đọc thì hệ điều hành gửi RST, trình duyệt mất luôn câu trả lời.
async fn finish(s: &mut TcpStream, text: &str) {
    if s.write_all(text.as_bytes()).await.is_ok() && s.shutdown().await.is_ok() {
        drain(s).await;
    }
}

async fn drain(r: &mut (impl AsyncRead + Unpin)) {
    let _ = timeout(DRAIN_WAIT, copy(&mut r.take(DRAIN), &mut tokio::io::sink())).await;
}

pub(crate) async fn serve(inner: Arc<Inner>, mut client: TcpStream, local: String) {
    let _ = client.set_nodelay(true);
    let Ok(Ok((head, rest))) = timeout(HEAD_WAIT, read_head(&mut client)).await else { return };
    let head = match rewrite(&head, &inner.token, &local, &inner.gateway_host, &inner.origins) {
        Ok(h) => h,
        Err(code) => return refuse(&mut client, code, None).await,
    };
    if let Some(allow) = &head.preflight {
        let text = format!("HTTP/1.1 204 No Content\r\nAccess-Control-Allow-Origin: {}\r\n{allow}Access-Control-Max-Age: 600\r\nVary: Origin\r\nConnection: close\r\n\r\n", head.origin);
        return finish(&mut client, &text).await;
    }
    let Ok(Ok((mut upstream, pulse))) = timeout(OPEN_WAIT, inner.open()).await else {
        return refuse(&mut client, 502, Some(&head.origin)).await;
    };
    // Không gửi lại được sau dòng này: AI Gateway có thể đã nhận
    let sent = async {
        upstream.write_all(&head.bytes).await?;
        upstream.write_all(&rest).await?;
        upstream.flush().await
    };
    if sent.await.is_ok() {
        relay(client, upstream, &pulse).await;
    }
}

/// Chép từng khối, gọi `moved` sau mỗi khối.
async fn pump(from: &mut (impl AsyncRead + Unpin), to: &mut (impl AsyncWrite + Unpin), mut moved: impl FnMut(usize)) -> std::io::Result<()> {
    let mut buf = vec![0u8; 16 << 10];
    loop {
        let n = from.read(&mut buf).await?;
        if n == 0 {
            return Ok(());
        }
        to.write_all(&buf[..n]).await?;
        to.flush().await?;
        moved(n);
    }
}

/// Dừng khi một trong hai phía đóng: trình duyệt hủy yêu cầu thì AI Gateway cũng phải biết để ngừng trả lời.
async fn relay(client: TcpStream, upstream: impl AsyncRead + AsyncWrite, pulse: &Pulse) {
    let (mut cr, mut cw) = client.into_split();
    let (mut ur, mut uw) = tokio::io::split(upstream);
    let (mut total, waiting) = (0u64, std::sync::atomic::AtomicU64::new(0)); // waiting: đã gửi mà chưa có câu trả lời
    let answered = tokio::select! {
        _ = pump(&mut ur, &mut cw, |_| pulse.answered(waiting.swap(0, Relaxed))) => true,
        _ = pump(&mut cr, &mut uw, |n| {
            pulse.sent(n);
            waiting.fetch_add(n as u64, Relaxed);
            total += n as u64;
            if total > WINDOW {
                pulse.flowed(); // Contact Point đã nhận bớt mới gửi tiếp được
            }
        }) => false,
    };
    let _ = timeout(Duration::from_secs(2), async { let _ = tokio::join!(cw.shutdown(), uw.shutdown()); }).await;
    if answered {
        drain(&mut cr).await; // AI Gateway trả lời sớm (vd. 413) khi trình duyệt còn đang gửi tệp
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const T: &str = "abc123";
    fn go(head: &str) -> std::result::Result<String, u16> {
        rewrite(&head.replace('\n', "\r\n"), T, "127.0.0.1:5000", "ai.example.vn", &["http://tauri.localhost".into()])
            .map(|h| String::from_utf8(h.bytes).unwrap())
    }
    const OK: &str = "\nHost: 127.0.0.1:5000\nOrigin: http://tauri.localhost";

    #[test]
    fn rewrites_request() {
        let out = go(&format!("POST /abc123/api/x?a=1 HTTP/1.1{OK}\nAuthorization: Bearer t\nContent-Length: 2\nConnection: keep-alive\nX-Forwarded-For: 1.2.3.4\nX-Sgw-Device: CN=x")).unwrap();
        assert_eq!(out, "POST /api/x?a=1 HTTP/1.1\r\nHost: ai.example.vn\r\nOrigin: http://tauri.localhost\r\nAuthorization: Bearer t\r\nContent-Length: 2\r\nConnection: close\r\n\r\n");
    }

    #[test]
    fn answers_preflight() {
        let head = |m: &str, ask: &str| rewrite(&format!("{m} /abc123/api/x HTTP/1.1{OK}{ask}").replace('\n', "\r\n"), T, "127.0.0.1:5000", "ai.example.vn", &["http://tauri.localhost".into()]).unwrap_or_else(|c| panic!("{c}")).preflight;
        let ask = "\nAccess-Control-Request-Method: PUT\nAccess-Control-Request-Headers: authorization";
        assert_eq!(head("OPTIONS", ask).unwrap(), "Access-Control-Allow-Methods: PUT\r\nAccess-Control-Allow-Headers: authorization\r\n");
        assert!(head("OPTIONS", "").is_none());
        assert!(head("GET", ask).is_none());
    }

    /// Tệp lớn gửi lên lúc bị từ chối: trình duyệt phải đọc được câu trả lời
    #[tokio::test]
    async fn refusal_survives_unread_body() {
        let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = l.local_addr().unwrap();
        let server = tokio::spawn(async move {
            let (mut s, _) = l.accept().await.unwrap();
            let mut first = [0u8; 100];
            s.read_exact(&mut first).await.unwrap();
            refuse(&mut s, 502, Some("http://tauri.localhost")).await;
        });
        let mut c = TcpStream::connect(addr).await.unwrap();
        c.write_all(&vec![0u8; 30 << 20]).await.unwrap();
        c.shutdown().await.unwrap();
        let mut text = String::new();
        c.read_to_string(&mut text).await.unwrap();
        assert!(text.contains("X-Sgw-Local: down"));
        server.await.unwrap();
    }

    #[test]
    fn keeps_websocket_upgrade() {
        let out = go(&format!("GET /abc123/ws/auth HTTP/1.1{OK}\nUpgrade: websocket\nConnection: Upgrade\nSec-WebSocket-Key: k")).unwrap();
        assert!(out.contains("Sec-WebSocket-Key: k\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n"));
    }

    #[test]
    fn refuses_others() {
        for (head, code) in [
            (format!("GET /abc124/api HTTP/1.1{OK}"), 403),
            (format!("GET /abc123 HTTP/1.1{OK}"), 403),
            (format!("GET /abc123api HTTP/1.1{OK}"), 403),
            (format!("GET /é HTTP/1.1{OK}"), 403),
            (format!("GET http://127.0.0.1:5000/abc123/api HTTP/1.1{OK}"), 403),
            ("GET /abc123/api HTTP/1.1\nHost: 127.0.0.1:5000".into(), 403),
            ("GET /abc123/api HTTP/1.1\nHost: 127.0.0.1:5000\nOrigin: https://evil.example".into(), 403),
            ("GET /abc123/api HTTP/1.1\nHost: evil.example:5000\nOrigin: http://tauri.localhost".into(), 403),
            (format!("GET /abc123/api HTTP/1.1{OK}\nHost: x"), 400),
            (format!("GET /abc123/api HTTP/1.1{OK}\n folded"), 400),
            (format!("GET /abc123/api HTTP/1.1{OK}\nContent-Length : 5"), 400),
            (format!("GET /abc123/api HTTP/1.1{OK}\nUpgrade: h2c"), 400),
            (format!("GET /abc123/api HTTP/1.0{OK}"), 400),
        ] {
            assert_eq!(go(&head).err(), Some(code), "{head}");
        }
    }
}
