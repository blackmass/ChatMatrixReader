//! The broadcast output (docs/HANDOFF.md 4-0dh): a small web server on the loopback address (127.0.0.1) that gives the text of a translation window to a browser source of OBS (or any browser).
//! No Tauri in here, nothing but the standard library, so it is tested alone: `rustc --test --edition 2021 obslib.rs`.
//!
//! What it serves (GET only, every answer without CORS headers, `Host` must be 127.0.0.1:<port> or localhost:<port>: a web page of another origin cannot read it, and a name that points here by DNS is refused):
//!   /  or /obs.html     the page (app/obs.html), and the other .html .js .mjs .css files of the app folder (the page's modules), read only
//!   /fonts/<file>       the fonts of the fonts folder; /fontlist the list of them (JSON); /locale/<file>.txt the language files
//!   /events             Server-Sent Events: `reset`, then what the program last said (`config`, `i18n`) and the last lines (`feed`), then every new one. Nothing is asked of the program per client.
//! The program gives what is sent through `Hub::publish(kind, json)` (kind: feed | config | i18n; `feed` goes into a history of the last HISTORY items for a client that comes later).
use std::collections::{HashMap, VecDeque};
use std::io::{Read, Write};
use std::net::{Shutdown, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::mpsc::{channel, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::time::Duration;

pub const HISTORY: usize = 400;
const MAX_CLIENTS: usize = 32;
const MAX_HEAD: usize = 8192;
const MAX_FILE: u64 = 20 * 1024 * 1024;
const KINDS: [&str; 3] = ["feed", "config", "i18n"];

struct State {
    last: HashMap<String, String>,           // kind -> the last message of that kind (config, i18n): a client that comes gets it first
    history: VecDeque<String>,              // the last feed messages
    clients: Vec<Sender<String>>,
}

/// What is sent to the clients. Cloned freely (it is a handle).
#[derive(Clone)]
pub struct Hub(Arc<Mutex<State>>);

impl Hub {
    pub fn new() -> Hub {
        Hub(Arc::new(Mutex::new(State { last: HashMap::new(), history: VecDeque::new(), clients: Vec::new() })))
    }
    /// A message for every client (and, for `feed`, for the ones that come later). `json` is one line of JSON; a kind that is not known is dropped.
    pub fn publish(&self, kind: &str, json: &str) {
        if !KINDS.contains(&kind) {
            return;
        }
        let one: String = json.chars().filter(|c| *c != '\n' && *c != '\r').collect();
        let msg = format!("event: {kind}\ndata: {one}\n\n");
        let mut s = self.0.lock().unwrap();
        if kind == "feed" {
            s.history.push_back(msg.clone());
            while s.history.len() > HISTORY {
                s.history.pop_front();
            }
        } else {
            s.last.insert(kind.to_string(), msg.clone());
        }
        s.clients.retain(|c| c.send(msg.clone()).is_ok());
    }
    /// How many clients are connected now.
    pub fn clients(&self) -> usize {
        self.0.lock().unwrap().clients.len()
    }
    /// A new client: its channel, and what it must be given first (the last config, i18n, then the history), made under one lock so that nothing is lost or given twice.
    fn subscribe(&self) -> (std::sync::mpsc::Receiver<String>, Vec<String>) {
        let (tx, rx) = channel();
        let mut s = self.0.lock().unwrap();
        let mut first = Vec::new();
        for k in ["i18n", "config"] {
            if let Some(m) = s.last.get(k) {
                first.push(m.clone());
            }
        }
        first.extend(s.history.iter().cloned());
        s.clients.push(tx);
        (rx, first)
    }
}

/// A path inside a folder, as the address gives it (already decoded): no "..", no drive or stream names, no back slash, not absolute, no empty parts, no hidden-name tricks.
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

pub fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let hex = |c: u8| (c as char).to_digit(16);
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let (Some(h), Some(l)) = (hex(b[i + 1]), hex(b[i + 2])) {
                out.push((h * 16 + l) as u8);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn mime(path: &str) -> &'static str {
    let ext = path.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    match ext.as_str() {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" => "application/json; charset=utf-8",
        "txt" => "text/plain; charset=utf-8",
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        "ttc" => "font/collection",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        _ => "application/octet-stream",
    }
}

const FONT_EXT: [&str; 5] = ["ttf", "otf", "ttc", "woff", "woff2"];
const APP_EXT: [&str; 4] = ["html", "js", "mjs", "css"];
fn ext_of(path: &str) -> String {
    path.rsplit('.').next().unwrap_or("").to_ascii_lowercase()
}

/// What an address asks for.
#[derive(Debug, PartialEq)]
pub enum Route {
    App(String),
    Font(String),
    Locale(String),
    FontList,
    Events,
    NotFound,
}

/// The address (path and query) -> what it asks for. Only what the page needs is a route: the page and the modules of the app folder (.html .js .mjs .css), the fonts, the language files.
pub fn route(target: &str) -> Route {
    let path = target.split('?').next().unwrap_or("");
    let path = path.split('#').next().unwrap_or("");
    if path == "/" || path == "/obs.html" {
        return Route::App("obs.html".into());
    }
    if path == "/events" {
        return Route::Events;
    }
    if path == "/fontlist" {
        return Route::FontList;
    }
    let decoded = percent_decode(path);
    let Some(rel) = decoded.strip_prefix('/') else { return Route::NotFound };
    if !valid_rel(rel) {
        return Route::NotFound;
    }
    if let Some(f) = rel.strip_prefix("fonts/") {
        return if !f.contains('/') && FONT_EXT.contains(&ext_of(f).as_str()) { Route::Font(f.to_string()) } else { Route::NotFound };
    }
    if let Some(f) = rel.strip_prefix("locale/") {
        return if !f.contains('/') && ext_of(f) == "txt" { Route::Locale(f.to_string()) } else { Route::NotFound };
    }
    if APP_EXT.contains(&ext_of(rel).as_str()) {
        return Route::App(rel.to_string());
    }
    Route::NotFound
}

/// The `Host` header must name this server: 127.0.0.1 or localhost with the port (a page of another origin, or a name that DNS points here, is refused).
pub fn host_ok(host: &str, port: u16) -> bool {
    let h = host.trim().to_ascii_lowercase();
    h == format!("127.0.0.1:{port}") || h == format!("localhost:{port}")
}

fn respond(s: &mut TcpStream, code: u16, text: &str, ctype: &str, body: &[u8]) {
    let head = format!(
        "HTTP/1.1 {code} {text}\r\nContent-Type: {ctype}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let _ = s.write_all(head.as_bytes());
    let _ = s.write_all(body);
    let _ = s.flush();
}

/// The head of a request: reads up to the empty line. -> (method, target, host header), None when it is not a request.
fn read_head(s: &mut TcpStream) -> Option<(String, String, String)> {
    let mut buf = Vec::new();
    let mut chunk = [0u8; 1024];
    while buf.len() < MAX_HEAD {
        let n = s.read(&mut chunk).ok()?;
        if n == 0 {
            return None;
        }
        buf.extend_from_slice(&chunk[..n]);
        if buf.windows(4).any(|w| w == b"\r\n\r\n") {
            break;
        }
    }
    let text = String::from_utf8_lossy(&buf).into_owned();
    let mut lines = text.split("\r\n");
    let first = lines.next()?;
    let mut parts = first.split(' ');
    let method = parts.next()?.to_string();
    let target = parts.next()?.to_string();
    let mut host = String::new();
    for l in lines {
        if let Some((k, v)) = l.split_once(':') {
            if k.trim().eq_ignore_ascii_case("host") {
                host = v.trim().to_string();
            }
        }
    }
    Some((method, target, host))
}

fn file_answer(s: &mut TcpStream, root: &Path, rel: &str) {
    let file = root.join(rel);
    let inside = match (std::fs::canonicalize(root), std::fs::canonicalize(&file)) {
        (Ok(r), Ok(f)) => f.starts_with(&r),
        _ => false,
    };
    if !inside {
        return respond(s, 404, "Not Found", "text/plain; charset=utf-8", b"no");
    }
    match std::fs::metadata(&file) {
        Ok(m) if m.is_file() && m.len() <= MAX_FILE => match std::fs::read(&file) {
            Ok(bytes) => respond(s, 200, "OK", mime(rel), &bytes),
            Err(_) => respond(s, 404, "Not Found", "text/plain; charset=utf-8", b"no"),
        },
        _ => respond(s, 404, "Not Found", "text/plain; charset=utf-8", b"no"),
    }
}

fn font_list(fonts: &Path) -> String {
    let mut names: Vec<String> = match std::fs::read_dir(fonts) {
        Ok(rd) => rd
            .filter_map(|e| e.ok())
            .filter(|e| e.file_type().map(|t| t.is_file()).unwrap_or(false))
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .filter(|n| FONT_EXT.contains(&ext_of(n).as_str()) && !n.contains('"') && !n.contains('\\'))
            .collect(),
        Err(_) => Vec::new(),
    };
    names.sort();
    let items: Vec<String> = names.iter().map(|n| format!("\"{}\"", n)).collect();
    format!("[{}]", items.join(","))
}

fn events(s: &mut TcpStream, hub: &Hub, stop: &AtomicBool) {
    let head = "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-cache\r\nX-Accel-Buffering: no\r\nConnection: keep-alive\r\n\r\nretry: 2000\n\nevent: reset\ndata: {}\n\n";
    if s.write_all(head.as_bytes()).is_err() {
        return;
    }
    let (rx, first) = hub.subscribe();
    for m in first {
        if s.write_all(m.as_bytes()).is_err() {
            return;
        }
    }
    let _ = s.flush();
    while !stop.load(Ordering::Relaxed) {
        match rx.recv_timeout(Duration::from_secs(10)) {
            Ok(m) => {
                if s.write_all(m.as_bytes()).is_err() || s.flush().is_err() {
                    return;
                }
            }
            Err(RecvTimeoutError::Timeout) => {
                if s.write_all(b": ping\n\n").is_err() || s.flush().is_err() {
                    return;
                }
            }
            Err(RecvTimeoutError::Disconnected) => return,
        }
    }
}

struct Dirs {
    app: PathBuf,
    fonts: PathBuf,
    locale: PathBuf,
}

fn handle(mut s: TcpStream, port: u16, dirs: &Dirs, hub: &Hub, stop: &AtomicBool, count: &AtomicUsize) {
    let _ = s.set_read_timeout(Some(Duration::from_secs(5)));
    let Some((method, target, host)) = read_head(&mut s) else { return };
    if !host_ok(&host, port) {
        return respond(&mut s, 403, "Forbidden", "text/plain; charset=utf-8", b"no");
    }
    if method != "GET" {
        return respond(&mut s, 405, "Method Not Allowed", "text/plain; charset=utf-8", b"no");
    }
    match route(&target) {
        Route::App(rel) => file_answer(&mut s, &dirs.app, &rel),
        Route::Font(f) => file_answer(&mut s, &dirs.fonts, &f),
        Route::Locale(f) => file_answer(&mut s, &dirs.locale, &f),
        Route::FontList => respond(&mut s, 200, "OK", "application/json; charset=utf-8", font_list(&dirs.fonts).as_bytes()),
        Route::Events => {
            if count.fetch_add(1, Ordering::SeqCst) >= MAX_CLIENTS {
                count.fetch_sub(1, Ordering::SeqCst);
                return respond(&mut s, 503, "Service Unavailable", "text/plain; charset=utf-8", b"busy");
            }
            let _ = s.set_read_timeout(None);
            events(&mut s, hub, stop);
            count.fetch_sub(1, Ordering::SeqCst);
        }
        Route::NotFound => respond(&mut s, 404, "Not Found", "text/plain; charset=utf-8", b"no"),
    }
    let _ = s.shutdown(Shutdown::Both);
}

/// The server: listens on 127.0.0.1:<port> until `stop`.
pub struct Server {
    pub port: u16,
    hub: Hub,
    stop: Arc<AtomicBool>,
}

impl Server {
    /// `port` 0 = any free one (the tests). Fails with the reason in words when the port cannot be used.
    pub fn start(port: u16, app: PathBuf, fonts: PathBuf, locale: PathBuf) -> Result<Server, String> {
        let listener = TcpListener::bind(("127.0.0.1", port)).map_err(|e| match e.kind() {
            std::io::ErrorKind::AddrInUse => format!("the port {port} is already in use"),
            _ => format!("the port {port} cannot be used: {e}"),
        })?;
        let port = listener.local_addr().map_err(|e| e.to_string())?.port();
        listener.set_nonblocking(true).map_err(|e| e.to_string())?;
        let hub = Hub::new();
        let stop = Arc::new(AtomicBool::new(false));
        let (h2, s2) = (hub.clone(), stop.clone());
        let dirs = Arc::new(Dirs { app, fonts, locale });
        let count = Arc::new(AtomicUsize::new(0));
        std::thread::spawn(move || {
            while !s2.load(Ordering::Relaxed) {
                match listener.accept() {
                    Ok((stream, _)) => {
                        let _ = stream.set_nonblocking(false);
                        let (d, h, st, c) = (dirs.clone(), h2.clone(), s2.clone(), count.clone());
                        std::thread::spawn(move || handle(stream, port, &d, &h, &st, &c));
                    }
                    Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => std::thread::sleep(Duration::from_millis(50)),
                    Err(_) => std::thread::sleep(Duration::from_millis(200)),
                }
            }
        });
        Ok(Server { port, hub, stop })
    }
    pub fn hub(&self) -> &Hub {
        &self.hub
    }
    /// Stops accepting; the streams end within ten seconds (their next ping).
    pub fn stop(&self) {
        self.stop.store(true, Ordering::Relaxed);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("obslib_{}_{}", name, std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    fn get(port: u16, target: &str, host: Option<&str>) -> (u16, String, Vec<u8>) {
        let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap();
        let h = host.map(|h| h.to_string()).unwrap_or(format!("127.0.0.1:{port}"));
        s.write_all(format!("GET {target} HTTP/1.1\r\nHost: {h}\r\nConnection: close\r\n\r\n").as_bytes()).unwrap();
        let mut all = Vec::new();
        s.read_to_end(&mut all).unwrap();
        let split = all.windows(4).position(|w| w == b"\r\n\r\n").unwrap();
        let head = String::from_utf8_lossy(&all[..split]).into_owned();
        let code: u16 = head.split(' ').nth(1).unwrap().parse().unwrap();
        (code, head, all[split + 4..].to_vec())
    }

    #[test]
    fn routes() {
        assert_eq!(route("/"), Route::App("obs.html".into()));
        assert_eq!(route("/?win=2"), Route::App("obs.html".into()));
        assert_eq!(route("/obs.html?win=1"), Route::App("obs.html".into()));
        assert_eq!(route("/chatview.js"), Route::App("chatview.js".into()));
        assert_eq!(route("/core/theme.js"), Route::App("core/theme.js".into()));
        assert_eq!(route("/chatview.css"), Route::App("chatview.css".into()));
        assert_eq!(route("/events?x=1"), Route::Events);
        assert_eq!(route("/fontlist"), Route::FontList);
        assert_eq!(route("/fonts/Nanum%20Gothic.ttf"), Route::Font("Nanum Gothic.ttf".into()));
        assert_eq!(route("/fonts/%ED%8F%B0%ED%8A%B8.otf"), Route::Font("폰트.otf".into()));
        assert_eq!(route("/locale/en-US.txt"), Route::Locale("en-US.txt".into()));
        for bad in ["/../config.json", "/%2e%2e/config.json", "/core/../../config.json", "/fonts/../config.json", "/fonts/a/b.ttf", "/fonts/readme.txt", "/config.json", "/Glossary.txt", "/x.rs", "/a%00.js", "/c:/x.js", "/a\\b.js", "//etc/x.js", "/locale/x.json", "/app.js/", "noslash"] {
            assert_eq!(route(bad), Route::NotFound, "{bad}");
        }
    }

    #[test]
    fn hosts() {
        assert!(host_ok("127.0.0.1:5390", 5390) && host_ok("localhost:5390", 5390) && host_ok(" LOCALHOST:5390 ", 5390));
        for bad in ["", "127.0.0.1", "127.0.0.1:5391", "evil.example:5390", "localhost.evil.com:5390", "127.0.0.1.evil.com:5390", "[::1]:5390"] {
            assert!(!host_ok(bad, 5390), "{bad}");
        }
    }

    #[test]
    fn decode() {
        assert_eq!(percent_decode("a%20b"), "a b");
        assert_eq!(percent_decode("100%"), "100%");
        assert_eq!(percent_decode("%zz"), "%zz");
        assert_eq!(percent_decode("%e2%82%ac"), "€");
    }

    #[test]
    fn files_and_hosts() {
        let (app, fonts, locale) = (tmp("app"), tmp("fonts"), tmp("locale"));
        std::fs::create_dir_all(app.join("core")).unwrap();
        std::fs::write(app.join("obs.html"), "<html>page</html>").unwrap();
        std::fs::write(app.join("core/theme.js"), "export const a = 1;").unwrap();
        std::fs::write(app.join("secret.json"), "{}").unwrap();
        std::fs::write(app.parent().unwrap().join(format!("outside_{}.js", std::process::id())), "x").unwrap();
        std::fs::write(fonts.join("Nanum Gothic.ttf"), b"FONT").unwrap();
        std::fs::write(fonts.join("note.txt"), b"x").unwrap();
        std::fs::write(locale.join("en-US.txt"), "a = b").unwrap();
        let srv = Server::start(0, app.clone(), fonts.clone(), locale.clone()).unwrap();
        let p = srv.port;
        let (c, h, b) = get(p, "/?win=3", None);
        assert_eq!((c, b.as_slice()), (200, &b"<html>page</html>"[..]), "{h}");
        assert!(h.contains("text/html") && !h.to_lowercase().contains("access-control"), "{h}");
        let (c, h, b) = get(p, "/core/theme.js", None);
        assert_eq!((c, b.as_slice()), (200, &b"export const a = 1;"[..]));
        assert!(h.contains("text/javascript"), "{h}");
        assert_eq!(get(p, "/secret.json", None).0, 404, "only the page's own kinds of file");
        assert_eq!(get(p, "/%2e%2e/outside.js", None).0, 404);
        assert_eq!(get(p, "/missing.js", None).0, 404);
        let (c, _, b) = get(p, "/fonts/Nanum%20Gothic.ttf", None);
        assert_eq!((c, b.as_slice()), (200, &b"FONT"[..]));
        assert_eq!(get(p, "/fonts/note.txt", None).0, 404);
        assert_eq!(get(p, "/fontlist", None).2, b"[\"Nanum Gothic.ttf\"]".to_vec());
        assert_eq!(get(p, "/locale/en-US.txt", None).2, b"a = b".to_vec());
        assert_eq!(get(p, "/", Some("evil.example")).0, 403, "a name that is not this server is refused");
        assert_eq!(get(p, "/", Some(&format!("localhost:{p}"))).0, 200);
        let mut s = TcpStream::connect(("127.0.0.1", p)).unwrap();
        s.write_all(format!("POST / HTTP/1.1\r\nHost: 127.0.0.1:{p}\r\nContent-Length: 0\r\n\r\n").as_bytes()).unwrap();
        let mut all = String::new();
        s.read_to_string(&mut all).unwrap();
        assert!(all.starts_with("HTTP/1.1 405"), "{all}");
        srv.stop();
    }

    #[test]
    fn events_stream() {
        let (app, fonts, locale) = (tmp("app2"), tmp("fonts2"), tmp("locale2"));
        let srv = Server::start(0, app, fonts, locale).unwrap();
        let hub = srv.hub().clone();
        let p = srv.port;
        hub.publish("config", "{\"v\":1}");
        hub.publish("feed", "{\"seq\":1}");
        hub.publish("feed", "{\"seq\":2,\n\"x\":\"a\r\nb\"}");
        hub.publish("nonsense", "{}");
        let mut s = TcpStream::connect(("127.0.0.1", p)).unwrap();
        s.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
        s.write_all(format!("GET /events HTTP/1.1\r\nHost: 127.0.0.1:{p}\r\n\r\n").as_bytes()).unwrap();
        let mut got = String::new();
        let mut buf = [0u8; 4096];
        let want_first = "event: reset\ndata: {}\n\nevent: config\ndata: {\"v\":1}\n\nevent: feed\ndata: {\"seq\":1}\n\nevent: feed\ndata: {\"seq\":2,\"x\":\"ab\"}\n\n";
        while !got.contains(want_first) {
            let n = s.read(&mut buf).unwrap();
            assert!(n > 0, "stream ended: {got}");
            got.push_str(&String::from_utf8_lossy(&buf[..n]));
        }
        assert!(got.starts_with("HTTP/1.1 200") && got.contains("text/event-stream"), "{got}");
        assert!(!got.contains("nonsense"), "a kind that is not known is dropped");
        assert_eq!(hub.clients(), 1);
        hub.publish("feed", "{\"seq\":3}");
        let mut more = String::new();
        while !more.contains("{\"seq\":3}") {
            let n = s.read(&mut buf).unwrap();
            assert!(n > 0);
            more.push_str(&String::from_utf8_lossy(&buf[..n]));
        }
        assert!(more.contains("event: feed\ndata: {\"seq\":3}\n\n"), "{more}");
        // the history is kept at HISTORY items, the oldest go
        for i in 0..(HISTORY + 20) {
            hub.publish("feed", &format!("{{\"n\":{i}}}"));
        }
        let mut s2 = TcpStream::connect(("127.0.0.1", p)).unwrap();
        s2.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
        s2.write_all(format!("GET /events HTTP/1.1\r\nHost: localhost:{p}\r\n\r\n").as_bytes()).unwrap();
        let mut all = String::new();
        while !all.contains(&format!("{{\"n\":{}}}", HISTORY + 19)) {
            let n = s2.read(&mut buf).unwrap();
            assert!(n > 0);
            all.push_str(&String::from_utf8_lossy(&buf[..n]));
        }
        assert_eq!(all.matches("event: feed").count(), HISTORY, "the last HISTORY items");
        assert!(!all.contains("{\"seq\":3}") && all.contains("{\"n\":20}") && !all.contains("{\"n\":19}"), "the oldest are gone");
        drop(s);
        drop(s2);
        srv.stop();
    }

    #[test]
    fn port_in_use() {
        let a = Server::start(0, tmp("a"), tmp("b"), tmp("c")).unwrap();
        let e = Server::start(a.port, tmp("a"), tmp("b"), tmp("c")).err().unwrap();
        assert!(e.contains("already in use"), "{e}");
        a.stop();
    }
}
