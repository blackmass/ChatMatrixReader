//! Plugins: the parts that need no Tauri (the checks of names and paths, the secret that goes into the address of a plugin).
//! Tested alone: `rustc --test --edition 2021 pluginlib.rs` (with extlib.rs next to it: `#[path]` below).
//!
//! A plugin lives in a folder of `plugins/` of the program folder (its name is its own: the id of the plugin is in its plugin.json, not in the name of the folder) and is shown in a sandboxed frame from the address
//! `cmrplug://localhost/<token>/<file>` (Windows: `http://cmrplug.localhost/<token>/<file>`). The token is made by this program when the plugin is started (one per plugin
//! and per run) and is told only to the page that starts the plugin: another plugin does not know it and so cannot read these files.
use std::collections::HashMap;
use std::hash::{BuildHasher, Hasher};
use std::path::Path;
use std::sync::Mutex;

/// The id of a plugin (in its plugin.json; the program asks for at least 20 characters): lower case letters, digits, '-' and '_'.
pub fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 100 && id.bytes().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-' || c == b'_')
}

/// The name of the folder of a plugin in `plugins/`: one name (no separator, no "..", not hidden, no drive or stream name, no control character, no space or dot at the end).
pub fn valid_dir(dir: &str) -> bool {
    !dir.is_empty() && dir.len() <= 200 && !dir.starts_with('.') && !dir.contains('/') && valid_rel(dir)
}

/// A path inside a plugin folder, as the address gives it: no "..", no drive or stream names, no back slash, not absolute, no empty or hidden-name tricks.
pub fn valid_rel(rel: &str) -> bool {
    !rel.is_empty()
        && rel.len() <= 300
        && !rel.starts_with('/')
        && !rel.contains("..")
        && !rel.contains(':')
        && !rel.contains('\\')
        && !rel.contains('\0')
        && !rel.split('/').any(|s| s.is_empty() || s.ends_with('.') || s.ends_with(' '))
}

/// Is `file` really inside `root` (links and junctions are followed: one that leads out does not count)?
pub fn inside(root: &Path, file: &Path) -> bool {
    match (std::fs::canonicalize(root), std::fs::canonicalize(file)) {
        (Ok(r), Ok(f)) => f.starts_with(&r),
        _ => false,
    }
}

/// 128 bits that nobody outside this program can guess: keys the system gave to the hasher (they come from the system's random numbers) mixed with the clock.
fn random_hex() -> String {
    let mut out = String::new();
    for i in 0..2u64 {
        let mut h = std::collections::hash_map::RandomState::new().build_hasher();
        let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
        h.write_u128(t);
        h.write_u64(i);
        out.push_str(&format!("{:016x}", h.finish()));
    }
    out
}

/// An exact host name that the pages of a plugin may load code from (the same rule as `validHost` of core/plugins.js): labels of lower case letters, digits and '-', at least one dot,
/// the last label starts with a letter; no wildcard, port, path, user name, address of a network or local name.
pub fn valid_host(h: &str) -> bool {
    if h.len() < 3 || h.len() > 253 || h != h.to_ascii_lowercase() {
        return false;
    }
    let labels: Vec<&str> = h.split('.').collect();
    if labels.len() < 2 {
        return false;
    }
    for l in &labels {
        let b = l.as_bytes();
        if b.is_empty() || b.len() > 63 || b[0] == b'-' || b[b.len() - 1] == b'-' || !b.iter().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == b'-') {
            return false;
        }
    }
    if !labels[labels.len() - 1].as_bytes()[0].is_ascii_lowercase() {
        return false;                                                   // (the last label begins with a letter: 10.0.0.1 is not a name)
    }
    const LOCAL: [&str; 7] = [".local", ".localhost", ".internal", ".lan", ".home", ".corp", ".intranet"];
    h != "localhost" && !LOCAL.iter().any(|e| h.ends_with(e))
}

/// The policy (CSP) of every page and file of a plugin: its own address only, and nothing from the network, except the hosts the user allowed this plugin to run code from
/// (the permission "external"): from those the page may load scripts and pictures and make requests, but **not styles** (a style sheet of another site could change how the whole
/// page looks), fonts or frames.
pub fn csp(me: &str, external: &[String]) -> String {
    let mut ext: Vec<String> = Vec::new();
    for h in external {
        if valid_host(h) && !ext.contains(h) && ext.len() < MAX_EXTERNAL {
            ext.push(h.clone());
        }
    }
    let more = |base: String| if ext.is_empty() { base } else { format!("{base} {}", ext.iter().map(|h| format!("https://{h}")).collect::<Vec<_>>().join(" ")) };
    format!(
        "default-src {me} blob: data:; script-src {}; style-src {me} 'unsafe-inline'; img-src {}; font-src {me} data:; connect-src {}; worker-src {me} blob:; frame-src 'none'; object-src 'none'; base-uri {me}; form-action 'none'",
        more(format!("{me} 'unsafe-inline' blob:")),
        more(format!("{me} data: blob:")),
        more(format!("{me} blob: data:"))
    )
}

/// How many hosts one plugin may run code from.
pub const MAX_EXTERNAL: usize = 8;

/// plugin id <-> token, for this run of the program.
pub struct Tokens {
    by_token: Mutex<HashMap<String, String>>,
    by_id: Mutex<HashMap<String, String>>,
    dirs: Mutex<HashMap<String, String>>,               // plugin id -> the name of its folder (the page of the plugin is served from there)
    external: Mutex<HashMap<String, Vec<String>>>,     // plugin id -> the hosts it may run code from (given when the plugin is started; the pages' policy is made from it)
}

impl Tokens {
    pub fn new() -> Tokens {
        Tokens { by_token: Mutex::new(HashMap::new()), by_id: Mutex::new(HashMap::new()), dirs: Mutex::new(HashMap::new()), external: Mutex::new(HashMap::new()) }
    }
    /// The hosts a plugin may run code from (only the valid ones, at most MAX_EXTERNAL): set when the plugin is started, for as long as that run lasts.
    pub fn set_external(&self, id: &str, hosts: &[String]) {
        let mut list: Vec<String> = Vec::new();
        for h in hosts {
            if valid_host(h) && !list.contains(h) && list.len() < MAX_EXTERNAL {
                list.push(h.clone());
            }
        }
        self.external.lock().unwrap().insert(id.to_string(), list);
    }
    /// The hosts the plugin of this token may run code from (none for a token that is not known).
    pub fn external_of(&self, token: &str) -> Vec<String> {
        let Some(id) = self.id_of(token) else { return Vec::new() };
        self.external.lock().unwrap().get(&id).cloned().unwrap_or_default()
    }
    /// The token of a plugin (made the first time). `renew`: a new one (the old address stops working): when the plugin is started again.
    pub fn token_for(&self, id: &str, dir: &str, renew: bool) -> Result<String, String> {
        if !valid_id(id) {
            return Err("bad plugin id".into());
        }
        if !valid_dir(dir) {
            return Err("bad plugin folder".into());
        }
        self.dirs.lock().unwrap().insert(id.to_string(), dir.to_string());          // (the folder it is in now: a plugin whose folder was renamed is served from the new one when it starts again)
        let mut by_id = self.by_id.lock().unwrap();
        let mut by_token = self.by_token.lock().unwrap();
        if !renew {
            if let Some(t) = by_id.get(id) {
                return Ok(t.clone());
            }
        }
        if let Some(old) = by_id.get(id) {
            by_token.remove(old);
        }
        let t = random_hex();
        by_token.insert(t.clone(), id.to_string());
        by_id.insert(id.to_string(), t.clone());
        Ok(t)
    }
    pub fn id_of(&self, token: &str) -> Option<String> {
        self.by_token.lock().unwrap().get(token).cloned()
    }
    /// The folder of the plugin of this token.
    pub fn dir_of(&self, token: &str) -> Option<String> {
        let id = self.id_of(token)?;
        self.dirs.lock().unwrap().get(&id).cloned()
    }
    /// The plugin is stopped: its address stops working.
    pub fn forget(&self, id: &str) {
        if let Some(t) = self.by_id.lock().unwrap().remove(id) {
            self.by_token.lock().unwrap().remove(&t);
        }
        self.external.lock().unwrap().remove(id);
        self.dirs.lock().unwrap().remove(id);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids() {
        assert!(valid_id("community-watch_9f3a"));
        for bad in ["", "Big", "a b", "a/b", "a.b", "../x", &"a".repeat(101)] {
            assert!(!valid_id(bad), "{bad}");
        }
    }

    #[test]
    fn hosts_and_policy() {
        for ok in ["wow.zamimg.com", "nether.wowhead.com", "a.b", "x-y.example.org", "a1.co"] {
            assert!(valid_host(ok), "{ok}");
        }
        for bad in ["", "localhost", "a", "*.zamimg.com", "Wow.zamimg.com", "wow.zamimg.com:443", "wow.zamimg.com/js", "https://wow.zamimg.com", "10.0.0.1", "a..b", "-a.com", "a-.com", "a.com.", "x.local", "router.lan", "user@a.com", "a b.com", "a.1com", &format!("{}.com", "a".repeat(64))] {
            assert!(!valid_host(bad), "{bad}");
        }
        let me = "http://cmrplug.localhost";
        let none = csp(me, &[]);
        assert!(none.contains("script-src http://cmrplug.localhost 'unsafe-inline' blob:;"), "{none}");
        assert!(!none.contains("https://"), "{none}");
        let hosts = vec!["wow.zamimg.com".to_string(), "nether.wowhead.com".to_string(), "bad host".to_string(), "*.evil.com".to_string(), "wow.zamimg.com".to_string()];
        let p = csp(me, &hosts);
        assert!(p.contains("script-src http://cmrplug.localhost 'unsafe-inline' blob: https://wow.zamimg.com https://nether.wowhead.com;"), "{p}");
        assert!(p.contains("img-src http://cmrplug.localhost data: blob: https://wow.zamimg.com https://nether.wowhead.com;"), "{p}");
        assert!(p.contains("connect-src http://cmrplug.localhost blob: data: https://wow.zamimg.com https://nether.wowhead.com;"), "{p}");
        assert!(p.contains("style-src http://cmrplug.localhost 'unsafe-inline';"), "styles are never opened: {p}");
        assert!(p.contains("font-src http://cmrplug.localhost data:;") && p.contains("frame-src 'none'") && p.contains("object-src 'none'"), "{p}");
        assert!(!p.contains("bad host") && !p.contains("evil"), "{p}");
        let many: Vec<String> = (0..20).map(|i| format!("h{i}.example.com")).collect();
        assert_eq!(csp(me, &many).matches("https://h").count(), MAX_EXTERNAL * 3, "at most MAX_EXTERNAL hosts, in three lists");
    }

    #[test]
    fn external_hosts_of_a_run() {
        let t = Tokens::new();
        let a = t.token_for("one", "dir", false).unwrap();
        assert!(t.external_of(&a).is_empty());
        t.set_external("one", &["wow.zamimg.com".to_string(), "x".to_string(), "wow.zamimg.com".to_string()]);
        assert_eq!(t.external_of(&a), vec!["wow.zamimg.com".to_string()]);
        assert!(t.external_of("not a token").is_empty());
        t.set_external("one", &[]);
        assert!(t.external_of(&a).is_empty());
        t.set_external("one", &["a.example.com".to_string()]);
        t.forget("one");
        let b = t.token_for("one", "dir", false).unwrap();
        assert!(t.external_of(&b).is_empty(), "a plugin that was stopped has no hosts");
    }

    #[test]
    fn paths() {
        for ok in ["index.html", "js/main.mjs", "a-b/c_d.css"] {
            assert!(valid_rel(ok), "{ok}");
        }
        for bad in ["", "/etc/x", "../x", "a/../b", "a\\b", "c:x", "a//b", "a/", "a./b", "a /b", "x\0y"] {
            assert!(!valid_rel(bad), "{bad}");
        }
    }

    #[test]
    fn tokens() {
        let t = Tokens::new();
        let a = t.token_for("one", "dir", false).unwrap();
        let b = t.token_for("two", "dir2", false).unwrap();
        assert_eq!(a.len(), 32);
        assert_ne!(a, b);
        assert_eq!(t.token_for("one", "dir", false).unwrap(), a);
        assert_eq!(t.id_of(&a).as_deref(), Some("one"));
        let a2 = t.token_for("one", "dir", true).unwrap();
        assert_ne!(a, a2);
        assert!(t.id_of(&a).is_none());
        t.forget("one");
        assert!(t.id_of(&a2).is_none());
        assert!(t.token_for("Bad", "dir", false).is_err());
        assert_ne!(random_hex(), random_hex());
    }

    #[test]
    fn folders() {
        for ok in ["forever-auction", "My Plugin", "플러그인", "a.b", "x_y-1"] {
            assert!(valid_dir(ok), "{ok}");
        }
        for bad in ["", ".hidden", "a/b", "../x", "..", "a\\b", "c:x", "x.", "x ", "x\0y"] {
            assert!(!valid_dir(bad), "{bad}");
        }
        let t = Tokens::new();
        let a = t.token_for("some-plugin-id", "folder one", false).unwrap();
        assert_eq!(t.dir_of(&a).as_deref(), Some("folder one"));
        assert!(t.token_for("some-plugin-id", "../x", false).is_err());
        let a2 = t.token_for("some-plugin-id", "folder two", true).unwrap();
        assert_eq!(t.dir_of(&a2).as_deref(), Some("folder two"));
        assert!(t.dir_of(&a).is_none());
        t.forget("some-plugin-id");
        assert!(t.dir_of(&a2).is_none());
        assert!(inside(&std::env::temp_dir(), &std::env::temp_dir().join(".")));
    }
}
