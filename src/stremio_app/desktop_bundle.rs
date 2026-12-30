// Bundle configuration for the existing native Windows shell.
use std::path::PathBuf;
use url::Url;

pub const HOST: &str = "helloview-desktop.test";
pub const IPC_PATH: &str = "//./pipe/com.helloview.desktop.";

pub fn local_server(url: &str) -> bool {
    Url::parse(url).is_ok_and(|url| {
        matches!(url.scheme(), "http" | "https")
            && matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"))
            && url.username().is_empty()
            && url.password().is_none()
    })
}

pub fn endpoint(server: Option<&str>) -> String {
    let base = format!("https://{HOST}/index.html#/");
    match server.filter(|url| local_server(url)) {
        Some(url) => {
            let encoded = url::form_urlencoded::byte_serialize(
                url.trim_end_matches('/').as_bytes(),
            )
            .collect::<String>();
            format!("{base}?streamingServerUrl={encoded}")
        }
        None => base,
    }
}

pub fn paths(smoke: bool) -> Result<(PathBuf, PathBuf), String> {
    for name in [
        "WEBVIEW2_USER_DATA_FOLDER",
        "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
        "WEBVIEW2_BROWSER_EXECUTABLE_FOLDER",
    ] {
        if std::env::var_os(name).is_some() {
            return Err(format!("Remove the {name} override before launching HelloView Desktop"));
        }
    }
    let exe = std::env::current_exe().map_err(|error| error.to_string())?;
    let bundle = exe.parent().ok_or("Cannot locate executable")?.join("web");
    if !bundle.join("index.html").is_file() {
        return Err("Missing bundled web/index.html. Extract the entire package.".to_owned());
    }
    // The upstream server assumes its roaming settings directory already exists
    // when persisting defaults on the first launch. Never overwrite user settings.
    let server_settings = dirs::config_dir()
        .ok_or("Cannot locate roaming application data")?
        .join("stremio")
        .join("stremio-server");
    std::fs::create_dir_all(&server_settings).map_err(|error| {
        format!("Cannot initialize the Stremio server settings directory: {error}")
    })?;
    let profile = if smoke {
        std::env::temp_dir().join(format!("HelloView-smoke-{}", uuid::Uuid::new_v4()))
    } else {
        dirs::data_local_dir()
            .ok_or("Cannot locate local application data")?
            .join("HelloViewDesktop")
            .join("WebView2")
    };
    Ok((bundle, profile))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_loopback_server_can_be_advertised() {
        assert_eq!(
            endpoint(Some("http://127.0.0.1:11470/")),
            "https://helloview-desktop.test/index.html#/?streamingServerUrl=http%3A%2F%2F127.0.0.1%3A11470"
        );
        assert_eq!(endpoint(None), endpoint(Some("https://example.test/")));
        assert_eq!(endpoint(None), endpoint(Some("https://localhost@example.test/")));
        assert_eq!(endpoint(None), endpoint(Some("file://localhost/example")));
    }
}
