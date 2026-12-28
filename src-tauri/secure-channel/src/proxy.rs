//! Cổng 127.0.0.1 cho giao diện. Mỗi kết nối phục vụ một yêu cầu HTTP hoặc một WebSocket, rồi đi HTTPS đầu cuối tới AI Gateway trong kênh SSH.
//! Chương trình khác trên máy không dùng ké được: đường dẫn phải bắt đầu bằng mã bí mật của lần chạy này, và Origin phải là ứng dụng.
use crate::{Error, Inner, Result};
use std::sync::Arc;
use std::time::Duration;
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt, copy};
use tokio::net::TcpStream;
use tokio::time::timeout;

const MAX_HEAD: usize = 64 << 10;
const HEAD_WAIT: Duration = Duration::from_secs(15);
const OPEN_WAIT: Duration = Duration::from_secs(12);

/// So sánh không để lộ vị trí sai qua thời gian
fn same(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |d, (x, y)| d | (x ^ y)) == 0
}

pub(crate) struct Head {
    /// Phần đầu gửi tới AI Gateway
    pub bytes: Vec<u8>,
    pub origin: String,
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
    for line in lines.filter(|l| !l.is_empty()) {
        // Dòng nối tiếp hoặc ký tự lạ: AI Gateway và bộ kết nối có thể hiểu khác nhau
        let Some((name, value)) = line.split_once(':') else { return Err(400) };
        if name.is_empty() || !name.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_".contains(&b)) || value.contains(['\r', '\n', '\0']) {
            return Err(400);
        }
        let (lower, value) = (name.to_ascii_lowercase(), value.trim());
        match lower.as_str() {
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
    Ok(Head { bytes, origin })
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
    let _ = s.write_all(text.as_bytes()).await;
    let _ = s.shutdown().await;
}

pub(crate) async fn serve(inner: Arc<Inner>, mut client: TcpStream, local: String) {
    let _ = client.set_nodelay(true);
    let Ok(Ok((head, rest))) = timeout(HEAD_WAIT, read_head(&mut client)).await else { return };
    let head = match rewrite(&head, &inner.token, &local, &inner.gateway_host, &inner.origins) {
        Ok(h) => h,
        Err(code) => return refuse(&mut client, code, None).await,
    };
    let Ok(Ok(mut upstream)) = timeout(OPEN_WAIT, inner.open()).await else {
        return refuse(&mut client, 502, Some(&head.origin)).await;
    };
    // Không gửi lại được sau dòng này: AI Gateway có thể đã nhận
    let sent = async {
        upstream.write_all(&head.bytes).await?;
        upstream.write_all(&rest).await?;
        upstream.flush().await
    };
    if sent.await.is_ok() {
        relay(client, upstream).await;
    }
}

/// Dừng khi một trong hai phía đóng: trình duyệt hủy yêu cầu thì AI Gateway cũng phải biết để ngừng trả lời.
async fn relay(client: TcpStream, upstream: impl AsyncRead + AsyncWrite) {
    let (mut cr, mut cw) = client.into_split();
    let (mut ur, mut uw) = tokio::io::split(upstream);
    tokio::select! {
        _ = copy(&mut ur, &mut cw) => {}
        _ = copy(&mut cr, &mut uw) => {}
    }
    let _ = timeout(Duration::from_secs(2), async { let _ = tokio::join!(cw.shutdown(), uw.shutdown()); }).await;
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
