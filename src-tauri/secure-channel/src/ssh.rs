//! Kênh SSH tới Contact Point: tìm cổng qua DNS SRV, chỉ nhận điểm có chứng thư do CA hạ tầng ký.
use crate::store::{Record, Route, Target, certificate};
use crate::{Error, Inner, Result, now};
use hickory_resolver::TokioResolver;
use hickory_resolver::config::{NameServerConfig, ResolverConfig};
use hickory_resolver::net::runtime::TokioRuntimeProvider;
use hickory_resolver::proto::rr::RData;
use russh::keys::PublicKeyOrCertificate;
use russh::client::{self, Handle};
use russh::keys::ssh_key::{Algorithm, Certificate, Fingerprint, HashAlg, PublicKey, certificate::CertType};
use russh::keys::{PrivateKey, PrivateKeyWithHashAlg};
use std::borrow::Cow;
use std::net::{IpAddr, SocketAddr};
use std::sync::Arc;
use std::time::Duration;
use tokio::time::timeout;

const DNS_WAIT: Duration = Duration::from_secs(5);
const TCP_WAIT: Duration = Duration::from_secs(6);
const SSH_WAIT: Duration = Duration::from_secs(12);

pub type Session = Handle<Checker>;

/// Chỉ nhận Contact Point có chứng thư máy chủ đúng tên, còn hạn, do CA hạ tầng ký. Khóa trần không bao giờ được nhận.
pub struct Checker {
    name: String,
    ca: Fingerprint,
}

impl Checker {
    fn trusts(&self, cert: &Certificate, at: u64) -> bool {
        cert.cert_type() == CertType::Host
            && cert.valid_principals().iter().any(|p| *p == self.name)
            && cert.critical_options().is_empty()
            && cert.validate_at(at, [&self.ca]).is_ok()
    }
}

impl client::Handler for Checker {
    type Error = russh::Error;
    async fn check_server_key(&mut self, key: &PublicKeyOrCertificate) -> std::result::Result<bool, Self::Error> {
        Ok(matches!(key, PublicKeyOrCertificate::Certificate(c) if self.trusts(c, now())))
    }
}

fn config() -> client::Config {
    let mut c = client::Config::default();
    c.keepalive_interval = Some(Duration::from_secs(15));
    c.keepalive_max = 2;
    c.nodelay = true;
    c.preferred.host_key_certificates = Cow::Borrowed(&[Algorithm::Ed25519]);
    c
}

fn resolver(dns: Option<SocketAddr>) -> Result<TokioResolver> {
    let fail = |e: hickory_resolver::net::NetError| Error::new(format!("Không đọc được cấu hình DNS: {e}"));
    let mut b = match dns {
        None => TokioResolver::builder_tokio().map_err(fail)?,
        Some(a) => {
            let mut ns = NameServerConfig::udp_and_tcp(a.ip());
            for c in &mut ns.connections {
                c.port = a.port();
            }
            TokioResolver::builder_with_config(ResolverConfig::from_parts(None, vec![], vec![ns]), TokioRuntimeProvider::default())
        }
    };
    b.options_mut().timeout = Duration::from_secs(2);
    b.options_mut().attempts = 2;
    b.build().map_err(fail)
}

/// DNS chỉ cho biết cổng: tên không có trong danh sách của AI Platform thì bỏ.
async fn find_srv(r: &TokioResolver, route: &Route) -> Option<Vec<Target>> {
    let name = format!("_aiws._tcp.{}.{}.", route.org, route.zone);
    let answer = timeout(DNS_WAIT, r.srv_lookup(name)).await.ok()?.ok()?;
    let mut found: Vec<_> = answer.answers().iter().filter_map(|x| match &x.data {
        RData::SRV(s) => {
            let host = s.target.to_ascii().trim_end_matches('.').to_ascii_lowercase();
            (s.port != 0 && route.contact_points.contains(&host)).then_some(Target { priority: s.priority, port: s.port, host, ips: vec![] })
        }
        _ => None,
    }).collect();
    found.sort_by_key(|t| t.priority);
    found.truncate(16);
    (!found.is_empty()).then_some(found)
}

async fn addresses(r: &TokioResolver, own_dns: bool, host: &str) -> Vec<IpAddr> {
    if let Ok(Ok(found)) = timeout(DNS_WAIT, r.lookup_ip(format!("{host}."))).await {
        return found.iter().take(4).collect();
    }
    if own_dns {
        return vec![];
    }
    match timeout(DNS_WAIT, tokio::net::lookup_host((host, 0))).await {
        Ok(Ok(found)) => found.map(|a| a.ip()).take(4).collect(),
        _ => vec![],
    }
}

pub struct Connected {
    pub session: Session,
    pub contact_point: String,
    /// Cổng và IP vừa đọc được, để ghi nhớ
    pub targets: Vec<Target>,
}

/// Contact Point đã nhận kết nối nhưng không nhận chứng thư của máy này (bị thu hồi, hết hạn, sai giờ)
pub const REJECTED: &str = "Contact Point không nhận chứng thư của thiết bị này";

/// Thử lần lượt các Contact Point theo thứ tự ưu tiên, gọi thử tới tận AI Gateway; nối được Contact Point mà AI Gateway chưa nối
/// tới điểm đó thì sang điểm kế tiếp.
pub async fn connect(rec: &Record, cert_text: &str, port_inside: u16, inner: &Inner) -> Result<Connected> {
    let route = &rec.certs.as_ref().ok_or_else(|| Error::new("Chưa có chứng thư"))?.route;
    let dns = inner.options.test_dns;
    let r = resolver(dns)?;
    let mut list = find_srv(&r, route).await.unwrap_or_else(|| rec.targets.clone());
    for i in 0..list.len() {
        // Hai cổng của một điểm (lúc đổi cổng) chỉ hỏi DNS một lần
        let found = match list[..i].iter().find(|t| t.host == list[i].host) {
            Some(t) => t.ips.clone(),
            None => addresses(&r, dns.is_some(), &list[i].host).await,
        };
        if !found.is_empty() {
            list[i].ips = found;
        } else if let Some(old) = rec.targets.iter().find(|t| t.host == list[i].host) {
            list[i].ips = old.ips.clone();
        }
    }
    if list.is_empty() {
        return Err(Error::new("Chưa tìm được cổng của Contact Point (DNS)"));
    }
    let ca = PublicKey::from_openssh(&route.infra_ca).map_err(|_| Error::new("CA hạ tầng không đọc được"))?.fingerprint(HashAlg::Sha256);
    let secret = p256::SecretKey::from(rec.signing_key()?);
    let pem = p256::pkcs8::EncodePrivateKey::to_pkcs8_pem(&secret, Default::default()).map_err(|e| Error::new(e.to_string()))?;
    let key: Arc<PrivateKey> = Arc::new(russh::keys::decode_secret_key(&pem, None).map_err(|e| Error::new(format!("Khóa kênh: {e}")))?);
    let cert = certificate(cert_text)?;
    let (config, mut why, mut rejected) = (Arc::new(config()), Error::new("Không tới được Contact Point nào"), false);
    for Target { port, host, ips, .. } in &list {
        for ip in ips {
            let Ok(Ok(tcp)) = timeout(TCP_WAIT, tokio::net::TcpStream::connect((*ip, *port))).await else { continue };
            let _ = tcp.set_nodelay(true);
            let check = Checker { name: host.clone(), ca };
            let open = async {
                let mut s = client::connect_stream(config.clone(), tcp, check).await?;
                let auth = s.authenticate_openssh_cert("sgw-device", PrivateKeyWithHashAlg::new(key.clone(), None), cert.clone()).await?;
                Ok::<_, russh::Error>((s, auth.success()))
            };
            match timeout(SSH_WAIT, open).await {
                Ok(Ok((session, true))) => match timeout(SSH_WAIT, inner.reach(&session, port_inside)).await {
                    Ok(Ok(())) => return Ok(Connected { session, contact_point: host.clone(), targets: list }),
                    Ok(Err(e)) => why = Error::new(format!("{host}: chưa tới được AI Gateway ({e})")),
                    Err(_) => why = Error::new(format!("{host}: AI Gateway trả lời quá chậm")),
                },
                Ok(Ok((_, false))) => rejected = true,
                Ok(Err(russh::Error::UnknownKey)) => why = Error::new(format!("{host} không có chứng thư hợp lệ, có thể là máy giả")),
                Ok(Err(e)) => why = Error::new(format!("{host}: {e}")),
                Err(_) => why = Error::new(format!("{host} trả lời quá chậm")),
            }
        }
    }
    // Một điểm từ chối, điểm kia không tới được: vẫn là bị từ chối, để giao diện xin chứng thư mới
    Err(if rejected { Error::new(REJECTED) } else { why })
}
