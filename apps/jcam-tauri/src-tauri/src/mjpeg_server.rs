use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use image::codecs::jpeg::JpegEncoder;
use jcam_capture::{PacketSnapshot, RawStreamSubscriber};

/// Ephemeral loopback-only HTTP server delivering:
/// - `GET /frame?after=<seq>` — HTTP/1.1 keep-alive single-JPEG long-poll (reliable in WebKitGTK)
/// - `GET /stream` — live MJPEG multipart stream
/// - `GET /photo/<filename>` — saved capture images from `captures/`
/// - `GET /overlay/<filename>` — custom transparent PNG overlays from `overlays/`
pub struct LocalMediaServer {
    base_url: String,
    subscriber: Arc<Mutex<Option<RawStreamSubscriber>>>,
}

impl LocalMediaServer {
    pub fn start(captures_dir: PathBuf, overlays_dir: PathBuf) -> std::io::Result<Self> {
        let listener = TcpListener::bind("127.0.0.1:0")?;
        let port = listener.local_addr()?.port();
        let subscriber = Arc::new(Mutex::new(None));
        let server_sub = Arc::clone(&subscriber);

        thread::Builder::new()
            .name("jcam-media-http".to_owned())
            .spawn(move || {
                for incoming in listener.incoming() {
                    let Ok(stream) = incoming else { continue };
                    let _ = stream.set_nodelay(true);
                    let _ = stream.set_read_timeout(Some(Duration::from_secs(15)));
                    let sub_ref = Arc::clone(&server_sub);
                    let cap_dir = captures_dir.clone();
                    let ovl_dir = overlays_dir.clone();
                    let _ = thread::Builder::new()
                        .name("jcam-http-conn".to_owned())
                        .spawn(move || handle_client(stream, sub_ref, &cap_dir, &ovl_dir));
                }
            })?;

        Ok(Self {
            base_url: format!("http://127.0.0.1:{port}"),
            subscriber,
        })
    }

    pub fn base_url(&self) -> &str {
        &self.base_url
    }

    pub fn set_subscriber(&self, sub: Option<RawStreamSubscriber>) {
        if let Ok(mut guard) = self.subscriber.lock() {
            *guard = sub;
        }
    }
}

fn handle_client(
    mut stream: TcpStream,
    subscriber: Arc<Mutex<Option<RawStreamSubscriber>>>,
    captures_dir: &Path,
    overlays_dir: &Path,
) {
    let mut reader = BufReader::new(match stream.try_clone() {
        Ok(s) => s,
        Err(_) => return,
    });

    // Reuse TCP connection across sequential `/frame` fetches (HTTP/1.1 keep-alive).
    loop {
        let mut request_line = String::new();
        match reader.read_line(&mut request_line) {
            Ok(0) | Err(_) => return,
            Ok(_) => {}
        }

        // Drain request headers until blank line.
        let mut close_requested = false;
        loop {
            let mut line = String::new();
            match reader.read_line(&mut line) {
                Ok(0) | Err(_) => return,
                Ok(_) => {
                    let trimmed = line.trim();
                    if trimmed.is_empty() {
                        break;
                    }
                    if trimmed.eq_ignore_ascii_case("connection: close") {
                        close_requested = true;
                    }
                }
            }
        }

        let mut parts = request_line.split_whitespace();
        let method = parts.next().unwrap_or("");
        let raw_target = parts.next().unwrap_or("/");

        if method == "OPTIONS" {
            let _ = stream.write_all(
                concat!(
                    "HTTP/1.1 204 No Content\r\n",
                    "Access-Control-Allow-Origin: *\r\n",
                    "Access-Control-Allow-Methods: GET, OPTIONS\r\n",
                    "Access-Control-Expose-Headers: X-Frame-Seq\r\n",
                    "Content-Length: 0\r\n\r\n",
                )
                .as_bytes(),
            );
            if close_requested {
                return;
            }
            continue;
        }

        if method != "GET" {
            let _ = write_status(&mut stream, "405 Method Not Allowed", b"", true);
            return;
        }

        let (path, query) = raw_target
            .split_once('?')
            .map_or((raw_target, ""), |(p, q)| (p, q));

        if path == "/frames" {
            serve_binary_frames(&mut stream, &subscriber);
            return;
        } else if path == "/frame" {
            let after_seq = parse_query_u64(query, "after").unwrap_or(0);
            let ok = serve_single_frame(&mut stream, &subscriber, after_seq, close_requested);
            if !ok || close_requested {
                return;
            }
        } else if path == "/stream" {
            serve_mjpeg_stream(&mut stream, &subscriber);
            return;
        } else if let Some(name) = path.strip_prefix("/photo/") {
            serve_static_image(&mut stream, captures_dir, name, close_requested);
            if close_requested {
                return;
            }
        } else if let Some(name) = path.strip_prefix("/overlay/") {
            serve_static_image(&mut stream, overlays_dir, name, close_requested);
            if close_requested {
                return;
            }
        } else {
            let _ = write_status(&mut stream, "404 Not Found", b"not found", true);
            return;
        }
    }
}

fn serve_single_frame(
    stream: &mut TcpStream,
    subscriber_slot: &Arc<Mutex<Option<RawStreamSubscriber>>>,
    after_seq: u64,
    close: bool,
) -> bool {
    let sub = match subscriber_slot.lock().ok().and_then(|g| g.clone()) {
        Some(sub) => sub,
        None => {
            let _ = write_status(stream, "503 Service Unavailable", b"no active camera", true);
            return false;
        }
    };

    let Some(packet) = sub.next_after(after_seq) else {
        let _ = write_status(stream, "503 Service Unavailable", b"stream closed", true);
        return false;
    };

    let Some(jpeg) = packet_to_jpeg(&packet) else {
        let _ = write_status(stream, "500 Internal Server Error", b"encode failed", true);
        return false;
    };

    let conn = if close { "close" } else { "keep-alive" };
    let header = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: image/jpeg\r\nContent-Length: {}\r\nX-Frame-Seq: {}\r\nCache-Control: no-store\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Expose-Headers: X-Frame-Seq\r\nConnection: {conn}\r\n\r\n",
        jpeg.len(),
        packet.seq,
    );

    stream.write_all(header.as_bytes()).is_ok()
        && stream.write_all(&jpeg).is_ok()
        && stream.flush().is_ok()
}

fn serve_binary_frames(
    stream: &mut TcpStream,
    subscriber_slot: &Arc<Mutex<Option<RawStreamSubscriber>>>,
) {
    let mut sub = match subscriber_slot.lock().ok().and_then(|g| g.clone()) {
        Some(sub) => sub,
        None => {
            let _ = write_status(stream, "503 Service Unavailable", b"no active camera", true);
            return;
        }
    };

    let header = concat!(
        "HTTP/1.1 200 OK\r\n",
        "Content-Type: application/octet-stream\r\n",
        "Cache-Control: no-store\r\n",
        "Access-Control-Allow-Origin: *\r\n",
        "Connection: close\r\n\r\n",
    );
    if stream.write_all(header.as_bytes()).is_err() {
        return;
    }

    while let Some(packet) = sub.next_packet() {
        let Some(jpeg) = packet_to_jpeg(&packet) else {
            continue;
        };
        let Ok(len) = u32::try_from(jpeg.len()) else {
            continue;
        };
        if stream.write_all(&len.to_be_bytes()).is_err()
            || stream.write_all(&jpeg).is_err()
            || stream.flush().is_err()
        {
            break;
        }
    }
}

fn serve_mjpeg_stream(
    stream: &mut TcpStream,
    subscriber_slot: &Arc<Mutex<Option<RawStreamSubscriber>>>,
) {
    let mut sub = match subscriber_slot.lock().ok().and_then(|g| g.clone()) {
        Some(sub) => sub,
        None => {
            let _ = write_status(stream, "503 Service Unavailable", b"no active camera", true);
            return;
        }
    };

    let header = concat!(
        "HTTP/1.1 200 OK\r\n",
        "Content-Type: multipart/x-mixed-replace; boundary=jcamframe\r\n",
        "Cache-Control: no-store, no-cache, must-revalidate\r\n",
        "Access-Control-Allow-Origin: *\r\n",
        "Connection: close\r\n\r\n",
    );
    if stream.write_all(header.as_bytes()).is_err() {
        return;
    }

    while let Some(packet) = sub.next_packet() {
        let Some(jpeg) = packet_to_jpeg(&packet) else {
            continue;
        };
        let part_hdr = format!(
            "--jcamframe\r\nContent-Type: image/jpeg\r\nContent-Length: {}\r\n\r\n",
            jpeg.len()
        );
        if stream.write_all(part_hdr.as_bytes()).is_err()
            || stream.write_all(&jpeg).is_err()
            || stream.write_all(b"\r\n").is_err()
            || stream.flush().is_err()
        {
            break;
        }
    }
}

fn packet_to_jpeg(packet: &PacketSnapshot) -> Option<Arc<[u8]>> {
    if let Some(mjpeg) = packet.mjpeg.as_ref() {
        return Some(Arc::clone(mjpeg));
    }
    let frame = packet.decode_rgba().ok()?;
    let mut out = Vec::new();
    let mut enc = JpegEncoder::new_with_quality(&mut out, 85);
    let mut rgb = Vec::with_capacity((frame.width() * frame.height() * 3) as usize);
    for px in frame.rgba().as_chunks::<4>().0 {
        rgb.extend_from_slice(&px[0..3]);
    }
    enc.encode(
        &rgb,
        frame.width(),
        frame.height(),
        image::ExtendedColorType::Rgb8,
    )
    .ok()?;
    Some(Arc::from(out))
}

fn serve_static_image(stream: &mut TcpStream, dir: &Path, encoded_name: &str, close: bool) {
    let name = percent_decode(encoded_name);
    if !is_safe_filename(&name) {
        let _ = write_status(stream, "400 Bad Request", b"invalid filename", close);
        return;
    }

    let path = dir.join(&name);
    let Ok(bytes) = fs::read(&path) else {
        let _ = write_status(stream, "404 Not Found", b"not found", close);
        return;
    };

    let content_type = if name.to_ascii_lowercase().ends_with(".png") {
        "image/png"
    } else if name.to_ascii_lowercase().ends_with(".jpg")
        || name.to_ascii_lowercase().ends_with(".jpeg")
    {
        "image/jpeg"
    } else {
        "application/octet-stream"
    };

    let conn = if close { "close" } else { "keep-alive" };
    let header = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nCache-Control: no-cache\r\nAccess-Control-Allow-Origin: *\r\nConnection: {conn}\r\n\r\n",
        bytes.len()
    );
    let _ = stream.write_all(header.as_bytes());
    let _ = stream.write_all(&bytes);
    let _ = stream.flush();
}

fn write_status(
    stream: &mut TcpStream,
    status: &str,
    body: &[u8],
    close: bool,
) -> std::io::Result<()> {
    let conn = if close { "close" } else { "keep-alive" };
    let hdr = format!(
        "HTTP/1.1 {status}\r\nContent-Length: {}\r\nAccess-Control-Allow-Origin: *\r\nConnection: {conn}\r\n\r\n",
        body.len()
    );
    stream.write_all(hdr.as_bytes())?;
    stream.write_all(body)?;
    stream.flush()
}

fn parse_query_u64(query: &str, key: &str) -> Option<u64> {
    query.split('&').find_map(|pair| {
        let (k, v) = pair.split_once('=')?;
        (k == key).then(|| v.parse::<u64>().ok()).flatten()
    })
}

pub fn is_safe_filename(name: &str) -> bool {
    !name.is_empty()
        && !name.contains('/')
        && !name.contains('\\')
        && !name.contains("..")
        && !name.contains('\0')
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%'
            && i + 2 < bytes.len()
            && let Ok(hex_str) = std::str::from_utf8(&bytes[i + 1..i + 3])
            && let Ok(val) = u8::from_str_radix(hex_str, 16)
        {
            out.push(val);
            i += 3;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_path_traversal_filenames() {
        assert!(is_safe_filename("photo_12345.png"));
        assert!(!is_safe_filename("../secret.png"));
        assert!(!is_safe_filename("sub/photo.png"));
        assert!(!is_safe_filename("sub\\photo.png"));
        assert!(!is_safe_filename(""));
    }

    #[test]
    fn percent_decodes_spaces_in_filenames() {
        assert_eq!(percent_decode("my%20overlay%201.png"), "my overlay 1.png");
    }

    #[test]
    fn parses_after_seq_query_param() {
        assert_eq!(parse_query_u64("after=42&v=1", "after"), Some(42));
        assert_eq!(parse_query_u64("v=1", "after"), None);
    }
}
