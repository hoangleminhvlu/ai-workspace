//! Mã hóa tệp khóa kênh bằng nơi cất khóa của hệ điều hành. Không có nơi cất khóa thì không lưu gì: ứng dụng dùng HTTPS như trước.
use std::sync::Arc;

pub trait Vault: Send + Sync {
    fn seal(&self, data: &[u8]) -> Option<Vec<u8>>;
    fn open(&self, data: &[u8]) -> Option<Vec<u8>>;
    /// Người dùng vừa tự làm việc cần kho khóa: lần từ chối trước không còn tính
    fn retry(&self) {}
}

/// Windows: DPAPI. Linux: khóa nằm trong GNOME Keyring / KWallet. Nơi khác phải đưa Vault riêng (Android: Android Keystore).
pub fn system() -> Arc<dyn Vault> {
    #[cfg(windows)]
    return Arc::new(windows::Dpapi);
    #[cfg(target_os = "linux")]
    return Arc::new(linux::SecretService::default());
    #[cfg(not(any(windows, target_os = "linux")))]
    return Arc::new(Missing);
}

#[cfg(not(any(windows, target_os = "linux")))]
struct Missing;
#[cfg(not(any(windows, target_os = "linux")))]
impl Vault for Missing {
    fn seal(&self, _: &[u8]) -> Option<Vec<u8>> {
        None
    }
    fn open(&self, _: &[u8]) -> Option<Vec<u8>> {
        None
    }
}

#[cfg(windows)]
mod windows {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CRYPT_INTEGER_BLOB, CRYPTPROTECT_UI_FORBIDDEN, CryptProtectData, CryptUnprotectData,
    };

    pub fn call(data: &[u8], seal: bool) -> Option<Vec<u8>> {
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
    /// Chỉ tài khoản Windows này mở được
    pub struct Dpapi;
    impl super::Vault for Dpapi {
        fn seal(&self, data: &[u8]) -> Option<Vec<u8>> {
            call(data, true)
        }
        fn open(&self, data: &[u8]) -> Option<Vec<u8>> {
            call(data, false)
        }
    }
}

#[cfg(target_os = "linux")]
mod linux {
    use ring::aead::{AES_256_GCM, Aad, LessSafeKey, NONCE_LEN, Nonce, UnboundKey};
    use secret_service::EncryptionType;
    use secret_service::blocking::SecretService as Service;
    use std::collections::HashMap;
    use std::sync::Mutex;
    use std::sync::mpsc::RecvTimeoutError;
    use std::time::Duration;

    const LABEL: &str = "iThunder AI Workspace: khóa kết nối bảo mật";
    const AAD: &[u8] = b"iThunder-Secure-Channel:v1";
    /// Kho khóa đang khóa thì hệ điều hành hỏi mật khẩu người dùng
    const PROMPT_WAIT: Duration = Duration::from_secs(120);

    /// Tệp khóa kênh mã hóa AES-256-GCM; khóa mã hóa nằm trong kho khóa của người đang đăng nhập (Secret Service).
    #[derive(Default)]
    pub struct SecretService(Mutex<Saved>);

    #[derive(Default)]
    enum Saved {
        #[default]
        Unknown,
        Key([u8; 32]),
        /// Người dùng đã bấm Hủy hoặc bỏ qua hộp hỏi mật khẩu: không tự hỏi lại tới khi mở lại ứng dụng, dùng HTTPS như trước
        Refused,
    }

    /// D-Bus chạy ở luồng riêng: lệnh có thể được gọi từ trong tokio, và hộp hỏi mật khẩu có thể chờ lâu
    fn fetch(create: bool) -> Saved {
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            let _ = tx.send(talk(create));
        });
        match rx.recv_timeout(PROMPT_WAIT) {
            Ok(Ok(Some(key))) => Saved::Key(key),
            Ok(Err(secret_service::Error::Prompt)) | Err(RecvTimeoutError::Timeout) => Saved::Refused,
            _ => Saved::Unknown,
        }
    }

    fn talk(create: bool) -> Result<Option<[u8; 32]>, secret_service::Error> {
        let service = Service::connect(EncryptionType::Dh)?;
        let collection = service.get_default_collection()?;
        if collection.is_locked()? {
            collection.unlock()?;
        }
        let attributes = HashMap::from([("application", "vn.aitech.aiworkspace"), ("purpose", "secure-channel")]);
        if let Some(item) = collection.search_items(attributes.clone())?.first() {
            if item.is_locked()? {
                item.unlock()?;
            }
            // Có mục mà không đọc được: không ghi đè, để người dùng còn đường xem lại trong kho khóa
            return Ok(item.get_secret()?.try_into().ok());
        }
        if !create {
            return Ok(None);
        }
        let mut key = [0u8; 32];
        if getrandom::fill(&mut key).is_err() {
            return Ok(None);
        }
        collection.create_item(LABEL, attributes, &key, false, "application/octet-stream")?;
        Ok(Some(key))
    }

    fn cipher(key: &[u8; 32]) -> Option<LessSafeKey> {
        Some(LessSafeKey::new(UnboundKey::new(&AES_256_GCM, key).ok()?))
    }

    pub fn encrypt(key: &[u8; 32], data: &[u8]) -> Option<Vec<u8>> {
        let mut nonce = [0u8; NONCE_LEN];
        getrandom::fill(&mut nonce).ok()?;
        let mut body = data.to_vec();
        cipher(key)?.seal_in_place_append_tag(Nonce::assume_unique_for_key(nonce), Aad::from(AAD), &mut body).ok()?;
        Some([nonce.as_slice(), &body].concat())
    }

    pub fn decrypt(key: &[u8; 32], data: &[u8]) -> Option<Vec<u8>> {
        let (nonce, body) = data.split_at_checked(NONCE_LEN)?;
        let mut body = body.to_vec();
        let plain = cipher(key)?.open_in_place(Nonce::try_assume_unique_for_key(nonce).ok()?, Aad::from(AAD), &mut body).ok()?;
        Some(plain.to_vec())
    }

    impl SecretService {
        fn key(&self, create: bool) -> Option<[u8; 32]> {
            self.key_from(|| fetch(create))
        }

        fn key_from(&self, fetch: impl FnOnce() -> Saved) -> Option<[u8; 32]> {
            let mut saved = self.0.lock().unwrap_or_else(|e| e.into_inner());
            if matches!(*saved, Saved::Unknown) {
                *saved = fetch();
            }
            match *saved {
                Saved::Key(key) => Some(key),
                _ => None,
            }
        }
    }

    impl super::Vault for SecretService {
        fn seal(&self, data: &[u8]) -> Option<Vec<u8>> {
            encrypt(&self.key(true)?, data)
        }
        fn open(&self, data: &[u8]) -> Option<Vec<u8>> {
            decrypt(&self.key(false)?, data)
        }
        fn retry(&self) {
            let mut saved = self.0.lock().unwrap_or_else(|e| e.into_inner());
            if matches!(*saved, Saved::Refused) {
                *saved = Saved::Unknown;
            }
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        #[test]
        fn seals_and_detects_tampering() {
            let (a, b) = ([1u8; 32], [2u8; 32]);
            let mut sealed = encrypt(&a, b"khoa").unwrap();
            assert!(!sealed.windows(4).any(|w| w == b"khoa"));
            assert_ne!(sealed, encrypt(&a, b"khoa").unwrap());
            assert_eq!(decrypt(&a, &sealed).unwrap(), b"khoa");
            assert!(decrypt(&b, &sealed).is_none());
            *sealed.last_mut().unwrap() ^= 1;
            assert!(decrypt(&a, &sealed).is_none());
            assert!(decrypt(&a, b"ngan").is_none());
        }

        #[test]
        fn asks_again_only_when_nobody_refused() {
            let vault = SecretService::default();
            assert_eq!(vault.key_from(|| Saved::Unknown), None); // chưa có kho khóa hoặc chưa có khóa: lần sau xem lại
            assert_eq!(vault.key_from(|| Saved::Key([7; 32])), Some([7; 32]));
            assert_eq!(vault.key_from(|| panic!("đã có khóa")), Some([7; 32]));

            let vault = SecretService::default();
            assert_eq!(vault.key_from(|| Saved::Refused), None);
            assert_eq!(vault.key_from(|| panic!("đã từ chối thì không hỏi lại")), None);
            crate::Vault::retry(&vault); // người dùng tự nhập tệp mời: hỏi lại
            assert_eq!(vault.key_from(|| Saved::Key([7; 32])), Some([7; 32]));
            crate::Vault::retry(&vault);
            assert_eq!(vault.key_from(|| panic!("đã có khóa")), Some([7; 32]));
        }
    }
}
