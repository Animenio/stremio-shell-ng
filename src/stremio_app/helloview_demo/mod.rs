//! Isolated WebView2 adapter for HelloView's original synthetic player fixtures.
//! Only a fixed iframe origin and validated playback events; no Stremio IPC or arbitrary URLs.

mod progress;

use super::window_helper::WindowStyle;
use anyhow::{anyhow, Context, Result};
use native_windows_gui as nwg;
use once_cell::unsync::OnceCell;
use progress::{Progress, ProgressStore};
use std::{
    cell::{Cell, RefCell},
    mem,
    rc::Rc,
    time::{Duration, Instant},
};
use webview2::{Controller, EnvironmentBuilder, MoveFocusReason, PermissionState};
use winapi::{shared::windef::HWND, um::winuser::GetClientRect};

const TITLE: &str = "HelloView 4.1 - WebView2 adapter demo";
const PAGE: &str = include_str!("player.html");
const SCRIPT: &str = include_str!("player.js");

fn allow_navigation(uri: &str) -> bool {
    // NavigateToString uses about:blank. No other document is ever loaded.
    uri == "about:blank"
}

fn allow_frame_navigation(uri: &str) -> bool {
    // Initial empty frame is expected. All non-blank navigations must match the
    // exact public fixture path and the two bounded, allowlisted query fields.
    if uri == "about:blank" {
        return true;
    }
    let Ok(url) = url::Url::parse(uri) else {
        return false;
    };
    if url.scheme() != "https"
        || url.host_str() != Some("helloview-native-demo.onrender.com")
        || url.port().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.fragment().is_some()
        || url.path() != "/adapter-demo/player"
    {
        return false;
    }
    let mut clip = false;
    let mut start = false;
    for (key, value) in url.query_pairs() {
        match key.as_ref() {
            "clip" if !clip && matches!(value.as_ref(), "movie" | "episode-1" | "episode-2") => {
                clip = true;
            }
            "startAt" if !start => {
                let parts: Vec<&str> = value.split('.').collect();
                let valid = (parts.len() == 1 || parts.len() == 2)
                    && (1..=2).contains(&parts[0].len())
                    && parts
                        .iter()
                        .all(|part| !part.is_empty() && part.bytes().all(|b| b.is_ascii_digit()))
                    && (parts.len() == 1 || parts[1].len() <= 3)
                    && value
                        .parse::<f64>()
                        .is_ok_and(|seconds| (0.0..=75.0).contains(&seconds));
                if !valid {
                    return false;
                }
                start = true;
            }
            _ => return false,
        }
    }
    clip && start
}

fn demo_page(saved: Progress) -> String {
    PAGE.replace("__MOVIE_MS__", &saved.movie.to_string())
        .replace("__EPISODE_ONE_MS__", &saved.episode_one.to_string())
        .replace("__EPISODE_TWO_MS__", &saved.episode_two.to_string())
        .replace("<!-- PLAYER_SCRIPT -->", SCRIPT)
}

struct ProgressSync {
    store: RefCell<ProgressStore>,
    pending: Cell<bool>,
    serial: Cell<u64>,
}

impl ProgressSync {
    fn new(store: ProgressStore) -> Self {
        Self {
            store: RefCell::new(store),
            pending: Cell::new(false),
            serial: Cell::new(0),
        }
    }

    fn request(self: &Rc<Self>, controller: &Controller, closing: bool, quit: bool) -> bool {
        if self.pending.get() && !closing {
            return false;
        }
        let Ok(webview) = controller.get_webview() else {
            return false;
        };
        if !webview.get_source().is_ok_and(|uri| allow_navigation(&uri)) {
            return false;
        }
        let serial = self.serial.get() + 1;
        self.serial.set(serial);
        self.pending.set(true);
        let sync = self.clone();
        let script = if closing {
            "(() => { if(document.fullscreenElement) document.exitFullscreen(); return window.helloViewSuspend?.() ?? null; })()"
        } else {
            "window.helloViewProgressSnapshot?.() ?? null"
        };
        let result = webview.execute_script(script, move |json| {
            // Ignore any older asynchronous result if a final snapshot superseded it.
            if sync.serial.get() == serial {
                sync.pending.set(false);
                if let Some(snapshot) = Progress::from_snapshot(&json) {
                    if let Err(error) = sync.store.borrow_mut().save(snapshot) {
                        eprintln!("Cannot save HelloView demo progress: {error}");
                    }
                }
            }
            if quit {
                nwg::stop_thread_dispatch();
            }
            Ok(())
        });
        if result.is_err() {
            self.pending.set(false);
            return false;
        }
        true
    }
}

fn fit(controller: &Controller, hwnd: HWND) {
    // The HWND belongs to the dedicated demo window, never to the main WebUI.
    let mut rect = unsafe { mem::zeroed() };
    if unsafe { GetClientRect(hwnd, &mut rect) } != 0 {
        controller.put_bounds(rect).ok();
    }
}

fn configure(
    controller: &Controller,
    hwnd: HWND,
    fullscreen: Rc<RefCell<WindowStyle>>,
    saved: Progress,
) -> webview2::Result<()> {
    let webview = controller.get_webview()?;
    let settings = webview.get_settings()?;
    // Fail closed on security-related settings. Do not copy the WebUI's browser flags.
    settings.put_are_host_objects_allowed(false)?;
    settings.put_is_web_message_enabled(false)?;
    settings.put_are_default_script_dialogs_enabled(false)?;
    settings.put_are_dev_tools_enabled(false)?;
    settings.put_are_default_context_menus_enabled(false)?;
    settings.put_is_status_bar_enabled(false)?;

    webview.add_navigation_starting(|_, event| {
        if !allow_navigation(&event.get_uri()?) {
            event.put_cancel(true)?;
        }
        Ok(())
    })?;
    webview.add_frame_navigation_starting(|_, event| {
        if !allow_frame_navigation(&event.get_uri()?) {
            event.put_cancel(true)?;
        }
        Ok(())
    })?;
    webview.add_new_window_requested(|_, event| event.put_handled(true))?;
    webview.add_permission_requested(|_, event| event.put_state(PermissionState::Deny))?;

    webview.add_contains_full_screen_element_changed(move |webview| {
        let active = webview.get_contains_full_screen_element()?;
        fullscreen.borrow_mut().set_full_screen(hwnd, active);
        Ok(())
    })?;

    fit(controller, hwnd);
    controller.put_is_visible(true)?;
    webview.navigate_to_string(&demo_page(saved))?;
    Ok(())
}

pub struct DemoWindow {
    window: Rc<nwg::Window>,
    controller: Rc<OnceCell<Controller>>,
    handler: nwg::EventHandler,
    _timer: nwg::AnimationTimer,
}

impl DemoWindow {
    pub fn new(quit_on_close: bool) -> Result<Self> {
        // Environment overrides may replace the profile or browser flags entirely.
        // Fail closed rather than sharing a privileged profile or inheriting unsafe flags.
        for variable in [
            "WEBVIEW2_USER_DATA_FOLDER",
            "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
            "WEBVIEW2_BROWSER_EXECUTABLE_FOLDER",
        ] {
            if std::env::var_os(variable).is_some() {
                return Err(anyhow!(
                    "Unsupported WebView2 environment override: {variable}"
                ));
            }
        }
        // Use the ordinary Edge security defaults and a dedicated data directory.
        let data_dir = dirs::data_local_dir()
            .context("Local application data directory is unavailable")?
            .join("HelloView4");
        let profile = data_dir.join("WebView2Adapter41");
        std::fs::create_dir_all(&profile).context("Cannot create isolated WebView2 data folder")?;
        let store = ProgressStore::open(data_dir.join("playback-progress.json"));
        let saved = store.seed();
        let sync = Rc::new(ProgressSync::new(store));

        let mut window = nwg::Window::default();
        nwg::Window::builder()
            .title(TITLE)
            .size((1080, 720))
            .center(true)
            .flags(nwg::WindowFlags::MAIN_WINDOW | nwg::WindowFlags::VISIBLE)
            .build(&mut window)
            .map_err(|error| anyhow!("Cannot create demo window: {error:?}"))?;
        let window = Rc::new(window);
        let hwnd = window.handle.hwnd().context("Cannot obtain demo HWND")?;
        let mut timer = nwg::AnimationTimer::default();
        nwg::AnimationTimer::builder()
            .parent(window.handle)
            .interval(Duration::from_secs(3))
            .active(true)
            .build(&mut timer)
            .map_err(|error| anyhow!("Cannot create progress timer: {error:?}"))?;
        let timer_handle = timer.handle;
        let controller = Rc::new(OnceCell::<Controller>::new());
        let fullscreen = Rc::new(RefCell::new(WindowStyle::default()));

        let slot = controller.clone();
        let style = fullscreen.clone();
        // Keep the environment/profile separate from the main Stremio WebView.
        EnvironmentBuilder::new()
            .with_user_data_folder(&profile)
            .with_allow_single_sign_on_using_osprimary_account(false)
            .build(move |environment| {
                let setup = environment.and_then(|environment| {
                    environment.create_controller(hwnd, move |result| {
                        let setup = result.and_then(|controller| {
                            configure(&controller, hwnd, style, saved)?;
                            if let Err(controller) = slot.set(controller) {
                                controller.close().ok();
                            }
                            Ok(())
                        });
                        if let Err(error) = setup {
                            nwg::simple_message(TITLE, &format!("WebView2 setup failed: {error}"));
                        }
                        Ok(())
                    })
                });
                if let Err(error) = setup {
                    nwg::simple_message(TITLE, &format!("WebView2 startup failed: {error}"));
                }
                Ok(())
            })
            .map_err(|error| anyhow!("Cannot start WebView2: {error}"))?;

        let event_window = window.clone();
        let event_controller = controller.clone();
        let event_style = fullscreen;
        let closing_since = Cell::new(None::<Instant>);
        let handler = nwg::full_bind_event_handler(&window.handle, move |event, data, handle| {
            if handle == timer_handle && event == nwg::Event::OnTimerTick {
                if let Some(start) = closing_since.get() {
                    // Do not hold the standalone client open if WebView2 stops responding.
                    if start.elapsed() >= Duration::from_secs(4) {
                        nwg::stop_thread_dispatch();
                    }
                } else if event_window.visible() {
                    if let Some(controller) = event_controller.get() {
                        sync.request(controller, false, false);
                    }
                }
                return;
            }
            if handle != event_window.handle {
                return;
            }
            match event {
                nwg::Event::OnResize | nwg::Event::OnResizeEnd | nwg::Event::OnWindowMaximize => {
                    if let Some(controller) = event_controller.get() {
                        fit(controller, hwnd);
                    }
                }
                nwg::Event::OnWindowClose => {
                    if let nwg::EventData::OnWindowClose(data) = data {
                        data.close(false);
                    }
                    if quit_on_close {
                        closing_since.set(Some(Instant::now()));
                    }
                    let saving = event_controller
                        .get()
                        .is_some_and(|controller| sync.request(controller, true, quit_on_close));
                    event_style.borrow_mut().set_full_screen(hwnd, false);
                    event_window.set_visible(false);
                    if quit_on_close && !saving {
                        nwg::stop_thread_dispatch();
                    }
                }
                _ => {}
            }
        });

        Ok(Self {
            window,
            controller,
            handler,
            _timer: timer,
        })
    }

    pub fn show(&self) {
        self.window.set_visible(true);
        self.window.restore();
        if let Some(hwnd) = self.window.handle.hwnd() {
            WindowStyle::default().set_active(hwnd);
        }
        if let Some(controller) = self.controller.get() {
            controller.move_focus(MoveFocusReason::Programmatic).ok();
            if let Ok(webview) = controller.get_webview() {
                if webview.get_source().is_ok_and(|uri| allow_navigation(&uri)) {
                    webview
                        .execute_script("window.helloViewResume?.()", |_| Ok(()))
                        .ok();
                }
            }
        }
    }
}

impl Drop for DemoWindow {
    fn drop(&mut self) {
        nwg::unbind_event_handler(&self.handler);
        if let Some(controller) = self.controller.get() {
            controller.close().ok();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{allow_frame_navigation, allow_navigation, demo_page, Progress};

    #[test]
    fn only_bundled_document_can_navigate() {
        assert!(allow_navigation("about:blank"));
        for uri in [
            "https://example.com/",
            "http://localhost/",
            "file:///C:/Windows/",
            "data:text/html,Hello",
            "javascript:alert(1)",
            "about:blank#external",
        ] {
            assert!(!allow_navigation(uri));
        }
    }

    #[test]
    fn frame_navigation_only_permits_exact_synthetic_fixture_urls() {
        let prefix = "https://helloview-native-demo.onrender.com/adapter-demo/player?";
        assert!(allow_frame_navigation("about:blank"));
        assert!(allow_frame_navigation(&format!(
            "{prefix}clip=episode-2&startAt=31.125"
        )));
        for query in [
            "clip=movie&startAt=-1",
            "clip=movie&startAt=76",
            "clip=movie&startAt=1e1",
            "clip=movie&startAt=1&startAt=0",
            "clip=movie&startAt=0&url=https://example.com",
            "clip=constructor&startAt=0",
            "clip=movie&startAt=0#fragment",
        ] {
            assert!(!allow_frame_navigation(&format!("{prefix}{query}")));
        }
        assert!(!allow_frame_navigation(
            "https://example.com/adapter-demo/player?clip=movie&startAt=0"
        ));
        assert!(!allow_frame_navigation(
            "https://helloview-native-demo.onrender.com/demo-media/movie.mp4"
        ));
    }

    #[test]
    fn native_progress_seed_is_rendered_as_three_numeric_attributes() {
        let html = demo_page(Progress {
            movie: 21500,
            episode_one: 7000,
            episode_two: 43800,
        });
        assert!(html.contains("data-movie=\"21500\""));
        assert!(html.contains("data-episode-one=\"7000\""));
        assert!(html.contains("data-episode-two=\"43800\""));
        assert!(!html.contains("__EPISODE_ONE_MS__"));
    }

    #[test]
    fn page_contains_only_intended_media_and_no_host_bridge() {
        let html = demo_page(Progress::default());
        assert!(html.contains("default-src 'none'"));
        assert!(html
            .contains("frame-src https://helloview-native-demo.onrender.com/adapter-demo/player"));
        assert!(html.contains("PLAYER_EVENT"));
        assert!(html.contains("HV_DEMO_COMMAND"));
        assert!(html.contains("allow-scripts allow-same-origin"));
        assert!(!html.contains("<!-- PLAYER_SCRIPT -->"));
        assert!(!html.contains("chrome.webview"));
        assert!(!html.contains("stremio_server_ipc_key"));
        assert!(!html.contains("__MOVIE_MS__"));
    }
}
