//! Khóa kênh và chứng thư của từng AI Gateway, mỗi nơi một tệp, mã hóa bằng nơi cất khóa của hệ điều hành (vault.rs).
//! Khóa riêng không rời khỏi phần Rust, giao diện chỉ nhận khóa công khai và chữ ký.
use crate::vault::Vault;
use crate::{Error, Result, now};
use base64::{Engine, engine::general_purpose::STANDARD as B64};
use p256::ecdsa::{Signature, SigningKey, signature::Signer};
use p256::pkcs8::{DecodePrivateKey, EncodePrivateKey, EncodePublicKey};
use russh::keys::ssh_key::{Certificate, PublicKey, public::KeyData};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::sync::Arc;

/// Phần `gateway` trong câu trả lời của /api/channel/certificate
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Route {
    pub org: String,
    pub zone: String,
    pub contact_points: Vec<String>,
    pub login_port: u16,
    pub work_port: u16,
    pub infra_ca: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Certificates {
    pub ssh_login: String,
    pub ssh_work: String,
    pub tls: String,
    #[serde(rename = "gateway")]
    pub route: Route,
}

/// Tệp mời do Quản trị viên cấp (AI Platform: secure_channel/invites.py): vào được cổng đăng nhập khi máy chưa có chứng thư nào.
#[derive(Deserialize)]
pub struct Invite {
    #[serde(rename = "type")]
    kind: String,
    version: u32,
    pub gateway: String,
    #[serde(default)]
    pub org_id: String,
    #[serde(default)]
    pub org_name: String,
    key: String,
    ssh_login: String,
    tls: String,
    route: Route,
}

impl Invite {
    pub fn parse(text: &str) -> Result<Self> {
        let bad = || Error::new("Tệp này không phải tệp mời của iThunder AI Workspace, hoặc đã bị sửa");
        if text.len() > 64 * 1024 {
            return Err(bad());
        }
        let invite: Self = serde_json::from_str(text.trim_start_matches('\u{feff}')).map_err(|_| bad())?;
        if invite.kind != "ithunder-invite" {
            return Err(bad());
        }
        if invite.version != 1 {
            return Err(Error::new("Tệp mời thuộc bản mới hơn: hãy cập nhật ứng dụng"));
        }
        Ok(invite)
    }
}

/// Cổng và IP của một Contact Point ở lần đọc DNS gần nhất
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Target {
    pub priority: u16,
    pub port: u16,
    pub host: String,
    pub ips: Vec<std::net::IpAddr>,
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Record {
    pub gateway: String,
    key: String, // PKCS#8 DER, base64
    #[serde(default)]
    pub certs: Option<Certificates>,
    /// Người được cấp chứng thư: máy dùng chung thì người khác đăng nhập phải xin lại
    #[serde(default)]
    pub user: String,
    /// Dùng khi DNS lỗi
    #[serde(default)]
    pub targets: Vec<Target>,
    /// `key` là khóa trong tệp mời, người cấp tệp cũng có: chỉ dùng để tới cổng đăng nhập, chứng thư của máy xin bằng `next`
    #[serde(default)]
    pub invited: bool,
    /// Khóa sinh trên máy này, thay cho `key` khi nhận được chứng thư
    #[serde(default)]
    next: Option<String>,
    /// Mã của tệp mời đã đổi được chứng thư: mở lại chính tệp đó không được xóa chứng thư đang dùng
    #[serde(default)]
    pub used_invite: String,
}

fn new_key() -> Result<String> {
    let key = loop {
        let mut seed = [0u8; 32];
        getrandom::fill(&mut seed).map_err(|e| Error::new(format!("Không sinh được khóa: {e}")))?;
        if let Ok(k) = SigningKey::from_slice(&seed) {
            break k; // hỏng chỉ khi số ngẫu nhiên nằm ngoài bậc của đường cong
        }
    };
    let der = key.to_pkcs8_der().map_err(|e| Error::new(e.to_string()))?;
    Ok(B64.encode(der.as_bytes()))
}

fn decode(key: &str) -> Result<Vec<u8>> {
    B64.decode(key).map_err(|_| Error::new("Khóa kênh đã lưu bị hỏng"))
}

fn signing(key: &str) -> Result<SigningKey> {
    SigningKey::from_pkcs8_der(&decode(key)?).map_err(|_| Error::new("Khóa kênh đã lưu bị hỏng"))
}

/// (khóa công khai SPKI base64, mã kênh) như identity/devices.py của AI Platform
fn public(key: &str) -> Result<(String, String)> {
    let der = signing(key)?.verifying_key().to_public_key_der().map_err(|e| Error::new(e.to_string()))?;
    let id: String = Sha256::digest(der.as_bytes()).iter().take(16).map(|b| format!("{b:02x}")).collect();
    Ok((B64.encode(der.as_bytes()), id))
}

/// Chứng thư SSH đúng khóa này, đúng loại, còn hạn
fn check_cert(key: &str, text: &str, role: &str) -> Result<()> {
    let cert = certificate(text)?;
    let point = signing(key)?.verifying_key().to_encoded_point(false);
    let ours = matches!(cert.public_key(), KeyData::Ecdsa(k) if k.as_sec1_bytes() == point.as_bytes());
    if !ours || !cert.valid_principals().iter().any(|p| p == role) {
        return Err(Error::new("Chứng thư không đúng với khóa của thiết bị này"));
    }
    if cert.valid_before() <= now() {
        return Err(Error::new("Chứng thư đã hết hạn"));
    }
    Ok(())
}

fn check_route(tls: &str, r: &Route) -> Result<()> {
    if !tls.contains("BEGIN CERTIFICATE") {
        return Err(Error::new("AI Platform chưa trả chứng chỉ HTTPS của thiết bị"));
    }
    if PublicKey::from_openssh(&r.infra_ca).is_err() || r.contact_points.is_empty() || r.contact_points.len() > 8
        || !r.contact_points.iter().chain([&r.zone]).all(|h| host_ok(h)) || !label_ok(&r.org)
        || r.login_port == 0 || r.work_port == 0 {
        return Err(Error::new("AI Platform khai báo Contact Point chưa đúng"));
    }
    Ok(())
}

impl Record {
    pub fn new(gateway: &str) -> Result<Self> {
        Ok(Self { gateway: gateway.into(), key: new_key()?, certs: None, user: String::new(), targets: vec![], invited: false, next: None, used_invite: String::new() })
    }

    /// Bản ghi từ tệp mời: chỉ có chặng đăng nhập (ssh_work trống coi như đã hết hạn).
    pub fn from_invite(invite: Invite) -> Result<Self> {
        let fail = |e: Error| Error::new(format!("Tệp mời không dùng được: {e}"));
        check_cert(&invite.key, &invite.ssh_login, "dang-nhap").map_err(fail)?;
        check_route(&invite.tls, &invite.route).map_err(fail)?;
        let certs = Certificates { ssh_login: invite.ssh_login, ssh_work: String::new(), tls: invite.tls, route: invite.route };
        Ok(Self { gateway: invite.gateway, key: invite.key, certs: Some(certs), user: String::new(), targets: vec![], invited: true, next: None, used_invite: String::new() })
    }

    /// Mã kênh của khóa đang dùng để nối
    pub fn id(&self) -> Result<String> {
        public(&self.key).map(|p| p.1)
    }

    /// Khóa dùng để nối kênh và xuất trình chứng chỉ HTTPS
    pub fn key_der(&self) -> Result<Vec<u8>> {
        decode(&self.key)
    }

    pub fn signing_key(&self) -> Result<SigningKey> {
        signing(&self.key)
    }

    /// Khóa dùng khi xin chứng thư: vào bằng tệp mời thì phải là khóa sinh trên máy này
    fn own(&self) -> Result<&str> {
        match (self.invited, &self.next) {
            (true, None) => Err(Error::new("Chưa có khóa kênh")),
            (true, Some(k)) => Ok(k),
            _ => Ok(&self.key),
        }
    }

    /// true khi vừa sinh khóa, cần lưu lại
    pub fn ensure_own(&mut self) -> Result<bool> {
        let missing = self.invited && self.next.is_none();
        if missing {
            self.next = Some(new_key()?);
        }
        Ok(missing)
    }

    pub fn public(&self) -> Result<(String, String)> {
        public(self.own()?)
    }

    /// Chữ ký r || s. Thông điệp dựng tại đây: giao diện không dùng được khóa kênh để ký thứ khác.
    pub fn sign_request(&self, org: &str, user: &str, nonce: &str) -> Result<String> {
        let message = format!("iThunder-Channel:v1:{org}:{user}:{nonce}:{}", self.public()?.1);
        let sig: Signature = signing(self.own()?)?.sign(message.as_bytes());
        Ok(B64.encode(sig.to_bytes()))
    }

    /// Nhận chứng thư mới sau khi kiểm: đúng khóa kênh này, đúng loại, đường đi hợp lệ.
    pub fn accept(&mut self, certs: Certificates) -> Result<()> {
        let key = self.own()?.to_string();
        for (text, role) in [(&certs.ssh_login, "dang-nhap"), (&certs.ssh_work, "lam-viec")] {
            check_cert(&key, text, role).map_err(|e| Error::new(format!("AI Platform trả chứng thư không dùng được: {e}")))?;
        }
        check_route(&certs.tls, &certs.route)?;
        if self.certs.as_ref().map(|c| &c.route) != Some(&certs.route) {
            self.targets.clear();
        }
        if self.invited {
            (self.used_invite, self.invited, self.next) = (self.id()?, false, None);
            self.key = key;
        }
        self.certs = Some(certs);
        Ok(())
    }
}

pub fn certificate(text: &str) -> Result<Certificate> {
    Certificate::from_openssh(text.trim()).map_err(|_| Error::new("Chứng thư SSH không đọc được"))
}

fn label_ok(s: &str) -> bool {
    !s.is_empty() && s.len() <= 63 && !s.starts_with('-') && !s.ends_with('-')
        && s.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

fn host_ok(s: &str) -> bool {
    s.len() <= 200 && s.contains('.') && s.split('.').all(label_ok)
}

#[derive(Clone)]
pub struct Store {
    dir: PathBuf,
    vault: Arc<dyn Vault>,
}

impl Store {
    pub fn new(dir: impl Into<PathBuf>, vault: Arc<dyn Vault>) -> Self {
        Self { dir: dir.into(), vault }
    }

    pub fn retry(&self) {
        self.vault.retry();
    }

    fn path(&self, gateway: &str) -> PathBuf {
        let name: String = Sha256::digest(gateway.as_bytes()).iter().take(16).map(|b| format!("{b:02x}")).collect();
        self.dir.join(format!("{name}.key"))
    }

    /// None khi chưa có. Tệp hỏng hoặc của tài khoản khác trên máy thì cũng coi như chưa có: lần xin sau sinh khóa mới.
    pub fn load(&self, gateway: &str) -> Option<Record> {
        let raw = self.vault.open(&std::fs::read(self.path(gateway)).ok()?)?;
        let rec: Record = serde_json::from_slice(&raw).ok()?;
        (rec.gateway == gateway && rec.id().is_ok()).then_some(rec)
    }

    pub fn save(&self, rec: &Record) -> Result<()> {
        let fail = |e: std::io::Error| Error::new(format!("Không lưu được khóa kênh: {e}"));
        std::fs::create_dir_all(&self.dir).map_err(fail)?;
        let raw = serde_json::to_vec(rec).map_err(|e| Error::new(e.to_string()))?;
        let sealed = self.vault.seal(&raw).ok_or_else(|| Error::new("Không mở được kho khóa của máy để giữ khóa kênh. Hãy thử lại và mở khóa khi được hỏi"))?;
        let path = self.path(&rec.gateway);
        let tmp = path.with_extension(format!("{}.tmp", std::process::id()));
        write_private(&tmp, &sealed).and_then(|_| std::fs::rename(&tmp, &path)).map_err(|e| {
            let _ = std::fs::remove_file(&tmp);
            fail(e)
        })
    }

    pub fn remove(&self, gateway: &str) -> Result<()> {
        match std::fs::remove_file(self.path(gateway)) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(Error::new(format!("Không xóa được khóa kênh: {e}"))),
            _ => Ok(()),
        }
    }
}

fn write_private(path: &Path, data: &[u8]) -> std::io::Result<()> {
    use std::io::Write;
    let mut o = std::fs::OpenOptions::new();
    o.write(true).create(true).truncate(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut o, 0o600);
    let mut f = o.open(path)?;
    f.write_all(data)?;
    f.sync_all()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Connector, Options};
    use russh::keys::ssh_key::certificate::{Builder, CertType};
    use russh::keys::ssh_key::PrivateKey;

    struct Plain;
    impl Vault for Plain {
        fn seal(&self, data: &[u8]) -> Option<Vec<u8>> {
            Some(data.to_vec())
        }
        fn open(&self, data: &[u8]) -> Option<Vec<u8>> {
            Some(data.to_vec())
        }
    }

    const GW: &str = "https://ai.example.vn";

    fn ca() -> PrivateKey {
        // Khóa CA chỉ để thử, sinh cho riêng bài thử này
        let seed = russh::keys::ssh_key::private::Ed25519Keypair::from_seed(&[7; 32]);
        PrivateKey::from(seed)
    }

    fn cert(spki_key: &SigningKey, role: &str, until: u64) -> String {
        let point = spki_key.verifying_key().to_encoded_point(false);
        let data = KeyData::Ecdsa(russh::keys::ssh_key::public::EcdsaPublicKey::from_sec1_bytes(point.as_bytes()).unwrap());
        let mut b = Builder::new(vec![1; 16], data, now() - 3600, until).unwrap();
        b.cert_type(CertType::User).unwrap().valid_principal(role).unwrap();
        b.sign(&ca()).unwrap().to_openssh().unwrap()
    }

    fn route() -> Route {
        Route { org: "to-chuc-a".into(), zone: "cp.example.vn".into(), contact_points: vec!["cp1.cp.example.vn".into()], login_port: 18100, work_port: 18101,
                infra_ca: ca().public_key().to_openssh().unwrap() }
    }

    fn invite(key: &str, role: &str, until: u64) -> serde_json::Value {
        serde_json::json!({ "type": "ithunder-invite", "version": 1, "gateway": GW, "org_id": "A", "org_name": "Tổ chức A", "expires": "x", "key": key,
            "ssh_login": cert(&signing(key).unwrap(), role, until), "tls": "-----BEGIN CERTIFICATE-----", "route": serde_json::to_value(route()).unwrap() })
    }

    fn connector(name: &str) -> (Connector, Store) {
        let dir = std::env::temp_dir().join(format!("sgw-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let c = Connector::new(Options { dir: dir.clone(), vault: Some(Arc::new(Plain)), ..Default::default() }, |_| {});
        (c, Store::new(dir, Arc::new(Plain)))
    }

    /// Chứng thư AI Platform cấp cho khóa đang xin
    fn issue(c: &Connector, key: &SigningKey) -> Result<()> {
        let certs = Certificates { ssh_login: cert(key, "dang-nhap", now() + 9000), ssh_work: cert(key, "lam-viec", now() + 9000), tls: "-----BEGIN CERTIFICATE-----".into(), route: route() };
        c.save(GW, "20", certs)
    }

    #[test]
    fn invite_gives_way_to_own_key() {
        let (c, store) = connector("moi");
        let key = new_key().unwrap();
        let text = invite(&key, "dang-nhap", now() + 9000).to_string();
        assert_eq!(c.invite(&text, false).unwrap().org_name, "Tổ chức A");
        assert!(store.load(GW).is_none(), "chỉ xem thì chưa lưu");
        assert_eq!(c.invite(&format!("\u{feff}{text}"), true).unwrap().gateway, GW);
        assert!(c.sign(GW, "A", "20", "n").is_err(), "không ký bằng khóa của tệp mời");
        let mine = c.key(GW).unwrap();
        assert_ne!(mine.channel_id, public(&key).unwrap().1);
        assert_eq!(c.key(GW).unwrap().channel_id, mine.channel_id);
        c.invite(&text, true).unwrap();
        assert_eq!(c.key(GW).unwrap().channel_id, mine.channel_id, "mở lại tệp không đổi khóa đang xin");
        let rec = store.load(GW).unwrap();
        assert!(rec.invited && rec.id().unwrap() == public(&key).unwrap().1, "vẫn nối bằng khóa của tệp mời");
        assert!(issue(&c, &signing(&key).unwrap()).is_err(), "không nhận chứng thư làm việc cho khóa của tệp mời");
        issue(&c, &signing(rec.next.as_ref().unwrap()).unwrap()).unwrap();
        let rec = store.load(GW).unwrap();
        assert!(!rec.invited && rec.next.is_none() && rec.id().unwrap() == mine.channel_id && rec.user == "20");
        c.invite(&text, true).unwrap();
        assert_eq!(store.load(GW).unwrap().id().unwrap(), mine.channel_id, "tệp đã dùng không xóa chứng thư đang có");
        let other = new_key().unwrap();
        c.invite(&invite(&other, "dang-nhap", now() + 9000).to_string(), true).unwrap();
        assert!(store.load(GW).unwrap().invited, "tệp mời mới thay chứng thư cũ");
    }

    #[test]
    fn bad_invites() {
        let (c, store) = connector("hong");
        let key = new_key().unwrap();
        let good = invite(&key, "dang-nhap", now() + 9000);
        let with = |k: &str, v: serde_json::Value| { let mut x = good.clone(); x[k] = v; x.to_string() };
        let (mut port, mut host) = (good["route"].clone(), good["route"].clone());
        port["login_port"] = 0.into();
        host["contact_points"] = serde_json::json!(["x y"]);
        for (text, word) in [
            ("".into(), "không phải tệp mời"), ("{}".into(), "không phải tệp mời"), (with("type", "x".into()), "không phải tệp mời"), (with("version", 2.into()), "bản mới hơn"),
            (with("gateway", "http://ai.example.vn".into()), "Địa chỉ"), (with("gateway", "https://a@b".into()), "Địa chỉ"), (with("key", new_key().unwrap().into()), "không đúng với khóa"),
            (with("tls", "".into()), "HTTPS"), (with("route", port), "Contact Point"), (with("route", host), "Contact Point"),
            (invite(&key, "lam-viec", now() + 9000).to_string(), "không đúng với khóa"), (invite(&key, "dang-nhap", now() - 5).to_string(), "hết hạn"),
            (" ".repeat(70_000), "không phải tệp mời"),
        ] {
            let e = c.invite(&text, true).err().map(|e| e.to_string()).unwrap_or_default();
            assert!(e.contains(word), "{word}: {e}");
        }
        assert!(store.load(GW).is_none());
    }

    /// Bản ghi do 6.12.30 lưu chưa có các trường mới
    #[test]
    fn old_record() {
        let (c, store) = connector("cu");
        let rec: Record = serde_json::from_value(serde_json::json!({ "gateway": GW, "key": new_key().unwrap() })).unwrap();
        store.save(&rec).unwrap();
        assert_eq!(c.key(GW).unwrap().channel_id, rec.id().unwrap());
        assert!(c.sign(GW, "A", "1", "n").is_ok());
    }
}
