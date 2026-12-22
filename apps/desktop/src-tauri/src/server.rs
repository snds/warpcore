//! Finding a Warpcore server from what a person typed.
use serde::Serialize;
use std::net::IpAddr;
use std::time::Duration;
use url::{Host, Url};

#[derive(Debug, PartialEq, Eq, Clone, Copy, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Why {
    Address,
    Insecure,
    Unreachable,
    NotWarpcore,
}

/// This computer or the home network, where plain http is usual and never leaves it.
fn is_private(host: &Host<&str>) -> bool {
    match host {
        Host::Ipv4(ip) => ip.is_loopback() || ip.is_private() || in_tailscale(IpAddr::V4(*ip)),
        Host::Ipv6(ip) => ip.is_loopback() || (ip.segments()[0] & 0xfe00) == 0xfc00,
        Host::Domain(name) => *name == "localhost" || name.ends_with(".local") || !name.contains('.'),
    }
}

/// Tailscale's own range, 100.64.0.0/10: encrypted between the person's devices.
fn in_tailscale(ip: IpAddr) -> bool {
    matches!(ip, IpAddr::V4(v4) if v4.octets()[0] == 100 && (64..128).contains(&v4.octets()[1]))
}

/// The server's address from what was typed: a missing scheme is https, or http at home. Any path is dropped.
pub fn parse(typed: &str) -> Result<Url, Why> {
    let typed = typed.trim();
    if typed.is_empty() || typed.contains(char::is_whitespace) {
        return Err(Why::Address);
    }
    let bare = !typed.contains("://");
    let mut url = Url::parse(&if bare { format!("https://{typed}") } else { typed.to_owned() }).map_err(|_| Why::Address)?;
    if !matches!(url.scheme(), "http" | "https") || !url.username().is_empty() || url.password().is_some() {
        return Err(Why::Address);
    }
    let private = is_private(&url.host().ok_or(Why::Address)?);
    if bare && private {
        // From https to http, a default port stays a default port.
        url.set_scheme("http").map_err(|_| Why::Address)?;
    }
    if url.scheme() == "http" && !private {
        return Err(Why::Insecure);
    }
    url.set_path("/");
    url.set_query(None);
    url.set_fragment(None);
    Ok(url)
}

/// What a server's answer to `/build.json` says it is.
fn judge(status: u16, location: Option<&str>, body: &str) -> Result<(), Why> {
    let signs_in = (300..400).contains(&status)
        && location
            .and_then(|to| Url::parse(to).ok())
            .is_some_and(|to| to.host_str().is_some_and(|host| host.ends_with(".cloudflareaccess.com")));
    // Behind Cloudflare Access nothing else can be read before signing in, which happens in Warpcore's window.
    if signs_in {
        return Ok(());
    }
    let named = serde_json::from_str::<serde_json::Value>(body).ok().is_some_and(|it| it["build"].is_string());
    if status == 200 && named { Ok(()) } else { Err(Why::NotWarpcore) }
}

/// Asks the address whether it is Warpcore. Blocks for up to 10 seconds.
pub fn check(typed: &str) -> Result<Url, Why> {
    let url = parse(typed)?;
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(10)))
        .max_redirects(0)
        .max_redirects_will_error(false)
        .http_status_as_error(false)
        .build()
        .into();
    let asked = url.join("build.json").map_err(|_| Why::Address)?;
    let mut answer = agent.get(asked.as_str()).call().map_err(|_| Why::Unreachable)?;
    let location = answer.headers().get("location").and_then(|to| to.to_str().ok()).map(str::to_owned);
    let body = answer.body_mut().with_config().limit(4096).read_to_string().unwrap_or_default();
    judge(answer.status().as_u16(), location.as_deref(), &body)?;
    Ok(url)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};

    #[test]
    fn a_typed_name_is_https_and_a_home_address_is_http() {
        assert_eq!(parse(" warpcore.example.com ").unwrap().as_str(), "https://warpcore.example.com/");
        assert_eq!(parse("192.168.1.20:8090").unwrap().as_str(), "http://192.168.1.20:8090/");
        assert_eq!(parse("100.101.102.103:8090").unwrap().as_str(), "http://100.101.102.103:8090/");
        assert_eq!(parse("tower").unwrap().as_str(), "http://tower/");
        assert_eq!(parse("https://warpcore.example.com/c/12?x=1#y").unwrap().as_str(), "https://warpcore.example.com/");
    }

    #[test]
    fn refuses_what_is_not_an_address_and_plain_http_in_public() {
        for bad in ["", "two words", "ftp://example.com", "file:///etc/passwd", "https://me:secret@example.com"] {
            assert_eq!(parse(bad), Err(Why::Address), "{bad}");
        }
        assert_eq!(parse("http://warpcore.example.com"), Err(Why::Insecure));
        assert_eq!(parse("http://100.20.1.1"), Err(Why::Insecure));
    }

    #[test]
    fn knows_warpcore_and_its_sign_in_from_anything_else() {
        assert!(judge(200, None, r#"{"build":"abc"}"#).is_ok());
        assert!(judge(302, Some("https://snds.cloudflareaccess.com/cdn-cgi/access/login"), "").is_ok());
        assert_eq!(judge(302, Some("https://evil.example/cloudflareaccess.com"), ""), Err(Why::NotWarpcore));
        assert_eq!(judge(200, None, "<html>"), Err(Why::NotWarpcore));
        assert_eq!(judge(404, None, r#"{"build":"abc"}"#), Err(Why::NotWarpcore));
    }

    #[test]
    fn asks_a_real_server() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap().to_string();
        std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut asked = [0u8; 1024];
            let read = stream.read(&mut asked).unwrap();
            assert!(String::from_utf8_lossy(&asked[..read]).starts_with("GET /build.json "));
            stream.write_all(b"HTTP/1.1 200 OK\r\ncontent-length: 15\r\nconnection: close\r\n\r\n{\"build\":\"abc\"}").unwrap();
        });
        assert_eq!(check(&address).unwrap().as_str(), format!("http://{address}/"));
        // The listener is gone: nothing answers there now.
        assert_eq!(check(&address), Err(Why::Unreachable));
    }
}
