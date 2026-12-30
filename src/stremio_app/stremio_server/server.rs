use super::process::{ServerEvent, ServerProcess};
use crate::stremio_app::constants::STREMIO_SERVER_DEV_MODE;
use native_windows_gui::{self as nwg, PartialUi};
use std::{env, os::windows::process::CommandExt, process::Command, time::Duration};
use winapi::um::winbase::CREATE_NO_WINDOW;

const STARTUP_TIMEOUT: Duration = Duration::from_secs(30);

#[derive(Default)]
pub struct StremioServer {
    pub notice: nwg::Notice,
    process: Option<ServerProcess>,
    desktop_bundle: bool,
}

impl StremioServer {
    pub fn for_desktop() -> Self {
        Self {
            desktop_bundle: true,
            ..Self::default()
        }
    }

    pub fn development(&self) -> bool {
        self.process.is_none()
    }

    pub fn start(&self) {
        if let Some(process) = &self.process {
            process.start();
        }
    }

    pub fn events(&self) -> impl Iterator<Item = ServerEvent> + '_ {
        self.process.iter().flat_map(ServerProcess::events)
    }
}

fn server_command(desktop_bundle: bool) -> Result<Command, String> {
    super::job::protect_shell()
        .map_err(|error| format!("Cannot supervise Stremio child processes: {error}"))?;
    let mut path = env::current_exe()
        .map_err(|error| format!("Cannot locate the Stremio installation: {error}"))?;
    path.pop();
    let mut command = Command::new(path.join("stremio-runtime.exe"));
    if desktop_bundle {
        let base =
            crate::stremio_app::desktop_bundle::data_dir().ok_or("Missing desktop data path")?;
        command
            .current_dir(&path)
            .env("SETTINGS_PATH", base.join("ServerSettings"))
            .env("APP_PATH", base.join("Server"))
            .env("LOCALAPPDATA", &base)
            .env_remove("NO_CORS")
            .env_remove("NODE_OPTIONS")
            .arg("-r")
            .arg(path.join("helloview-local-ui.cjs"))
            .env("HELLOVIEW_LOCAL_UI_PRELOAD", "1");
    }
    command
        .arg(path.join("server.js"))
        .creation_flags(CREATE_NO_WINDOW);
    Ok(command)
}

impl PartialUi for StremioServer {
    fn build_partial<W: Into<nwg::ControlHandle>>(
        data: &mut Self,
        parent: Option<W>,
    ) -> Result<(), nwg::NwgError> {
        let parent = parent.expect("No parent window").into();
        nwg::Notice::builder()
            .parent(parent)
            .build(&mut data.notice)?;

        if env::var(STREMIO_SERVER_DEV_MODE).as_deref() != Ok("true") {
            let sender = data.notice.sender();
            let notify = move || {
                sender.notice();
            };
            data.process = Some(if data.desktop_bundle {
                ServerProcess::new_with_local_ui(|| server_command(true), STARTUP_TIMEOUT, notify)
            } else {
                ServerProcess::new(|| server_command(false), STARTUP_TIMEOUT, notify)
            });
        }
        Ok(())
    }
}
