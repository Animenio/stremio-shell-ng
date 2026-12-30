// Bundle configuration for the existing native Windows shell.
use std::path::PathBuf;
use std::sync::OnceLock;
use url::Url;

static DATA: OnceLock<PathBuf> = OnceLock::new();

pub fn data_dir() -> Option<PathBuf> {
    DATA.get().cloned()
}

pub fn check_addon() -> bool {
    cfg!(debug_assertions) && std::env::var("HELLOVIEW_GUEST_CHECK").as_deref() == Ok("1")
}

pub const UI_ORIGIN: &str = "http://127.0.0.1:11479";
pub const IPC_PATH: &str = "//./pipe/com.helloview.desktop.";

pub fn local_server(url: &str) -> bool {
    Url::parse(url).is_ok_and(|url| {
        url.scheme() == "http"
            && url.port().is_some_and(|port| port != 0)
            && url.path() == "/"
            && url.query().is_none()
            && url.fragment().is_none()
            && matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"))
            && url.username().is_empty()
            && url.password().is_none()
    })
}

pub fn endpoint(server: Option<&str>) -> String {
    let base = format!("{UI_ORIGIN}/index.html#/");
    match server.filter(|url| local_server(url)) {
        Some(url) => {
            let encoded =
                url::form_urlencoded::byte_serialize(url.trim_end_matches('/').as_bytes())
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
            return Err(format!(
                "Remove the {name} override before launching HelloView Desktop"
            ));
        }
    }
    let exe = std::env::current_exe().map_err(|error| error.to_string())?;
    let package = exe.parent().ok_or("Cannot locate executable")?;
    let bundle = package.join("web");
    for name in [
        "stremio-runtime.exe",
        "server.js",
        "ffmpeg.exe",
        "ffprobe.exe",
    ] {
        if !package.join(name).is_file() {
            return Err(format!(
                "Manca {name}. Estrai l'intero archivio ZIP prima dell'avvio."
            ));
        }
    }
    if !package.join("helloview-local-ui.cjs").is_file() {
        return Err(
            "Missing bundled helloview-local-ui.cjs. Extract the entire package.".to_owned(),
        );
    }
    if !bundle.join("index.html").is_file() {
        return Err("Missing bundled web/index.html. Extract the entire package.".to_owned());
    }
    let base = if smoke {
        std::env::temp_dir().join(format!("HelloView-smoke-{}", uuid::Uuid::new_v4()))
    } else {
        dirs::data_local_dir()
            .ok_or("Cannot locate local application data")?
            .join("HelloViewDesktop")
    };
    let profile = base.join("WebView2");
    // Upstream server.js supports SETTINGS_PATH and merges an existing JSON
    // object into its internal defaults. Initialize only the isolated fork file,
    // never replace existing settings and never edit the official client's file.
    let server_settings = base.join("ServerSettings");
    std::fs::create_dir_all(&server_settings)
        .map_err(|error| format!("Cannot initialize HelloView server settings: {error}"))?;
    let file = server_settings.join("server-settings.json");
    match std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(file)
    {
        Ok(mut file) => {
            use std::io::Write;
            file.write_all(b"{}\n").map_err(|error| error.to_string())?;
            file.sync_all().map_err(|error| error.to_string())?;
        }
        Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {}
        Err(error) => return Err(format!("Cannot initialize the settings file: {error}")),
    }
    DATA.set(base)
        .map_err(|_| "HelloView already initialized")?;
    Ok((bundle, profile))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_loopback_server_can_be_advertised() {
        assert_eq!(
            endpoint(Some("http://127.0.0.1:11470/")),
            "http://127.0.0.1:11479/index.html#/?streamingServerUrl=http%3A%2F%2F127.0.0.1%3A11470"
        );
        assert_eq!(endpoint(None), endpoint(Some("https://example.test/")));
        assert_eq!(
            endpoint(None),
            endpoint(Some("https://localhost@example.test/"))
        );
        assert_eq!(endpoint(None), endpoint(Some("file://localhost/example")));
        for invalid in [
            "http://localhost",
            "https://127.0.0.1:11470",
            "http://127.0.0.1:11470/sub",
            "http://127.0.0.1:11470/?private=1",
            "http://127.0.0.1:11470/#fragment",
        ] {
            assert_eq!(endpoint(None), endpoint(Some(invalid)));
        }
    }
}
