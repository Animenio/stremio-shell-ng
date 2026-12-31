use std::{cell::RefCell, path::Path, rc::Rc};
use url::Url;
use webview2::{
    Controller, EnvironmentBuilder, PermissionState, Result, Stream, WebResourceContext,
};
use winapi::{
    shared::windef::HWND,
    um::winuser::{
        CreateWindowExW, DestroyWindow, GetClientRect, SetWindowPos, HWND_TOP, SWP_NOACTIVATE,
        SWP_SHOWWINDOW, WS_CHILD, WS_CLIPCHILDREN, WS_CLIPSIBLINGS,
    },
};

fn number(s: &str, max: usize) -> bool {
    !s.is_empty() && s.len() <= max && !s.starts_with('0') && s.bytes().all(|b| b.is_ascii_digit())
}

fn allowed(uri: &str) -> bool {
    let Ok(url) = Url::parse(uri) else {
        return false;
    };
    if uri.len() > 4096
        || uri != url.as_str()
        || !uri.starts_with("https://vixsrc.to/")
        || url.fragment().is_some()
    {
        return false;
    }
    let path = url.path().strip_suffix('/').unwrap_or(url.path());
    let segments = path.split('/').collect::<Vec<_>>();
    let id = match segments.as_slice() {
        ["", "movie", id] => id,
        ["", "tv", id, s, e] if (*s == "0" || number(s, 6)) && number(e, 6) => id,
        _ => return false,
    };
    if !number(id, 16)
        && !id
            .strip_prefix("tt")
            .is_some_and(|s| (7..=16).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_digit()))
    {
        return false;
    }
    let mut keys = std::collections::HashSet::new();
    for (key, value) in url.query_pairs() {
        let s = value.as_ref();
        let valid = match key.as_ref() {
            "lang" => matches!(
                s.as_bytes(),
                [b'a'..=b'z', b'a'..=b'z']
                    | [b'a'..=b'z', b'a'..=b'z', b'-', b'A'..=b'Z', b'A'..=b'Z']
            ),
            "autoplay" => matches!(s, "true" | "false"),
            "primaryColor" | "secondaryColor" => {
                s.len() == 6 && s.bytes().all(|b| b.is_ascii_hexdigit())
            }
            "startAt" => {
                let (whole, frac) = s.split_once('.').unwrap_or((s, "0"));
                (whole == "0" || number(whole, 6))
                    && (1..=3).contains(&frac.len())
                    && frac.bytes().all(|b| b.is_ascii_digit())
            }
            _ => false,
        };
        if !valid || !keys.insert(key) {
            return false;
        }
    }
    true
}

// Accept only the documented event shape. The external process has no
// access to shell RPC, account data, or the UI's WebView2 environment.
#[derive(serde::Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Position {
    event: String,
    current_time: f64,
    duration: f64,
    #[serde(rename = "video_id")]
    video_id: u64,
}

fn player_position(raw: &str) -> Option<Position> {
    if raw.len() > 512 {
        return None;
    }
    let data: Position = serde_json::from_str(raw).ok()?;
    if !matches!(
        data.event.as_str(),
        "play" | "pause" | "timeupdate" | "seeked" | "ended"
    ) || data.video_id == 0
        || data.video_id > 9_007_199_254_740_991
        || !(0.0..=data.duration).contains(&data.current_time)
        || data.duration <= 0.0
        || data.duration > 172800.0
    {
        return None;
    }
    Some(data)
}

// A distinct native child keeps the provider above the Stremio controller
// without obscuring its header. Created and disposed on the UI thread.
struct Surface(HWND);

impl Surface {
    fn new(parent: HWND) -> Option<Self> {
        let null = std::ptr::null_mut();
        let class: Vec<u16> = "STATIC\0".encode_utf16().collect();
        let child = unsafe {
            CreateWindowExW(
                0,
                class.as_ptr(),
                std::ptr::null(),
                WS_CHILD | WS_CLIPCHILDREN | WS_CLIPSIBLINGS,
                0,
                0,
                1,
                1,
                parent,
                null,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
            )
        };
        if child.is_null() {
            None
        } else {
            Some(Self(child))
        }
    }
}
impl Drop for Surface {
    fn drop(&mut self) {
        unsafe { DestroyWindow(self.0) };
    }
}

#[derive(Default)]
pub(super) struct Slot {
    id: String,
    top: i32,
    controller: Option<Controller>,
    surface: Option<Surface>,
}

impl Slot {
    pub(super) fn stop(&mut self) {
        self.id.clear();
        if let Some(c) = self.controller.take() {
            let _ = c.put_is_visible(false);
            let _ = c.close();
        }
        self.surface.take();
    }
    pub(super) fn fit(&self, hwnd: HWND) {
        if let (Some(c), Some(surface)) = (&self.controller, &self.surface) {
            let mut r = unsafe { std::mem::zeroed() };
            unsafe { GetClientRect(hwnd, &mut r) };
            let top = self.top.min(r.bottom);
            r.bottom -= top;
            unsafe {
                SetWindowPos(
                    surface.0,
                    HWND_TOP,
                    0,
                    top,
                    r.right,
                    r.bottom,
                    SWP_NOACTIVATE | SWP_SHOWWINDOW,
                )
            };
            let _ = c.put_bounds(r);
        }
    }
}

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    id: String,
    op: String,
    #[serde(default)]
    top: i32,
    #[serde(default)]
    url: String,
}

pub(super) fn command(
    slot: &Rc<RefCell<Slot>>,
    hwnd: HWND,
    folder: &Path,
    payload: &str,
    host: webview2::WebView,
) -> Result<()> {
    let Ok(req) = serde_json::from_str::<Request>(payload) else {
        return Ok(());
    };
    if uuid::Uuid::parse_str(&req.id).is_err() {
        return Ok(());
    }
    {
        let mut active = slot.borrow_mut();
        match req.op.as_str() {
            "stop" if active.id == req.id => active.stop(),
            "resize" if active.id == req.id => {
                active.top = req.top.clamp(28, 672);
                active.fit(hwnd);
            }
            "open" if allowed(&req.url) => {
                active.stop();
                active.top = req.top.clamp(28, 672);
                active.id = req.id.clone();
            }
            _ => return Ok(()),
        }
    }
    if req.op != "open" {
        return Ok(());
    }
    let slot = Rc::downgrade(slot);
    EnvironmentBuilder::new()
        .with_user_data_folder(folder)
        .build(move |res| {
            let env = res?;
            let resources = env.clone();
            if !slot.upgrade().is_some_and(|s| s.borrow().id == req.id) {
                return Ok(());
            }
            let Some(surface) = Surface::new(hwnd) else {
                return Ok(());
            };
            env.create_controller(surface.0, move |res| {
                let c = res?;
                let Some(slot) = slot.upgrade() else {
                    return c.close();
                };
                if slot.borrow().id != req.id {
                    return c.close();
                }
                let page = c.get_webview()?;
                let settings = page.get_settings()?;
                settings.put_are_host_objects_allowed(false)?;
                settings.put_is_web_message_enabled(true)?;
                settings.put_are_default_script_dialogs_enabled(false)?;
                settings.put_are_default_context_menus_enabled(false)?;
                settings.put_is_status_bar_enabled(false)?;
                settings.put_are_dev_tools_enabled(false)?;
                page.add_new_window_requested(|_, ev| ev.put_handled(true))?;
                page.add_permission_requested(|_, ev| ev.put_state(PermissionState::Deny))?;
                let original = req.url.clone();
                page.add_navigation_starting(move |_, ev| {
                    let uri = ev.get_uri()?;
                    if uri != original {
                        ev.put_cancel(true)?;
                    }
                    Ok(())
                })?;
                page.add_frame_navigation_starting(|_, ev| {
                    let uri = ev.get_uri()?;
                    if uri != "about:blank" && !uri.starts_with("https://vixsrc.to/") {
                        ev.put_cancel(true)?;
                    }
                    Ok(())
                })?;
                page.add_web_resource_requested_filter("*", WebResourceContext::All)?;
                page.add_web_resource_requested(move |_, args| {
                    let uri = args.get_request()?.get_uri()?;
                    let permitted = Url::parse(&uri).is_ok_and(|url| {
                        url.scheme() == "https"
                            && url.port().is_none()
                            && url.domain().is_some_and(|domain| {
                                let host = domain.trim_end_matches('.');
                                host.contains('.')
                                    && !host.ends_with(".localhost")
                                    && !host.ends_with(".local")
                            })
                    });
                    if !permitted {
                        args.put_response(resources.create_web_resource_response(
                            Stream::from_bytes(b"blocked"),
                            403,
                            "Forbidden",
                            "Content-Type: text/plain",
                        )?)?;
                    }
                    Ok(())
                })?;
                slot.borrow_mut().surface = Some(surface);
                slot.borrow_mut().controller = Some(c.clone());
                slot.borrow().fit(hwnd);
                c.put_is_visible(true)?;
                c.move_focus(webview2::MoveFocusReason::Programmatic)?;
                let id = req.id.clone();
                let source = req.url.clone();
                let current = Rc::downgrade(&slot);
                page.add_web_message_received(move |sender, msg| {
                    let Some(slot) = current.upgrade() else {
                        return Ok(());
                    };
                    if slot.borrow().id != id
                        || msg.get_source()? != source
                        || sender.get_source()? != source
                        || !host.get_source()?.starts_with("http://127.0.0.1:11479/")
                    {
                        return Ok(());
                    }
                    let raw = msg.get_web_message_as_json()?;
                    let Some(data) = player_position(&raw) else {
                        return Ok(());
                    };
                    let signal = serde_json::json!({"source":id,"origin":"https://vixsrc.to",
                        "data":{"type":"PLAYER_EVENT","data":data}});
                    let envelope =
                        serde_json::json!({"type":1,"id":0,"args":["helloview-provider",signal]});
                    host.post_web_message_as_string(&envelope.to_string())
                })?;
                let nav = page.clone();
                let current = Rc::downgrade(&slot);
                page.add_script_to_execute_on_document_created(
                    include_str!("provider-events.js"),
                    move |_| {
                        if current.upgrade().is_some_and(|s| s.borrow().id == req.id) {
                            nav.navigate(&req.url)?;
                        }
                        Ok(())
                    },
                )
            })
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refuses_commands_and_invalid_data_from_an_external_page() {
        for raw in [
            r#"{"type":1,"id":1,"args":["quit"]}"#,
            r#"{"event":"play","duration":-1,"currentTime":1,"video_id":4}"#,
            r#"{"event":"play","duration":60,"currentTime":61,"video_id":4}"#,
            r#"{"event":"pause","duration":60,"currentTime":1,"video_id":0}"#,
            r#"{"event":"quit","duration":60,"currentTime":1,"video_id":4}"#,
            r#"{"event":"timeupdate","duration":60,"currentTime":1,"video_id":4,"args":[]}"#,
        ] {
            assert!(player_position(raw).is_none());
        }
    }

    #[test]
    fn only_known_player_urls_can_open_in_the_separate_view() {
        assert!(allowed("https://vixsrc.to/movie/10331?lang=it"));
        assert!(allowed(
            "https://vixsrc.to/tv/123/1/4/?lang=it&startAt=45.243"
        ));
        for uri in [
            "https://vixsrc.to@localhost/movie/123",
            "https://vixsrc.to.evil.test/movie/123",
            "https://evil@vixsrc.to/movie/123",
            "https://vixsrc.to/movie/123#code",
            "https://vixsrc.to/movie/123?abc=1",
            "https://vixsrc.to/movie/123?lang=it&lang=it",
            "https://vixsrc.to/movie/123?startAt=NaN",
            "http://vixsrc.to/movie/123",
            "https://vixsrc.to/movie/123/foo",
            "https://vixsrc.to/tv/15/1/0",
            "http://127.0.0.1:11479/",
            "data:text/html,test",
        ] {
            assert!(!allowed(uri), "{}", uri);
        }
    }
}
