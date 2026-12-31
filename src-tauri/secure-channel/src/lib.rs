//! Bộ kết nối Secure Gateway: giao diện gọi http://127.0.0.1:<cổng>/<mã>/api/..., bộ kết nối chuyển qua SSH tới Contact Point rồi HTTPS
//! đầu cuối tới nginx của AI Gateway. Contact Point chỉ thấy dữ liệu đã mã hóa. Không cần quyền quản trị, không đụng cấu hình mạng.
//!
//! Hai chặng: chứng thư `lam-viec` (12 giờ) tới cổng làm việc; hết hạn thì chứng thư `dang-nhap` (90 ngày) chỉ tới cổng đăng nhập.
mod proxy;
mod ssh;
mod store;
mod vault;

pub use store::{Certificates, Route};
use store::Invite;
pub use vault::Vault;

use rustls_platform_verifier::Verifier;
use serde::Serialize;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::pin::Pin;
use std::sync::atomic::{AtomicU64, Ordering};
use std::task::{Context, Waker};
use std::time::{Duration, Instant};
use store::{Record, Store};
use tokio::io::{AsyncRead, ReadBuf};
use tokio::net::TcpListener;
use tokio::sync::Notify;
use tokio::task::JoinHandle;
use tokio_rustls::TlsConnector;
use tokio_rustls::rustls::pki_types::{CertificateDer, PrivateKeyDer, PrivatePkcs8KeyDer, ServerName, pem::PemObject};
use tokio_rustls::rustls::{ClientConfig, crypto::ring};

#[derive(Debug, Clone)]
pub struct Error(String);
impl Error {
    pub(crate) fn new(s: impl Into<String>) -> Self {
        Self(s.into())
    }
    pub(crate) fn io(e: std::io::Error) -> Self {
        Self(e.to_string())
    }
}
impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}
impl std::error::Error for Error {}
pub type Result<T> = std::result::Result<T, Error>;

pub(crate) fn now() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

#[derive(Clone, Default)]
pub struct Options {
    /// Thư mục giữ khóa kênh
    pub dir: PathBuf,
    /// Origin của giao diện, vd. http://tauri.localhost
    pub origins: Vec<String>,
    /// Chỉ để thử LOCAL: CA của AI Gateway thử (PEM) và máy chủ DNS thử
    pub test_ca: Option<Vec<u8>>,
    pub test_dns: Option<SocketAddr>,
    /// Nơi cất khóa; None: của hệ điều hành (vault.rs)
    pub vault: Option<Arc<dyn Vault>>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Stage {
    Login,
    Work,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct Status {
    /// Tăng dần: giao diện nhận trạng thái qua hai đường (kết quả lệnh, sự kiện), bản có số nhỏ hơn bản đã nhận là bản cũ
    pub seq: u64,
    /// Địa chỉ AI Gateway đang phục vụ, "" khi không chạy
    pub gateway: String,
    /// Địa chỉ nội bộ thay cho `gateway`
    pub url: String,
    pub up: bool,
    pub stage: Option<Stage>,
    pub contact_point: String,
    /// Người được cấp chứng thư đang dùng
    pub user: String,
    /// Cần xin chứng thư mới: chứng thư làm việc đã hết hạn, còn dưới một phần ba thời hạn, hoặc bị Contact Point từ chối
    pub renew: bool,
    pub error: String,
}

static SEQ: AtomicU64 = AtomicU64::new(1);
impl Status {
    /// Gọi khi đang giữ khóa của trạng thái vừa chép, để số thứ tự đúng với thứ tự thay đổi
    fn stamped(mut self) -> Self {
        self.seq = SEQ.fetch_add(1, Ordering::SeqCst);
        self
    }
}

#[derive(Serialize)]
pub struct ChannelKey {
    pub channel_key: String,
    pub channel_id: String,
}

/// Nội dung tệp mời mà giao diện cần: hỏi người dùng rồi nối tới địa chỉ này
#[derive(Serialize)]
pub struct Invited {
    pub gateway: String,
    pub org_id: String,
    pub org_name: String,
}

type Upstream = tokio_rustls::client::TlsStream<russh::ChannelStream<russh::client::Msg>>;
type OnChange = Arc<dyn Fn(Status) + Send + Sync>;

struct Live {
    session: Arc<ssh::Session>,
    port: u16,
    /// Đường HTTPS đã bắt tay xong, chờ yêu cầu kế tiếp: mở mới tốn nhiều lượt đi về qua Contact Point
    warm: Vec<(Instant, Upstream)>,
    filling: usize,
    pulse: Arc<Pulse>,
}

/// Máy vừa ngủ dậy hoặc đổi mạng: kênh đã chết mà hệ điều hành chưa báo. Im lặng quá QUIET thì hỏi lại trước khi giao yêu cầu
const QUIET: Duration = Duration::from_secs(3);
const PING_WAIT: Duration = Duration::from_secs(3);
const DIAL_WAIT: Duration = Duration::from_secs(6);

/// Contact Point (OpenSSH) nhận tối đa chừng này của một đường khi chưa trả lời, nên dữ liệu còn xếp hàng không nhiều hơn
pub(crate) const WINDOW: u64 = 2 << 20;
/// Tốc độ gửi thấp nhất còn chờ được, byte mỗi giây (0,8 Mbit/s)
const SLOWEST: u64 = 100_000;

/// Dấu hiệu sống của một kênh. Trên mạng chậm, câu hỏi phải xếp hàng sau dữ liệu của tệp đang gửi: chỉ đếm 3 giây thì kênh tốt bị
/// coi là treo. Dữ liệu nhận về, hoặc gửi được quá WINDOW trên một đường, là bằng chứng kênh còn sống; dữ liệu gửi đi mà chưa có câu trả lời nào sau đó thì được chờ thêm.
pub(crate) struct Pulse(Mutex<Beat>);

struct Beat {
    /// Lần gần nhất Contact Point trả lời câu hỏi hoặc mở được đường
    heard: Instant,
    /// Lần gần nhất dữ liệu của một yêu cầu cho thấy phía kia còn nhận, còn gửi
    flowed: Option<Instant>,
    /// Số byte đã gửi kể từ câu trả lời gần nhất
    unproven: u64,
}

impl Pulse {
    fn new() -> Arc<Self> {
        Arc::new(Self(Mutex::new(Beat { heard: Instant::now(), flowed: None, unproven: 0 })))
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Beat> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn beat(&self) {
        self.lock().heard = Instant::now();
    }

    pub(crate) fn flowed(&self) {
        self.lock().flowed = Some(Instant::now());
    }

    /// Có câu trả lời của một yêu cầu: phần thân `sent` byte của yêu cầu đó đã tới nơi, không còn xếp hàng
    pub(crate) fn answered(&self, sent: u64) {
        let mut b = self.lock();
        (b.flowed, b.unproven) = (Some(Instant::now()), b.unproven.saturating_sub(sent));
    }

    pub(crate) fn sent(&self, bytes: usize) {
        let mut b = self.lock();
        b.unproven = (b.unproven + bytes as u64).min(WINDOW);
    }

    fn flowing(&self) -> bool {
        self.lock().flowed.is_some_and(|t| t.elapsed() < QUIET)
    }

    fn quiet(&self) -> bool {
        !self.flowing() && self.lock().heard.elapsed() > QUIET
    }

    /// Thời gian để phần đã gửi đi hết trên mạng chậm
    fn queued(&self) -> Duration {
        Duration::from_millis(self.lock().unproven * 1000 / SLOWEST)
    }

    /// Kênh im lặng thì hỏi Contact Point; nhận được dữ liệu trong lúc chờ cũng tính là trả lời.
    async fn check(&self, session: &ssh::Session) -> Result<()> {
        if !self.quiet() {
            return Ok(());
        }
        let (start, ask) = (Instant::now(), session.send_ping());
        tokio::pin!(ask);
        loop {
            tokio::select! {
                r = &mut ask => {
                    if r.is_err() || session.is_closed() {
                        break;
                    }
                    let mut b = self.lock();
                    (b.heard, b.unproven) = (Instant::now(), 0); // SSH giữ thứ tự: phần gửi trước câu hỏi đã tới nơi
                    return Ok(());
                }
                _ = tokio::time::sleep(Duration::from_millis(100)) => {
                    if self.flowing() {
                        return Ok(());
                    }
                    if start.elapsed() > PING_WAIT + self.queued() {
                        break;
                    }
                }
            }
        }
        Err(Error::new("Kênh không trả lời"))
    }

    /// Chỉ xong khi kênh đã chết
    async fn lost(&self, session: &ssh::Session) -> Error {
        loop {
            if let Err(e) = self.check(session).await {
                return e;
            }
            tokio::time::sleep(Duration::from_millis(500)).await;
        }
    }

    /// Contact Point còn trả lời mà mãi không mở được đường tới AI Gateway. Dữ liệu đang chạy hoặc còn xếp hàng thì chỉ là mạng chậm.
    async fn stuck(&self) -> Error {
        let mut since = Instant::now();
        while since.elapsed() < DIAL_WAIT {
            tokio::time::sleep(Duration::from_millis(200)).await;
            if self.flowing() || self.queued() > Duration::from_secs(1) {
                since = Instant::now();
            }
        }
        Error::new("Không mở được đường tới AI Gateway")
    }
}

/// nginx đóng đường chờ sau 60 giây
const WARM: usize = 4;
const WARM_AGE: Duration = Duration::from_secs(20);

/// Đường đang chờ còn dùng được: phía kia chưa đóng, chưa gửi gì
fn idle(up: &mut Upstream) -> bool {
    let mut byte = [0u8; 1];
    let mut buf = ReadBuf::new(&mut byte);
    Pin::new(up).poll_read(&mut Context::from_waker(Waker::noop()), &mut buf).is_pending()
}

#[derive(Default)]
struct State {
    record: Option<Record>,
    live: Option<Live>,
    /// Dùng lại giữa các kết nối (nối lại nhanh phiên HTTPS), dựng lại khi có chứng chỉ mới
    tls: Option<TlsConnector>,
    status: Status,
    rejected: bool,
}

pub(crate) struct Inner {
    token: String,
    gateway_host: String,
    origins: Vec<String>,
    server_name: ServerName<'static>,
    options: Options,
    store: Store,
    state: Mutex<State>,
    renewed: Notify,
    /// Contact Point còn nối nhưng không mở được đường tới AI Gateway
    broken: Notify,
    on_change: OnChange,
}

struct Running {
    inner: Arc<Inner>,
    tasks: Vec<JoinHandle<()>>,
    /// Đóng đường SSH cần tokio, mà lệnh của giao diện chạy ở luồng chính (ngoài tokio): thiếu thì panic, ứng dụng tắt đột ngột
    runtime: tokio::runtime::Handle,
}
impl Drop for Running {
    fn drop(&mut self) {
        let _tokio = self.runtime.enter();
        self.tasks.iter().for_each(|t| t.abort());
        self.inner.lock().live = None;
    }
}

pub struct Connector {
    options: Options,
    store: Store,
    on_change: OnChange,
    running: Mutex<Option<Running>>,
}

fn valid_until(cert: &str) -> u64 {
    store::certificate(cert).map(|c| c.valid_before()).unwrap_or(0)
}

/// (tên máy, cổng) của địa chỉ https://… ; None khi không phải https
fn https_host(gateway: &str) -> Option<(String, String)> {
    let host = gateway.strip_prefix("https://")?;
    if host.is_empty() || !host.bytes().all(|b| b.is_ascii_alphanumeric() || b".-:".contains(&b)) {
        return None; // địa chỉ có đường dẫn phụ hay IPv6: dùng HTTPS như cũ
    }
    Some((host.split(':').next()?.to_string(), host.to_string()))
}

impl Connector {
    pub fn new(options: Options, on_change: impl Fn(Status) + Send + Sync + 'static) -> Self {
        let vault = options.vault.clone().unwrap_or_else(vault::system);
        Self { store: Store::new(&options.dir, vault), options, on_change: Arc::new(on_change), running: Mutex::new(None) }
    }

    fn running(&self) -> std::sync::MutexGuard<'_, Option<Running>> {
        self.running.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn status(&self) -> Status {
        self.running().as_ref().map(|r| r.inner.status()).unwrap_or_else(|| Status::default().stamped())
    }

    /// Khóa công khai của kênh cho AI Gateway này, sinh ở lần gọi đầu.
    pub fn key(&self, gateway: &str) -> Result<ChannelKey> {
        https_host(gateway).ok_or_else(|| Error::new("Kết nối bảo mật chỉ dùng với địa chỉ https://"))?;
        let rec = match self.store.load(gateway) {
            Some(mut r) => {
                if r.ensure_own()? {
                    self.store.save(&r)?;
                }
                r
            }
            None => {
                let r = Record::new(gateway)?;
                self.store.save(&r)?;
                r
            }
        };
        let (channel_key, channel_id) = rec.public()?;
        Ok(ChannelKey { channel_key, channel_id })
    }

    /// Nhập tệp mời: máy chưa có chứng thư vào được cổng đăng nhập của AI Gateway ghi trong tệp. `apply` false: chỉ đọc và kiểm, để hỏi trước.
    pub fn invite(&self, text: &str, apply: bool) -> Result<Invited> {
        if !apply {
            self.store.retry(); // mỗi lần người dùng chọn tệp thì kho khóa được hỏi lại một lần
        }
        let invite = Invite::parse(text)?;
        https_host(&invite.gateway).ok_or_else(|| Error::new("Địa chỉ AI Gateway trong tệp mời không hợp lệ"))?;
        let info = Invited { gateway: invite.gateway.clone(), org_id: invite.org_id.clone(), org_name: invite.org_name.clone() };
        let (saved, rec) = (self.store.load(&info.gateway), Record::from_invite(invite));
        let known = |r: &Record| r.id().and_then(|_| rec.as_ref().map_err(|e| e.clone())?.id()).is_ok_and(|id| id == r.used_invite || r.id().is_ok_and(|i| i == id));
        if saved.as_ref().is_some_and(known) {
            return Ok(info); // chính tệp này đã nhập, hoặc đã đổi được chứng thư của máy
        }
        let rec = rec?;
        if apply {
            if self.status().gateway == info.gateway {
                self.stop();
            }
            self.store.save(&rec)?;
        }
        Ok(info)
    }

    pub fn sign(&self, gateway: &str, org: &str, user: &str, nonce: &str) -> Result<String> {
        self.store.load(gateway).ok_or_else(|| Error::new("Chưa có khóa kênh"))?.sign_request(org, user, nonce)
    }

    /// Lưu chứng thư vừa được cấp; kênh đang chạy dùng ngay.
    pub fn save(&self, gateway: &str, user: &str, certs: Certificates) -> Result<()> {
        let mut rec = self.store.load(gateway).ok_or_else(|| Error::new("Chưa có khóa kênh"))?;
        rec.accept(certs)?;
        rec.user = user.into();
        self.store.save(&rec)?;
        if let Some(r) = self.running().as_ref().filter(|r| r.inner.status().gateway == gateway) {
            let _tokio = r.runtime.enter();
            let mut st = r.inner.lock();
            (st.record, st.tls, st.rejected) = (Some(rec), None, false);
            if let Some(live) = st.live.as_mut() {
                live.warm.clear(); // chứng chỉ HTTPS cũ
            }
            drop(st);
            r.inner.renewed.notify_one();
            (self.on_change)(r.inner.status());
        }
        Ok(())
    }

    pub fn stop(&self) {
        let running = self.running().take();
        if running.is_some() {
            (self.on_change)(Status::default().stamped());
        }
    }

    /// Bỏ khóa và chứng thư (thiết bị bị thu hồi). Lần xin sau sinh khóa mới.
    pub fn forget(&self, gateway: &str) -> Result<()> {
        if self.status().gateway == gateway {
            self.stop();
        }
        self.store.remove(gateway)
    }

    /// Mở cổng nội bộ và giữ kênh cho AI Gateway này. Chưa từng được cấp chứng thư: trả trạng thái rỗng, không mở gì.
    pub async fn start(&self, gateway: &str) -> Result<Status> {
        let current = self.status();
        if current.gateway == gateway {
            return Ok(current);
        }
        self.stop();
        let Some((name, host)) = https_host(gateway) else { return Ok(self.status()) };
        // Kho khóa của hệ điều hành có thể hỏi mật khẩu: không giữ luồng của tokio
        let (store, address) = (self.store.clone(), gateway.to_string());
        let record = tokio::task::spawn_blocking(move || store.load(&address)).await.ok().flatten();
        let Some(record) = record.filter(|r| r.certs.is_some()) else { return Ok(self.status()) };
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.map_err(Error::io)?;
        let port = listener.local_addr().map_err(Error::io)?.port();
        let mut secret = [0u8; 32];
        getrandom::fill(&mut secret).map_err(|e| Error::new(e.to_string()))?;
        let token: String = secret.iter().map(|b| format!("{b:02x}")).collect();
        let status = Status { gateway: gateway.into(), url: format!("http://127.0.0.1:{port}/{token}"), ..Default::default() };
        let inner = Arc::new(Inner {
            token,
            gateway_host: host,
            origins: self.options.origins.clone(),
            server_name: ServerName::try_from(name).map_err(|_| Error::new("Tên máy AI Gateway không hợp lệ"))?,
            options: self.options.clone(),
            store: self.store.clone(),
            state: Mutex::new(State { record: Some(record), ..State { status, ..Default::default() } }),
            renewed: Notify::new(),
            broken: Notify::new(),
            on_change: self.on_change.clone(),
        });
        let tasks = vec![tokio::spawn(accept(inner.clone(), listener, format!("127.0.0.1:{port}"))), tokio::spawn(keep(inner.clone()))];
        let mut slot = self.running();
        *slot = Some(Running { inner: inner.clone(), tasks, runtime: tokio::runtime::Handle::current() });
        drop(slot);
        Ok(inner.status())
    }
}

impl Inner {
    fn lock(&self) -> std::sync::MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn status(&self) -> Status {
        let st = self.lock();
        let work = st.record.as_ref().and_then(|r| store::certificate(&r.certs.as_ref()?.ssh_work).ok());
        let renew = st.rejected || work.is_none_or(|c| c.valid_before().saturating_sub(now()) < c.valid_before().saturating_sub(c.valid_after()) / 3);
        let user = st.record.as_ref().map(|r| r.user.clone()).unwrap_or_default();
        Status { renew, user, ..st.status.clone() }.stamped()
    }

    fn report(&self, change: impl FnOnce(&mut State)) {
        let changed = {
            let mut st = self.lock();
            let before = (st.status.clone(), st.rejected);
            change(&mut st);
            (&st.status, st.rejected) != (&before.0, before.1)
        };
        if changed {
            (self.on_change)(self.status());
        }
    }

    /// Mở một đường HTTPS đầu cuối tới AI Gateway trong kênh SSH đang có.
    async fn open(self: &Arc<Self>) -> Result<(Upstream, Arc<Pulse>)> {
        let (session, pulse) = {
            let st = self.lock();
            let live = st.live.as_ref().filter(|l| !l.session.is_closed()).ok_or_else(|| Error::new("Kênh chưa nối"))?;
            (live.session.clone(), live.pulse.clone())
        };
        let opened = tokio::select! {
            r = self.open_on(&session, &pulse) => r,
            e = pulse.lost(&session) => Err(e),
            e = pulse.stuck() => Err(e),
        };
        if opened.is_err() {
            // Kênh đã được thay trong lúc chờ thì không báo hỏng: lỗi là của kênh cũ
            let current = self.lock().live.as_ref().is_some_and(|l| Arc::ptr_eq(&l.session, &session));
            if current {
                self.broken.notify_one();
            }
        }
        opened.map(|up| (up, pulse))
    }

    async fn open_on(self: &Arc<Self>, session: &Arc<ssh::Session>, pulse: &Pulse) -> Result<Upstream> {
        let (port, ready) = {
            let mut st = self.lock();
            let live = st.live.as_mut().filter(|l| Arc::ptr_eq(&l.session, session)).ok_or_else(|| Error::new("Kênh vừa được thay"))?;
            let mut ready = None;
            while let Some((since, mut up)) = live.warm.pop() {
                if since.elapsed() < WARM_AGE && idle(&mut up) {
                    ready = Some(up);
                    break;
                }
            }
            while live.warm.len() + live.filling < WARM {
                live.filling += 1;
                tokio::spawn(self.clone().fill(live.session.clone(), live.port));
            }
            (live.port, ready)
        };
        if let Some(up) = ready {
            // Yêu cầu đã ghi vào đường này thì không gửi lại được: phải biết chắc kênh còn sống trước
            pulse.check(session).await?;
            return Ok(up);
        }
        let tls = self.shared_tls(&mut self.lock())?;
        let up = self.dial(session, port, tls).await?;
        pulse.beat();
        Ok(up)
    }

    async fn fill(self: Arc<Self>, session: Arc<ssh::Session>, port: u16) {
        let tls = self.shared_tls(&mut self.lock());
        let opened = match &tls {
            Ok(tls) => tokio::time::timeout(Duration::from_secs(10), self.dial(&session, port, tls.clone())).await.ok().and_then(|r| r.ok()),
            Err(_) => None,
        };
        let mut st = self.lock();
        // Chứng chỉ vừa đổi trong lúc mở: bỏ đường này
        let current = matches!((&tls, &st.tls), (Ok(a), Some(b)) if Arc::ptr_eq(a.config(), b.config()));
        if let Some(live) = st.live.as_mut().filter(|l| Arc::ptr_eq(&l.session, &session)) {
            live.filling -= 1;
            if let Some(up) = opened.filter(|_| current) {
                live.warm.push((Instant::now(), up));
            }
        }
    }

    async fn reach(&self, session: &ssh::Session, port: u16) -> Result<()> {
        let tls = self.shared_tls(&mut self.lock())?;
        self.dial(session, port, tls).await.map(drop)
    }

    fn shared_tls(&self, st: &mut State) -> Result<TlsConnector> {
        if st.tls.is_none() {
            st.tls = Some(self.tls(st.record.as_ref())?);
        }
        st.tls.clone().ok_or_else(|| Error::new("Chưa có chứng thư"))
    }

    async fn dial(&self, session: &ssh::Session, port: u16, tls: TlsConnector) -> Result<Upstream> {
        let ch = session.channel_open_direct_tcpip("127.0.0.1", port.into(), "127.0.0.1", 0).await
            .map_err(|e| Error::new(format!("Contact Point không mở được đường: {e}")))?;
        tls.connect(self.server_name.clone(), ch.into_stream()).await.map_err(Error::io)
    }

    fn tls(&self, rec: Option<&Record>) -> Result<TlsConnector> {
        let fail = |e: String| Error::new(format!("HTTPS: {e}"));
        let rec = rec.ok_or_else(|| Error::new("Chưa có chứng thư"))?;
        let pem = &rec.certs.as_ref().ok_or_else(|| Error::new("Chưa có chứng thư"))?.tls;
        let chain = CertificateDer::pem_slice_iter(pem.as_bytes()).collect::<std::result::Result<Vec<_>, _>>().map_err(|e| fail(e.to_string()))?;
        let key = PrivateKeyDer::Pkcs8(PrivatePkcs8KeyDer::from(rec.key_der()?));
        // ring chưa có thuật toán kháng lượng tử; lớp SSH bên ngoài đã dùng ML-KEM. Đổi sang aws-lc cần thêm công cụ build trên Windows
        #[allow(deprecated)]
        let provider = Arc::new(ring::default_provider());
        let verifier = match &self.options.test_ca {
            None => Verifier::new(provider.clone()),
            // Android chỉ dùng kho của hệ thống: khi thử thì cài CA thử vào trình giả lập
            #[cfg(target_os = "android")]
            Some(_) => return Err(fail("không nhận CA thử trên Android".into())),
            #[cfg(not(target_os = "android"))]
            Some(ca) => Verifier::new_with_extra_roots(CertificateDer::pem_slice_iter(ca).filter_map(|c| c.ok()), provider.clone()),
        }.map_err(|e| fail(e.to_string()))?;
        // Kiểm chứng chỉ máy chủ như trình duyệt: Verifier dùng kho chứng chỉ của hệ điều hành, không bỏ qua bước nào
        let config = ClientConfig::builder_with_provider(provider).with_safe_default_protocol_versions().map_err(|e| fail(e.to_string()))?
            .dangerous().with_custom_certificate_verifier(Arc::new(verifier))
            .with_client_auth_cert(chain, key).map_err(|e| fail(e.to_string()))?;
        Ok(TlsConnector::from(Arc::new(config)))
    }
}

async fn accept(inner: Arc<Inner>, listener: TcpListener, local: String) {
    loop {
        match listener.accept().await {
            Ok((s, _)) => { tokio::spawn(proxy::serve(inner.clone(), s, local.clone())); }
            Err(_) => tokio::time::sleep(Duration::from_millis(200)).await,
        }
    }
}

/// Giữ kênh: nối lại khi đứt, chuyển từ chặng đăng nhập sang làm việc ngay khi có chứng thư mới.
async fn keep(inner: Arc<Inner>) {
    let mut wait = 1u64;
    loop {
        let Some(rec) = inner.lock().record.clone() else { return };
        let Some(certs) = rec.certs.clone() else { return };
        let choice = [(Stage::Work, &certs.ssh_work, certs.route.work_port), (Stage::Login, &certs.ssh_login, certs.route.login_port)]
            .into_iter().find(|(_, c, _)| valid_until(c) > now() + 30);
        let Some((stage, cert, port)) = choice else {
            inner.report(|st| { st.live = None; st.status.up = false; st.status.stage = None; st.status.error = "Chứng thư kết nối bảo mật đã hết hạn".into(); });
            inner.renewed.notified().await;
            continue;
        };
        match ssh::connect(&rec, cert, port, &inner).await {
            Ok(c) => {
                wait = 1;
                if c.targets != rec.targets {
                    if let Some(r) = inner.lock().record.as_mut() { r.targets = c.targets.clone(); }
                    // Đọc lại trước khi ghi: khóa đang xin chứng thư (tệp mời) chỉ có trong tệp
                    if let Some(mut r) = inner.store.load(&rec.gateway) { r.targets = c.targets; let _ = inner.store.save(&r); }
                }
                let session = Arc::new(c.session);
                let name = c.contact_point;
                inner.report(|st| {
                    st.live = Some(Live { session: session.clone(), port, warm: vec![], filling: 0, pulse: Pulse::new() });
                    st.rejected = false;
                    st.status.up = true;
                    st.status.stage = Some(stage);
                    st.status.contact_point = name;
                    st.status.error.clear();
                });
                let mut lost = false;
                let _ = tokio::time::timeout(Duration::ZERO, inner.broken.notified()).await; // tín hiệu của kênh trước
                loop {
                    tokio::select! {
                        _ = tokio::time::sleep(Duration::from_millis(500)) => {
                            if session.is_closed() { lost = true; break }
                            if let Some(live) = inner.lock().live.as_mut() { live.warm.retain(|(since, _)| since.elapsed() < WARM_AGE); }
                        }
                        _ = inner.broken.notified() => { lost = true; break },
                        // Kênh làm việc đang tốt thì giữ nguyên, chứng thư mới dùng ở lần nối sau
                        _ = inner.renewed.notified() => if stage == Stage::Login { break },
                    }
                }
                if lost {
                    inner.report(|st| { st.live = None; st.status.up = false; st.status.error = "Kênh vừa bị ngắt, đang nối lại".into(); });
                }
            }
            Err(e) => {
                inner.report(|st| { st.live = None; st.status.up = false; st.status.error = e.to_string(); st.rejected = st.status.error == ssh::REJECTED; });
                tokio::select! {
                    _ = tokio::time::sleep(Duration::from_secs(wait)) => {}
                    _ = inner.renewed.notified() => {}
                }
                wait = (wait * 2).min(30);
            }
        }
    }
}
