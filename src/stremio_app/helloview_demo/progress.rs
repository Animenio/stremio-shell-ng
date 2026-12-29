//! Local playback state for the three synthetic demonstration assets.
use serde::{Deserialize, Serialize};
use std::{
    fs::{self, File, OpenOptions},
    io::{self, Read, Write},
    path::{Path, PathBuf},
};

const MAX_FILE_BYTES: u64 = 4096;
const MAX_CLIP_MS: u64 = 75_000;
const SCHEMA_VERSION: u32 = 1;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Progress {
    #[serde(rename = "movie:helloview-demo")]
    pub movie: u64,
    #[serde(rename = "series:helloview-demo:1:1")]
    pub episode_one: u64,
    #[serde(rename = "series:helloview-demo:1:2")]
    pub episode_two: u64,
}

impl Progress {
    fn valid(self) -> bool {
        [self.movie, self.episode_one, self.episode_two]
            .iter()
            .all(|value| *value <= MAX_CLIP_MS)
    }

    pub fn from_snapshot(json: &str) -> Option<Self> {
        if json.len() as u64 > MAX_FILE_BYTES {
            return None;
        }
        let positions: Self = serde_json::from_str(json).ok()?;
        positions.valid().then_some(positions)
    }

    fn merge_changes(self, previous: Self, current: Self) -> Self {
        Self {
            movie: if current.movie != previous.movie {
                current.movie
            } else {
                self.movie
            },
            episode_one: if current.episode_one != previous.episode_one {
                current.episode_one
            } else {
                self.episode_one
            },
            episode_two: if current.episode_two != previous.episode_two {
                current.episode_two
            } else {
                self.episode_two
            },
        }
    }
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct ProgressFile {
    version: u32,
    positions_ms: Progress,
}

fn read_progress(path: &Path) -> Option<Progress> {
    let mut bytes = Vec::new();
    File::open(path)
        .ok()?
        .take(MAX_FILE_BYTES + 1)
        .read_to_end(&mut bytes)
        .ok()?;
    if bytes.len() as u64 > MAX_FILE_BYTES {
        return None;
    }
    let file: ProgressFile = serde_json::from_slice(&bytes).ok()?;
    (file.version == SCHEMA_VERSION && file.positions_ms.valid()).then_some(file.positions_ms)
}

fn write_progress(path: &Path, positions: Progress) -> Result<(), io::Error> {
    let parent = path
        .parent()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "Missing progress directory"))?;
    let temp = parent.join(format!("progress-{}.tmp", uuid::Uuid::new_v4()));
    let result = (|| {
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temp)?;
        serde_json::to_writer(
            &mut file,
            &ProgressFile {
                version: SCHEMA_VERSION,
                positions_ms: positions,
            },
        )
        .map_err(io::Error::other)?;
        file.flush()?;
        file.sync_all()?;
        drop(file);
        fs::rename(&temp, path)?;
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temp);
    }
    result
}

pub struct ProgressStore {
    path: PathBuf,
    last_snapshot: Progress,
}

impl ProgressStore {
    pub fn open(path: PathBuf) -> Self {
        let last_snapshot = read_progress(&path).unwrap_or_default();
        Self {
            path,
            last_snapshot,
        }
    }

    pub fn seed(&self) -> Progress {
        self.last_snapshot
    }

    pub fn save(&mut self, snapshot: Progress) -> io::Result<()> {
        if !snapshot.valid() {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "Invalid demo positions",
            ));
        }
        if snapshot == self.last_snapshot {
            return Ok(());
        }
        // Merge only changed clip positions, avoiding overwriting an unchanged clip
        // from an earlier snapshot when a second demo window saved that clip.
        let disk = read_progress(&self.path).unwrap_or(self.last_snapshot);
        let merged = disk.merge_changes(self.last_snapshot, snapshot);
        write_progress(&self.path, merged)?;
        self.last_snapshot = snapshot;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::{Progress, ProgressStore};
    use std::{fs, path::PathBuf};

    struct TestDir(PathBuf);

    impl TestDir {
        fn new() -> Self {
            let path = std::env::temp_dir()
                .join(format!("helloview-progress-{}", uuid::Uuid::new_v4()));
            fs::create_dir(&path).unwrap();
            Self(path)
        }

        fn file(&self) -> PathBuf {
            self.0.join("playback-progress.json")
        }
    }

    impl Drop for TestDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn separate_movie_and_episode_positions_survive_reopening() {
        let dir = TestDir::new();
        let data = Progress {
            movie: 21_500,
            episode_one: 7_000,
            episode_two: 43_800,
        };
        let mut store = ProgressStore::open(dir.file());
        assert_eq!(store.seed(), Progress::default());
        store.save(data).unwrap();
        drop(store);
        let mut store = ProgressStore::open(dir.file());
        assert_eq!(store.seed(), data);
        let ended = Progress {
            movie: 0,
            ..data
        };
        store.save(ended).unwrap();
        assert_eq!(ProgressStore::open(dir.file()).seed(), ended);
    }

    #[test]
    fn bad_or_oversized_storage_is_ignored() {
        let dir = TestDir::new();
        fs::write(dir.file(), "not JSON").unwrap();
        assert_eq!(ProgressStore::open(dir.file()).seed(), Progress::default());
        fs::write(dir.file(), vec![b' '; 4097]).unwrap();
        assert_eq!(ProgressStore::open(dir.file()).seed(), Progress::default());
    }

    #[test]
    fn only_known_integer_bounded_positions_are_accepted() {
        let valid = r#"{"movie:helloview-demo":75000,"series:helloview-demo:1:1":1000,"series:helloview-demo:1:2":0}"#;
        assert!(Progress::from_snapshot(valid).is_some());
        assert!(Progress::from_snapshot(&valid.replace("75000", "75001")).is_none());
        assert!(Progress::from_snapshot(&valid.replace("75000", "-1")).is_none());
        assert!(Progress::from_snapshot(&valid.replace("75000", "1.5")).is_none());
        assert!(Progress::from_snapshot(&valid.replace("movie:helloview-demo", "unknown")).is_none());
        assert!(Progress::from_snapshot(&valid.replace('}', ",\"other\":1}")).is_none());
        assert!(Progress::from_snapshot("null").is_none());
    }

    #[test]
    fn unchanged_clip_is_preserved_when_another_store_has_saved_it() {
        let dir = TestDir::new();
        let mut one = ProgressStore::open(dir.file());
        let mut two = ProgressStore::open(dir.file());
        one.save(Progress {
            movie: 20_000,
            ..Progress::default()
        })
        .unwrap();
        two.save(Progress {
            episode_one: 40_000,
            ..Progress::default()
        })
        .unwrap();
        assert_eq!(
            ProgressStore::open(dir.file()).seed(),
            Progress {
                movie: 20_000,
                episode_one: 40_000,
                episode_two: 0,
            }
        );
    }

    #[test]
    fn invalid_snapshot_does_not_replace_valid_storage() {
        let dir = TestDir::new();
        let mut store = ProgressStore::open(dir.file());
        let saved = Progress {
            movie: 1_000,
            ..Progress::default()
        };
        store.save(saved).unwrap();
        assert!(store
            .save(Progress {
                episode_two: 80_000,
                ..saved
            })
            .is_err());
        assert_eq!(ProgressStore::open(dir.file()).seed(), saved);
    }
}
