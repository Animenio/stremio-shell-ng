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
    io::Write,
    mem,
    path::PathBuf,
    rc::Rc,
    time::{Duration, Instant},
};
use webview2::{Controller, EnvironmentBuilder, MoveFocusReason, PermissionState};
use winapi::{shared::windef::HWND, um::winuser::GetClientRect};

const TITLE: &str = "HelloView 4.1.1 - WebView2 adapter";
const CONSOLE_URL: &str = "https://helloview-native-demo.onrender.com/adapter-demo/console";
const STARTUP_TIMEOUT: Duration = Duration::from_secs(40);
const SMOKE_TIMEOUT: Duration = Duration::from_secs(80);

fn allow_navigation(uri: &str) -> bool {
    // The initial empty document and the already validated HTTPS console are the
    // only top-level documents. No arbitrary links or redirects.
    uri == "about:blank" || uri == CONSOLE_URL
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

fn seed_script(saved: Progress) -> String {
    // Register before navigation so the console's own initial script sees the old
    // three local positions on an empty profile. Do not overwrite existing storage.
    // No network transmission, credentials, or cross-origin script access.
    format!(
        "if (window.top === window && location.href === {url}) {{ try {{ if (localStorage.getItem('helloview-adapter-demo-4.1') === null) localStorage.setItem('helloview-adapter-demo-4.1', JSON.stringify({seed})); }} catch (_) {{}} }}",
        url = serde_json::json!(CONSOLE_URL),
        seed = serde_json::json!(saved),
    )
}

struct Startup {
    log_path: PathBuf,
    label: nwg::Label,
    retry: nwg::Button,
    started: Cell<Instant>,
    loaded: Cell<bool>,
    verified: Cell<bool>,
    shown: Cell<bool>,
    failed: Cell<bool>,
    pending: Cell<bool>,
    smoke: bool,
    smoke_step: Cell<u8>,
    smoke_passed: Cell<bool>,
}

impl Startup {
    fn log(&self, message: &str) {
        eprintln!("[HelloView] {message}");
        if let Ok(mut file) = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&self.log_path)
        {
            let _ = writeln!(file, "[{:?}] {message}", self.started.get().elapsed());
        }
    }

    fn status(&self, message: &str) {
        self.log(message);
        self.label.set_text(message);
    }

    fn fail(&self, message: &str) {
        if self.failed.replace(true) {
            return;
        }
        self.status(message);
        self.label.set_visible(true);
        self.retry.set_visible(true);
        if self.smoke {
            nwg::stop_thread_dispatch();
        }
    }

    fn reset(&self) {
        self.started.set(Instant::now());
        self.loaded.set(false);
        self.verified.set(false);
        self.shown.set(false);
        self.failed.set(false);
        self.pending.set(false);
        self.label.set_visible(true);
        self.retry.set_visible(false);
        self.status("Ricaricamento della console HelloView…");
    }

    fn probe(self: &Rc<Self>, controller: &Controller) {
        if self.pending.get() || !self.loaded.get() || self.failed.get() {
            return;
        }
        let Ok(webview) = controller.get_webview() else {
            return;
        };
        if !webview.get_source().is_ok_and(|uri| uri == CONSOLE_URL) {
            return;
        }
        self.pending.set(true);
        let state = self.clone();
        let smoke_action = self.smoke && self.verified.get() && self.shown.get();
        let script = if smoke_action {
            // Exercise the real approved synthetic iframe from the actual Windows
            // WebView. No arbitrary URLs, no account, no third-party media.
            match self.smoke_step.get() {
                0 => "(() => { const b=document.getElementById('jump10'); const f=document.querySelector('#viewport iframe'); if(!b || b.disabled || !f || !window.helloViewProgressSnapshot) return false; b.click(); return true; })()",
                1 => "(() => { const p=window.helloViewProgressSnapshot?.(); const f=document.querySelector('#viewport iframe'); const b=document.getElementById('jump-10'); if(!p || !f || !b || b.disabled || p['movie:helloview-demo'] < 9900 || p['movie:helloview-demo'] > 10100 || !f.src.endsWith('startAt=0.000')) return false; b.click(); return true; })()",
                _ => "(() => { const p=window.helloViewProgressSnapshot?.(); const f=document.querySelector('#viewport iframe'); return !!(p && f && p['movie:helloview-demo'] <= 100 && f.src.endsWith('startAt=0.000')); })()",
            }
        } else {
            "!!(document.getElementById('clip') && document.getElementById('jump10') && typeof window.helloViewProgressSnapshot === 'function')"
        };
        let result = webview.execute_script(script, move |json| {
            state.pending.set(false);
            if json.trim() == "true" {
                if !state.verified.replace(true) {
                    state.status("Interfaccia HelloView caricata.");
                }
                if smoke_action {
                    let step = state.smoke_step.get();
                    state.log(&format!("Smoke stage {} verified", step + 1));
                    state.smoke_step.set(step + 1);
                    if step == 2 {
                        state.smoke_passed.set(true);
                        state.log("HELLOVIEW_SMOKE_PASS: embedded UI and +10/-10 seek confirmed");
                        nwg::stop_thread_dispatch();
                    }
                }
            }
            Ok(())
        });
        if let Err(error) = result {
            self.pending.set(false);
            self.log(&format!("UI probe failed: {error}"));
        }
    }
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
        if !webview.get_source().is_ok_and(|uri| uri == CONSOLE_URL) {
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
    startup: Rc<Startup>,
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

    let state = startup.clone();
    webview.add_navigation_starting(move |_, event| {
        if !allow_navigation(&event.get_uri()?) {
            state.log("Blocked unexpected top-level navigation");
            event.put_cancel(true)?;
        }
        Ok(())
    })?;
    let state = startup.clone();
    webview.add_navigation_completed(move |webview, event| {
        if event.get_is_success()? && webview.get_source()? == CONSOLE_URL {
            state.loaded.set(true);
            state.status("Console HTTPS caricata; verifica interfaccia…");
        } else if !event.get_is_success()? {
            let status = event.get_web_error_status()?;
            if status != webview2::WebErrorStatus::OperationCanceled {
                state.fail(&format!("Caricamento non riuscito: {status:?}. Premi Riprova."));
            }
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
    // Keep a native progress label visible until the approved document loads.
    controller.put_is_visible(false)?;
    let nav = controller.get_webview()?;
    let state = startup.clone();
    webview.add_script_to_execute_on_document_created(&seed_script(saved), move |_| {
        state.status("Apertura della console HTTPS in WebView2…");
        if let Err(error) = nav.navigate(CONSOLE_URL) {
            state.fail(&format!("Avvio navigazione non riuscito: {error}. Premi Riprova."));
        }
        Ok(())
    })?;
    Ok(())
}

pub struct DemoWindow {
    window: Rc<nwg::Window>,
    controller: Rc<OnceCell<Controller>>,
    handler: nwg::EventHandler,
    _timer: nwg::AnimationTimer,
    startup: Rc<Startup>,
}

impl DemoWindow {
    pub fn new(quit_on_close: bool) -> Result<Self> {
        Self::new_internal(quit_on_close, false)
    }

    pub fn new_for_smoke() -> Result<Self> {
        Self::new_internal(true, true)
    }

    pub fn smoke_passed(&self) -> bool {
        self.startup.smoke_passed.get()
    }

    fn new_internal(quit_on_close: bool, smoke: bool) -> Result<Self> {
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
        let data_dir = if smoke {
            std::env::temp_dir().join(format!("HelloView-smoke-{}", uuid::Uuid::new_v4()))
        } else {
            dirs::data_local_dir()
                .context("Local application data directory is unavailable")?
                .join("HelloView4")
        };
        let profile = data_dir.join("WebView2Adapter411");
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
        let mut label = nwg::Label::default();
        nwg::Label::builder()
            .parent(window.handle)
            .position((24, 24))
            .size((950, 100))
            .text("Avvio del runtime WebView2…")
            .build(&mut label)
            .map_err(|error| anyhow!("Cannot create startup status: {error:?}"))?;
        let mut retry = nwg::Button::default();
        nwg::Button::builder()
            .parent(window.handle)
            .position((24, 135))
            .size((150, 42))
            .text("Riprova")
            .build(&mut retry)
            .map_err(|error| anyhow!("Cannot create retry control: {error:?}"))?;
        retry.set_visible(false);
        let log_path = data_dir.join("adapter-startup.log");
        std::fs::write(&log_path, b"HelloView 4.1.1 startup diagnostic (synthetic demo only)\n")
            .context("Cannot create startup log")?;
        let startup = Rc::new(Startup {
            log_path,
            label,
            retry,
            started: Cell::new(Instant::now()),
            loaded: Cell::new(false),
            verified: Cell::new(false),
            shown: Cell::new(false),
            failed: Cell::new(false),
            pending: Cell::new(false),
            smoke,
            smoke_step: Cell::new(0),
            smoke_passed: Cell::new(false),
        });
        startup.status("Avvio del runtime WebView2…");
        let mut timer = nwg::AnimationTimer::default();
        nwg::AnimationTimer::builder()
            .parent(window.handle)
            .interval(Duration::from_secs(1))
            .active(true)
            .build(&mut timer)
            .map_err(|error| anyhow!("Cannot create progress timer: {error:?}"))?;
        let timer_handle = timer.handle;
        let controller = Rc::new(OnceCell::<Controller>::new());
        let fullscreen = Rc::new(RefCell::new(WindowStyle::default()));

        let slot = controller.clone();
        let style = fullscreen.clone();
        let state = startup.clone();
        // Keep the environment/profile separate from the main Stremio WebView.
        EnvironmentBuilder::new()
            .with_user_data_folder(&profile)
            .with_allow_single_sign_on_using_osprimary_account(false)
            .build(move |environment| {
                let callback_state = state.clone();
                let setup = environment.and_then(|environment| {
                    callback_state.status("Runtime WebView2 pronto; creazione controller…");
                    environment.create_controller(hwnd, move |result| {
                        let setup = result.and_then(|controller| {
                            callback_state.status("Controller WebView2 creato; configurazione…");
                            if let Err(controller) = slot.set(controller) {
                                controller.close().ok();
                                return Ok(());
                            }
                            configure(
                                slot.get().expect("Controller set"),
                                hwnd,
                                style,
                                saved,
                                callback_state.clone(),
                            )
                        });
                        if let Err(error) = setup {
                            callback_state.fail(&format!("Configurazione WebView2 non riuscita: {error}."));
                        }
                        Ok(())
                    })
                });
                if let Err(error) = setup {
                    state.fail(&format!("Avvio WebView2 non riuscito: {error}. Chiudi e riapri."));
                }
                Ok(())
            })
            .map_err(|error| anyhow!("Cannot start WebView2: {error}"))?;

        let event_window = window.clone();
        let event_controller = controller.clone();
        let event_style = fullscreen;
        let closing_since = Cell::new(None::<Instant>);
        let event_startup = startup.clone();
        let last_sync = Cell::new(Instant::now());
        let handler = nwg::full_bind_event_handler(&window.handle, move |event, data, handle| {
            if handle == timer_handle && event == nwg::Event::OnTimerTick {
                if let Some(start) = closing_since.get() {
                    // Do not hold the standalone client open if WebView2 stops responding.
                    if start.elapsed() >= Duration::from_secs(4) {
                        nwg::stop_thread_dispatch();
                    }
                } else if event_window.visible() {
                    if let Some(controller) = event_controller.get() {
                        if event_startup.failed.get() {
                            if event_startup.shown.replace(false) {
                                controller.put_is_visible(false).ok();
                            }
                        } else {
                            if !event_startup.verified.get() || event_startup.smoke {
                                event_startup.probe(controller);
                            }
                            if event_startup.verified.get() && !event_startup.shown.replace(true) {
                                fit(controller, hwnd);
                                match controller.put_is_visible(true) {
                                    Ok(()) => {
                                        event_startup.label.set_visible(false);
                                        event_startup.retry.set_visible(false);
                                        event_startup.log("WebView2 visible");
                                    }
                                    Err(error) => event_startup.fail(&format!("Impossibile mostrare WebView2: {error}")),
                                }
                            }
                            if event_startup.verified.get() && !event_startup.smoke && last_sync.get().elapsed() >= Duration::from_secs(3) {
                                last_sync.set(Instant::now());
                                sync.request(controller, false, false);
                            }
                        }
                    }
                    let timeout = if event_startup.smoke { SMOKE_TIMEOUT } else { STARTUP_TIMEOUT };
                    if (!event_startup.verified.get() || event_startup.smoke) && !event_startup.failed.get() && event_startup.started.get().elapsed() >= timeout {
                        event_startup.fail("Tempo di avvio scaduto. Premi Riprova oppure chiudi e riapri; consulta adapter-startup.log.");
                    }
                }
                return;
            }
            if event == nwg::Event::OnButtonClick && handle == event_startup.retry.handle {
                if let Some(controller) = event_controller.get() {
                    controller.put_is_visible(false).ok();
                    event_startup.reset();
                    if let Ok(webview) = controller.get_webview() {
                        if let Err(error) = webview.navigate(CONSOLE_URL) {
                            event_startup.fail(&format!("Riprova non riuscita: {error}."));
                        }
                    }
                } else {
                    event_startup.status("Controller non disponibile. Chiudi e riapri l'adattatore; consulta adapter-startup.log.");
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
            startup,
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
                if webview.get_source().is_ok_and(|uri| uri == CONSOLE_URL) {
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
    use super::{allow_frame_navigation, allow_navigation, seed_script, Progress, CONSOLE_URL};

    #[test]
    fn only_approved_console_can_navigate() {
        assert!(allow_navigation("about:blank"));
        assert!(allow_navigation(CONSOLE_URL));
        for uri in [
            "https://example.com/",
            "http://localhost/",
            "file:///C:/Windows/",
            "data:text/html,Hello",
            "javascript:alert(1)",
            "about:blank#external",
            "https://helloview-native-demo.onrender.com/adapter-demo/console?other=1",
            "https://helloview-native-demo.onrender.com/adapter-demo/player",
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
    fn seed_is_bounded_to_the_console_and_does_not_replace_storage() {
        let script = seed_script(Progress {
            movie: 21500,
            episode_one: 7000,
            episode_two: 43800,
        });
        assert!(script.contains(CONSOLE_URL));
        assert!(script.contains("window.top === window"));
        assert!(script.contains("=== null"));
        assert!(script.contains("21500"));
        assert!(script.contains("7000"));
        assert!(script.contains("43800"));
        assert!(!script.contains("chrome.webview"));
        assert!(!script.contains("stremio_server_ipc_key"));
    }
}
