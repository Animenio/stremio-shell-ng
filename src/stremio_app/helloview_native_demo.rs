//! Explicit handoff to Stremio's normal player and account machinery.
//! No account credentials, network client, or data shared with the isolated WebView2.

use clap::ValueEnum;

#[derive(Clone, Copy, Debug, PartialEq, Eq, ValueEnum)]
pub enum NativeDemoAction {
    Install,
    Movie,
    Series,
    EpisodeOne,
    EpisodeTwo,
}

impl NativeDemoAction {
    pub fn link(self) -> &'static str {
        match self {
            Self::Install => "stremio://helloview-native-demo.onrender.com/manifest.json",
            Self::Movie => "stremio:///detail/movie/helloview-demo%3Amovie/helloview-demo%3Amovie",
            Self::Series => "stremio:///detail/series/helloview-demo%3Aseries",
            Self::EpisodeOne => {
                "stremio:///detail/series/helloview-demo%3Aseries/helloview-demo%3Aseries%3A1%3A1"
            }
            Self::EpisodeTwo => {
                "stremio:///detail/series/helloview-demo%3Aseries/helloview-demo%3Aseries%3A1%3A2"
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use url::Url;

    #[test]
    fn install_opens_only_the_known_demo_manifest() {
        let url = Url::parse(NativeDemoAction::Install.link()).unwrap();
        assert_eq!(url.scheme(), "stremio");
        assert_eq!(url.host_str(), Some("helloview-native-demo.onrender.com"));
        assert_eq!(url.path(), "/manifest.json");
        assert!(url.query().is_none());
        assert!(url.fragment().is_none());
        assert!(url.username().is_empty());
        assert!(url.password().is_none());
    }

    #[test]
    fn native_detail_paths_keep_meta_and_episode_ids_distinct() {
        let cases = [
            (
                NativeDemoAction::Movie,
                "/detail/movie/helloview-demo:movie/helloview-demo:movie",
            ),
            (
                NativeDemoAction::Series,
                "/detail/series/helloview-demo:series",
            ),
            (
                NativeDemoAction::EpisodeOne,
                "/detail/series/helloview-demo:series/helloview-demo:series:1:1",
            ),
            (
                NativeDemoAction::EpisodeTwo,
                "/detail/series/helloview-demo:series/helloview-demo:series:1:2",
            ),
        ];
        for (action, expected) in cases {
            let url = Url::parse(action.link()).unwrap();
            assert_eq!(url.scheme(), "stremio");
            assert!(url.host_str().is_none_or(str::is_empty));
            assert!(url.query().is_none());
            assert!(url.fragment().is_none());
            assert_eq!(urlencoding::decode(url.path()).unwrap(), expected);
        }
    }

    #[test]
    fn native_requests_use_the_existing_open_media_protocol_unchanged() {
        for action in NativeDemoAction::value_variants() {
            let link = action.link();
            assert_eq!(
                crate::stremio_app::open_media::message(link),
                json!(["open-media", link])
            );
        }
    }
}
