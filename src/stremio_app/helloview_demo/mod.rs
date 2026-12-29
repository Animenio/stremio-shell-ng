//! Experimental, unprivileged WebView2 player for HelloView's generated test clips.
//! No Stremio IPC, arbitrary URL input, stream inspection, or provider-specific code.

use super::window_helper::WindowStyle;
use anyhow::{anyhow, Context, Result};
use native_windows_gui as nwg;
use once_cell::unsync::OnceCell;
use std::{cell::RefCell, mem, rc::Rc};
use webview2::{Controller, EnvironmentBuilder, MoveFocusReason, PermissionState};
use winapi::{shared::windef::HWND, um::winuser::GetClientRect};

const TITLE: &str = "HelloView 4.0 - WebView2 demo";
const PAGE: &str = include_str!("player.html");
const SCRIPT: &str = include_str!("player.js");

fn allow_navigation(uri: &str) -> bool {
    // NavigateToString uses about:blank. No other document is ever loaded.
    uri == "about:blank"
}

fn demo_page() -> String {
    PAGE.replace("<!-- PLAYER_SCRIPT -->", SCRIPT)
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
    webview.add_frame_navigation_starting(|_, event| event.put_cancel(true))?;
    webview.add_new_window_requested(|_, event| event.put_handled(true))?;
    webview.add_permission_requested(|_, event| event.put_state(PermissionState::Deny))?;

    webview.add_contains_full_screen_element_changed(move |webview| {
        let active = webview.get_contains_full_screen_element()?;
        fullscreen.borrow_mut().set_full_screen(hwnd, active);
        Ok(())
    })?;

    fit(controller, hwnd);
    controller.put_is_visible(true)?;
    webview.navigate_to_string(&demo_page())?;
    Ok(())
}

pub struct DemoWindow {
    window: Rc<nwg::Window>,
    controller: Rc<OnceCell<Controller>>,
    handler: nwg::EventHandler,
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
        let profile = dirs::data_local_dir()
            .context("Local application data directory is unavailable")?
            .join("HelloView4")
            .join("WebView2Demo");
        std::fs::create_dir_all(&profile).context("Cannot create isolated WebView2 data folder")?;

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
                            configure(&controller, hwnd, style)?;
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
        let handler = nwg::full_bind_event_handler(&window.handle, move |event, data, handle| {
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
                    if let Some(controller) = event_controller.get() {
                        if let Ok(webview) = controller.get_webview() {
                            // This script runs only in the bundled demo page.
                            webview
                                .execute_script(
                                    "document.querySelector('video')?.pause(); if(document.fullscreenElement) document.exitFullscreen();",
                                    |_| Ok(()),
                                )
                                .ok();
                        }
                    }
                    event_style.borrow_mut().set_full_screen(hwnd, false);
                    event_window.set_visible(false);
                    if quit_on_close {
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
    use super::{allow_navigation, demo_page};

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
    fn page_contains_only_intended_media_and_no_host_bridge() {
        let html = demo_page();
        assert!(html.contains("default-src 'none'"));
        assert!(html.contains("media-src https://helloview-native-demo.onrender.com/demo-media/"));
        assert!(html.contains("movie.mp4"));
        assert!(html.contains("episode-1.mp4"));
        assert!(html.contains("episode-2.mp4"));
        assert!(!html.contains("<!-- PLAYER_SCRIPT -->"));
        assert!(!html.contains("chrome.webview"));
        assert!(!html.contains("stremio_server_ipc_key"));
    }
}
