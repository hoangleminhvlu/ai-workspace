//! Khóa kênh và chứng thư của từng AI Gateway, mỗi nơi một tệp. Windows: mã hóa bằng DPAPI, chỉ tài khoản Windows này mở được.
//! Khóa riêng không rời khỏi phần Rust, giao diện chỉ nhận khóa công khai và chữ ký.
use crate::{Error, Result, now};
use base64::{Engine, engine::general_purpose::STANDARD as B64};
use p256::ecdsa::{Signature, SigningKey, signature::Signer};
use p256::pkcs8::{DecodePrivateKey, EncodePrivateKey, EncodePublicKey};
use russh::keys::ssh_key::{Certificate, PublicKey, public::KeyData};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};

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
}

impl Record {
    pub fn new(gateway: &str) -> Result<Self> {
        let key = loop {
            let mut seed = [0u8; 32];
            getrandom::fill(&mut seed).map_err(|e| Error::new(format!("Không sinh được khóa: {e}")))?;
            if let Ok(k) = SigningKey::from_slice(&seed) {
                break k; // hỏng chỉ khi số ngẫu nhiên nằm ngoài bậc của đường cong
            }
        };
        let der = key.to_pkcs8_der().map_err(|e| Error::new(e.to_string()))?;
        Ok(Self { gateway: gateway.into(), key: B64.encode(der.as_bytes()), certs: None, user: String::new(), targets: vec![] })
    }

    pub fn key_der(&self) -> Result<Vec<u8>> {
        B64.decode(&self.key).map_err(|_| Error::new("Khóa kênh đã lưu bị hỏng"))
    }

    pub fn signing_key(&self) -> Result<SigningKey> {
        SigningKey::from_pkcs8_der(&self.key_der()?).map_err(|_| Error::new("Khóa kênh đã lưu bị hỏng"))
    }

    fn spki(&self) -> Result<Vec<u8>> {
        let der = self.signing_key()?.verifying_key().to_public_key_der().map_err(|e| Error::new(e.to_string()))?;
        Ok(der.as_bytes().to_vec())
    }

    /// (khóa công khai SPKI base64, mã kênh) như identity/devices.py của AI Platform
    pub fn public(&self) -> Result<(String, String)> {
        let spki = self.spki()?;
        let id: String = Sha256::digest(&spki).iter().take(16).map(|b| format!("{b:02x}")).collect();
        Ok((B64.encode(spki), id))
    }

    /// Chữ ký r || s. Thông điệp dựng tại đây: giao diện không dùng được khóa kênh để ký thứ khác.
    pub fn sign_request(&self, org: &str, user: &str, nonce: &str) -> Result<String> {
        let message = format!("iThunder-Channel:v1:{org}:{user}:{nonce}:{}", self.public()?.1);
        let sig: Signature = self.signing_key()?.sign(message.as_bytes());
        Ok(B64.encode(sig.to_bytes()))
    }

    /// Nhận chứng thư mới sau khi kiểm: đúng khóa kênh này, đúng loại, đường đi hợp lệ.
    pub fn accept(&mut self, certs: Certificates) -> Result<()> {
        let point = self.signing_key()?.verifying_key().to_encoded_point(false);
        for (text, role) in [(&certs.ssh_login, "dang-nhap"), (&certs.ssh_work, "lam-viec")] {
            let cert = certificate(text)?;
            let ours = matches!(cert.public_key(), KeyData::Ecdsa(k) if k.as_sec1_bytes() == point.as_bytes());
            if !ours || !cert.valid_principals().iter().any(|p| p == role) || cert.valid_before() <= now() {
                return Err(Error::new("AI Platform trả chứng thư không đúng với thiết bị này"));
            }
        }
        if !certs.tls.contains("BEGIN CERTIFICATE") {
            return Err(Error::new("AI Platform chưa trả chứng chỉ HTTPS của thiết bị"));
        }
        let r = &certs.route;
        if PublicKey::from_openssh(&r.infra_ca).is_err() || r.contact_points.is_empty() || r.contact_points.len() > 8
            || !r.contact_points.iter().chain([&r.zone]).all(|h| host_ok(h)) || !label_ok(&r.org)
            || r.login_port == 0 || r.work_port == 0 {
            return Err(Error::new("AI Platform khai báo Contact Point chưa đúng"));
        }
        if self.certs.as_ref().map(|c| &c.route) != Some(r) {
            self.targets.clear();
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
}

impl Store {
    pub fn new(dir: impl Into<PathBuf>) -> Self {
        Self { dir: dir.into() }
    }

    fn path(&self, gateway: &str) -> PathBuf {
        let name: String = Sha256::digest(gateway.as_bytes()).iter().take(16).map(|b| format!("{b:02x}")).collect();
        self.dir.join(format!("{name}.key"))
    }

    /// None khi chưa có. Tệp hỏng hoặc của tài khoản Windows khác thì cũng coi như chưa có: lần xin sau sinh khóa mới.
    pub fn load(&self, gateway: &str) -> Option<Record> {
        let raw = protect::open(&std::fs::read(self.path(gateway)).ok()?)?;
        let rec: Record = serde_json::from_slice(&raw).ok()?;
        (rec.gateway == gateway && rec.signing_key().is_ok()).then_some(rec)
    }

    pub fn save(&self, rec: &Record) -> Result<()> {
        let fail = |e: std::io::Error| Error::new(format!("Không lưu được khóa kênh: {e}"));
        std::fs::create_dir_all(&self.dir).map_err(fail)?;
        let raw = serde_json::to_vec(rec).map_err(|e| Error::new(e.to_string()))?;
        let sealed = protect::seal(&raw).ok_or_else(|| Error::new("Windows không mã hóa được khóa kênh"))?;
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

#[cfg(windows)]
mod protect {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CRYPT_INTEGER_BLOB, CRYPTPROTECT_UI_FORBIDDEN, CryptProtectData, CryptUnprotectData,
    };

    fn call(data: &[u8], seal: bool) -> Option<Vec<u8>> {
        let input = CRYPT_INTEGER_BLOB { cbData: u32::try_from(data.len()).ok()?, pbData: data.as_ptr() as *mut u8 };
        let mut out = CRYPT_INTEGER_BLOB { cbData: 0, pbData: std::ptr::null_mut() };
        // SAFETY: input trỏ vào `data` còn sống suốt lời gọi; Windows cấp phát out, được chép ra rồi trả lại bằng LocalFree.
        unsafe {
            let ok = if seal {
                CryptProtectData(&input, std::ptr::null(), std::ptr::null(), std::ptr::null(), std::ptr::null(), CRYPTPROTECT_UI_FORBIDDEN, &mut out)
            } else {
                CryptUnprotectData(&input, std::ptr::null_mut(), std::ptr::null(), std::ptr::null(), std::ptr::null(), CRYPTPROTECT_UI_FORBIDDEN, &mut out)
            };
            if ok == 0 || out.pbData.is_null() {
                return None;
            }
            let copy = std::slice::from_raw_parts(out.pbData, out.cbData as usize).to_vec();
            LocalFree(out.pbData.cast());
            Some(copy)
        }
    }
    pub fn seal(data: &[u8]) -> Option<Vec<u8>> {
        call(data, true)
    }
    pub fn open(data: &[u8]) -> Option<Vec<u8>> {
        call(data, false)
    }
}

/// Ngoài Windows chỉ dùng để thử: tệp quyền 0600, không mã hóa.
#[cfg(not(windows))]
mod protect {
    pub fn seal(data: &[u8]) -> Option<Vec<u8>> {
        Some(data.to_vec())
    }
    pub fn open(data: &[u8]) -> Option<Vec<u8>> {
        Some(data.to_vec())
    }
}
