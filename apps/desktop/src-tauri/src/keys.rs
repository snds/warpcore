//! The one secret the app keeps between launches: the key that seals what a person pastes (a provider's key), in the
//! computer's own key store. The Mac's Keychain or Windows Credential Manager holds it; no file does.

/// 32 bytes, base64. `None` when there is no key store, or the person said no: Warpcore then keeps no keys at all.
/// `identifier`: the app's own, so a test build beside the real one has a key of its own.
pub fn sealing_key(identifier: &str) -> Result<String, String> {
    // Linux builds are for development only, and have no key store here.
    #[cfg(debug_assertions)]
    if let Ok(key) = std::env::var("WARPCORE_SEALING_KEY") {
        return Ok(key);
    }
    from_store(identifier)
}

#[cfg(any(target_os = "macos", windows))]
fn from_store(identifier: &str) -> Result<String, String> {
    use base64::Engine;
    let entry = keyring::Entry::new(identifier, "Warpcore key seal").map_err(|why| why.to_string())?;
    match entry.get_password() {
        Ok(key) => Ok(key),
        // Only when there is none. After any other answer, a new one would lock away every key kept so far.
        Err(keyring::Error::NoEntry) => {
            let mut bytes = [0u8; 32];
            getrandom::fill(&mut bytes).map_err(|why| why.to_string())?;
            let key = base64::engine::general_purpose::STANDARD.encode(bytes);
            entry.set_password(&key).map_err(|why| why.to_string())?;
            Ok(key)
        }
        Err(why) => Err(why.to_string()),
    }
}

#[cfg(not(any(target_os = "macos", windows)))]
fn from_store(_: &str) -> Result<String, String> {
    Err("no key store on this system".into())
}
