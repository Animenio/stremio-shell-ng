#![cfg_attr(all(not(test), not(debug_assertions)), windows_subsystem = "windows")]
#[macro_use]
extern crate bitflags;
use std::{cell::RefCell, path::Path, process::exit, sync::atomic::Ordering};
use url::Url;
use whoami::username;

use clap::Parser;
use native_windows_gui::{self as nwg, NativeUi};
mod stremio_app;
use crate::stremio_app::{
    acquire_single_instance,
    constants::{
        DEV_ENDPOINT, IPC_ATTEMPTS, IPC_PATH, IPC_RETRY_DELAY, SERVER_IPC_KEY, STA_ENDPOINT,
        STREMIO_SERVER_DEV_MODE, WEB_ENDPOINT,
    },
    MainWindow, SingleInstance,
};

#[derive(Parser, Debug)]
#[clap(version)]
struct Opt {
    command: Option<String>,
    #[clap(
        long,
        help = "Start the native shell with the bundled HelloView frontend"
    )]
    helloview_desktop: bool,
    #[clap(long, hide = true, requires = "helloview_desktop")]
    helloview_desktop_smoke: bool,
    #[clap(long, help = "Open the isolated HelloView video demonstration only")]
    helloview_demo: bool,
    #[clap(long, hide = true, conflicts_with_all = ["helloview_demo", "command", "helloview_account_demo"])]
    helloview_adapter_smoke: bool,
    #[clap(
        long,
        value_enum,
        conflicts_with_all = ["helloview_demo", "command"],
        help = "Open the authorized native demo in the installed Stremio client"
    )]
    helloview_account_demo: Option<stremio_app::helloview_native_demo::NativeDemoAction>,
    #[clap(
        long,
        help = "Start the app only in system tray and keep the window hidden"
    )]
    start_hidden: bool,
    #[clap(long, help = "Do not show the splash image")]
    no_splash: bool,
    #[clap(
        long,
        help = "Deprecated: dev tools are always available from the context menu"
    )]
    dev_tools: bool,
    #[clap(long, help = "Disable the server and load the WebUI from localhost")]
    development: bool,
    #[clap(long, help = "Shortcut for --webui-url=https://staging.strem.io/")]
    staging: bool,
    #[clap(long, default_value = WEB_ENDPOINT, help = "Override the WebUI URL")]
    webui_url: String,
    #[clap(long, help = "Ovveride autoupdater endpoint")]
    autoupdater_endpoint: Option<Url>,
    #[clap(long, help = "Forces reinstalling current version")]
    force_update: bool,
    #[clap(long, help = "Check for RC updates")]
    release_candidate: bool,
    #[clap(
        long,
        default_value = "",
        help = "Secret key for communication with the server. By default it is randomly generrated on startup"
    )]
    server_ipc_key: String,
}

fn main() {
    nwg::enable_visual_styles();

    let opt = Opt::parse();
    let desktop = cfg!(feature = "helloview") || opt.helloview_desktop;
    let desktop_smoke = opt.helloview_desktop_smoke;
    if desktop
        && (opt.development
            || opt.staging
            || opt.webui_url != WEB_ENDPOINT
            || opt.helloview_demo
            || opt.helloview_adapter_smoke
            || opt.helloview_account_demo.is_some()
            || opt.autoupdater_endpoint.is_some()
            || opt.force_update
            || opt.release_candidate
            || (desktop_smoke && (opt.command.is_some() || opt.start_hidden)))
    {
        eprintln!("HelloView Desktop cannot be combined with demo, custom web UI, updater or smoke-incompatible options.");
        exit(1);
    }
    let desktop_webview = if desktop {
        if webview2::get_available_browser_version_string(None).is_err() {
            nwg::error_message("HelloView", "Installa Microsoft Edge WebView2 Evergreen Runtime da https://developer.microsoft.com/microsoft-edge/webview2/ e riapri HelloView.");
            exit(1);
        }
        match stremio_app::desktop_bundle::paths(desktop_smoke) {
            Ok((_bundle, profile)) => Some(stremio_app::stremio_wevbiew::WebView::for_desktop(
                profile,
                desktop_smoke,
            )),
            Err(error) => {
                if desktop_smoke {
                    eprintln!("{error}");
                } else {
                    nwg::error_message("HelloView", &error);
                }
                exit(1);
            }
        }
    } else {
        None
    };

    // A user-selected fixed deep link uses the installed client's normal player and login.
    // Do not register a URI handler, access the account or start the fork's server/updater.
    if let Some(action) = opt.helloview_account_demo {
        if let Err(error) = open::that(action.link()) {
            eprintln!("Cannot open native Stremio demo: {error}");
            eprintln!("Open or install the official Stremio client and try again.");
            exit(1);
        }
        return;
    }

    // Real Windows runtime smoke test of the synthetic embedded player.
    if opt.helloview_adapter_smoke {
        nwg::init().expect("Failed to init Native Windows GUI");
        match stremio_app::helloview_demo::DemoWindow::new_for_smoke() {
            Ok(demo) => {
                nwg::dispatch_thread_events();
                if !demo.smoke_passed() {
                    exit(1);
                }
            }
            Err(error) => {
                eprintln!("HelloView smoke setup failed: {error}");
                exit(1);
            }
        }
        return;
    }

    // The local demo never starts the Stremio server, updater or IPC bridge.
    if opt.helloview_demo {
        nwg::init().expect("Failed to init Native Windows GUI");
        match stremio_app::helloview_demo::DemoWindow::new(true) {
            Ok(_demo) => nwg::dispatch_thread_events(),
            Err(error) => {
                nwg::simple_message("HelloView 4.1.1", &error.to_string());
            }
        }
        return;
    }

    std::env::set_var(
        SERVER_IPC_KEY,
        if opt.server_ipc_key.is_empty() {
            uuid::Uuid::new_v4().to_string()
        } else {
            opt.server_ipc_key.clone()
        },
    );

    let command = opt
        .command
        .filter(|command| !command.is_empty())
        .map(stremio_app::open_media::normalize)
        .unwrap_or_default();

    // Single application IPC
    let mut commands_path = if desktop {
        stremio_app::desktop_bundle::IPC_PATH
    } else {
        IPC_PATH
    }
    .to_string();
    // Append the username so it works per User
    commands_path.push_str(&username());
    if desktop_smoke {
        commands_path.push_str(&uuid::Uuid::new_v4().to_string());
    }
    let socket_path = Path::new(&commands_path);
    let commands_server = match acquire_single_instance(
        socket_path,
        command.as_bytes(),
        IPC_ATTEMPTS,
        IPC_RETRY_DELAY,
    ) {
        SingleInstance::Forwarded => exit(0),
        SingleInstance::Primary(server) => Some(server),
        SingleInstance::Unavailable(error) => {
            eprintln!("Single application IPC is unavailable; launching without it: {error}");
            None
        }
    };
    // END IPC

    std::env::set_var(
        STREMIO_SERVER_DEV_MODE,
        if opt.development { "true" } else { "false" },
    );

    let webui_url = if opt.development && opt.webui_url == WEB_ENDPOINT {
        DEV_ENDPOINT.to_string()
    } else if opt.staging && opt.webui_url == WEB_ENDPOINT {
        STA_ENDPOINT.to_string()
    } else {
        opt.webui_url
    };

    nwg::init().expect("Failed to init Native Windows GUI");
    let app = MainWindow::build_ui(MainWindow {
        command,
        commands_server: RefCell::new(commands_server),
        webui_url,
        desktop_bundle: desktop,
        desktop_smoke,
        webview: desktop_webview.unwrap_or_default(),
        server: if desktop {
            stremio_app::stremio_server::StremioServer::for_desktop()
        } else {
            Default::default()
        },
        no_splash: opt.no_splash,
        dev_tools: opt.development || opt.dev_tools,
        start_hidden: opt.start_hidden,
        autoupdater_endpoint: opt.autoupdater_endpoint,
        force_update: opt.force_update,
        release_candidate: opt.release_candidate,
        ..Default::default()
    })
    .expect("Failed to build UI");
    nwg::dispatch_thread_events();
    if desktop_smoke {
        if app.desktop_smoke_passed.load(Ordering::Acquire) {
            eprintln!("HELLOVIEW_DESKTOP_SMOKE_PASS");
        } else {
            exit(1);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use stremio_app::helloview_native_demo::NativeDemoAction;

    #[test]
    fn native_account_demo_cli_accepts_only_fixed_actions() {
        let opt =
            Opt::try_parse_from(["helloview-demo", "--helloview-account-demo", "episode-two"])
                .unwrap();
        assert_eq!(
            opt.helloview_account_demo,
            Some(NativeDemoAction::EpisodeTwo)
        );
        for command in [
            "demo --helloview-account-demo https://example.com",
            "demo --helloview-account-demo movie --helloview-demo",
            "demo --helloview-account-demo series stremio://example.com/manifest.json",
        ] {
            assert!(Opt::try_parse_from(command.split_whitespace()).is_err());
        }
    }
}
