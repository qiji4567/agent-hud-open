//! Project only the routing headers of local notifications onto the existing HUD.
//! Flights have no delivery or acknowledgement side effects.
use agent_hud_messaging::Flight;
use std::{
    collections::BTreeSet,
    fs,
    io::{BufRead, BufReader, Read},
    path::{Path, PathBuf},
    time::SystemTime,
};

fn endpoint(label: &str) -> Option<&'static str> {
    let label = label.trim();
    let role = match label.strip_prefix('[') {
        Some(line) => line.split_once(']')?.1.trim(),
        None => label,
    };
    match role.to_ascii_lowercase().as_str() {
        "codex" => Some("codex"),
        "cursor" => Some("cursor"),
        "grok" => Some("grok"),
        "qoder" => Some("qoder"),
        "qoder cn" | "qoder-cn" | "qodercn" => Some("qoder-cn"),
        "antigravity" => Some("antigravity"),
        _ => None,
    }
}

fn flight(bytes: &[u8]) -> Option<Flight> {
    let mut lines = bytes.splitn(4, |byte| *byte == b'\n');
    std::str::from_utf8(lines.next()?)
        .ok()?
        .trim()
        .parse::<u64>()
        .ok()?;
    let from = endpoint(std::str::from_utf8(lines.next()?).ok()?)?;
    let to = endpoint(std::str::from_utf8(lines.next()?).ok()?)?;
    // Require a terminated header. Neither decode nor interpret the body.
    lines.next()?;
    if from == to {
        return None;
    }
    let (a, b) = if from < to { (from, to) } else { (to, from) };
    Some(Flight {
        from: from.into(),
        to: to.into(),
        from_left: from == a,
        lane: format!("agenttalk:{a}|{b}"),
        ..Flight::default()
    })
}

fn read_header(path: &Path) -> Option<Flight> {
    let mut input = BufReader::with_capacity(1, fs::File::open(path).ok()?.take(4096));
    let mut header = Vec::new();
    for _ in 0..3 {
        input.read_until(b'\n', &mut header).ok()?;
    }
    flight(&header)
}

#[derive(Default)]
pub(super) struct Feed {
    folder: PathBuf,
    seen: Option<(SystemTime, BTreeSet<PathBuf>)>,
}

impl Feed {
    pub(super) fn local() -> Option<Self> {
        let mut feed = Self {
            folder: std::env::home_dir()?.join("Library/Caches/local.codex.AgentTalk"),
            seen: None,
        };
        feed.poll();
        Some(feed)
    }

    pub(super) fn poll(&mut self) -> Vec<Flight> {
        self.changed().unwrap_or_default()
    }

    fn changed(&mut self) -> Option<Vec<Flight>> {
        let stamp = match fs::metadata(&self.folder) {
            Ok(metadata) => metadata.modified().ok()?,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                self.seen = Some((SystemTime::UNIX_EPOCH, BTreeSet::new()));
                return None;
            }
            Err(_) => return None,
        };
        if self.seen.as_ref().is_some_and(|s| s.0 == stamp) {
            return None;
        }
        let mut files = BTreeSet::new();
        for item in fs::read_dir(&self.folder).ok()? {
            let entry = item.ok()?;
            let path = entry.path();
            if path.extension().is_some_and(|s| s == "talk") && entry.file_type().ok()?.is_file() {
                files.insert(path);
            }
        }
        let enabled = fs::symlink_metadata(self.folder.join("native-flights.enabled"))
            .ok()
            .filter(|m| m.file_type().is_file())
            .and_then(|m| m.modified().ok());
        let mut pending = Vec::new();
        if let (Some((_, old)), Some(since)) = (&self.seen, enabled) {
            for path in files.difference(old) {
                if let Ok(at) = path.symlink_metadata().and_then(|m| m.modified()) {
                    if at >= since {
                        pending.push((at, path));
                    }
                }
            }
        }
        pending.sort();
        let result = pending
            .into_iter()
            .filter_map(|(_, path)| read_header(path))
            .collect();
        self.seen = Some((stamp, files));
        Some(result)
    }
}

#[cfg(test)]
#[path = "agent_talk_test.rs"]
mod tests;

#[cfg(test)]
#[test]
fn ignore_history_and_duplicates() {
    let dir = tempfile::tempdir().unwrap();
    let folder = dir.path();
    let message = b"1\n[demo] Grok\nCursor\nprivate";
    fs::write(folder.join("old.talk"), message).unwrap();
    fs::write(folder.join("native-flights.enabled"), "").unwrap();
    let mut feed = Feed {
        folder: folder.into(),
        seen: None,
    };
    assert!(feed.poll().is_empty());
    fs::write(folder.join("new.talk"), message).unwrap();
    feed.seen.as_mut().unwrap().0 = SystemTime::UNIX_EPOCH;
    assert_eq!(feed.poll().len(), 1);
    assert!(feed.poll().is_empty());
    fs::remove_file(folder.join("native-flights.enabled")).unwrap();
    fs::write(folder.join("disabled.talk"), message).unwrap();
    feed.seen.as_mut().unwrap().0 = SystemTime::UNIX_EPOCH;
    assert!(feed.poll().is_empty());
}

#[cfg(test)]
#[test]
fn first_publish_and_enable_boundary() {
    let dir = tempfile::tempdir().unwrap();
    let folder = dir.path().join("cache");
    let mut feed = Feed {
        folder: folder.clone(),
        seen: None,
    };
    assert!(feed.poll().is_empty());
    fs::create_dir(&folder).unwrap();
    let old = folder.join("disabled.talk");
    fs::write(&old, b"1\nCursor\nCodex\n").unwrap();
    fs::File::options()
        .write(true)
        .open(&old)
        .unwrap()
        .set_modified(SystemTime::UNIX_EPOCH + std::time::Duration::from_secs(1))
        .unwrap();
    fs::write(folder.join("native-flights.enabled"), "").unwrap();
    fs::write(folder.join("first.talk"), b"2\nCursor\nGrok\n").unwrap();
    let events = feed.poll();
    assert_eq!(events.len(), 1);
    assert_eq!(events[0].to, "grok");
}
