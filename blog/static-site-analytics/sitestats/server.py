"""Site stats: visitor numbers of a static site on one page.

    python server.py

Reads Google Analytics 4 through the read-only service account whose key is at
config.KEY_FILE, keeps each answer in memory for a few minutes, and serves the
page in static/ on config.HOST:config.PORT (this machine only by default).
"""

from __future__ import annotations

import argparse
import json
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import config
from ga import GA, GAError
from reports import RANGES, Reports

STATIC = Path(__file__).resolve().parent / "static"
TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
         ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8",
         ".svg": "image/svg+xml"}


class Cache:
    """Payloads kept in memory for a fixed time; one fetch at a time per key."""

    def __init__(self):
        self._items: dict[str, tuple[float, dict]] = {}
        self._locks: dict[str, threading.Lock] = {}
        self._guard = threading.Lock()

    def get(self, key: str, ttl: float, fetch) -> dict:
        with self._guard:
            lock = self._locks.setdefault(key, threading.Lock())
        with lock:
            hit = self._items.get(key)
            if hit and hit[0] > time.time():
                return hit[1]
            payload = fetch()
            self._items[key] = (time.time() + ttl, payload)
            return payload


REPORTS = Reports(GA(config.PROPERTY_ID, config.KEY_FILE))
CACHE = Cache()


class Handler(BaseHTTPRequestHandler):
    server_version = "sitestats"

    def do_GET(self):  # noqa: N802
        parts = urlsplit(self.path)
        if parts.path == "/":
            return self._file(STATIC / "index.html")
        if parts.path.startswith("/static/") and ".." not in parts.path:
            return self._file(STATIC / parts.path[len("/static/"):])
        if parts.path == "/api/realtime":
            return self._payload("realtime", config.REALTIME_TTL, REPORTS.realtime)
        if parts.path == "/api/stats":
            key = parse_qs(parts.query).get("range", ["30d"])[0]
            if key not in RANGES:
                return self._json({"error": f"unknown range {key!r}"}, 400)
            return self._payload(f"stats:{key}", config.STATS_TTL, lambda: REPORTS.stats(key))
        self._json({"error": "not found"}, 404)

    def _payload(self, key: str, ttl: float, fetch) -> None:
        try:
            self._json(CACHE.get(key, ttl, fetch))
        except GAError as err:
            self._json({"error": f"Google Analytics: {err}"}, 502)
        except OSError as err:  # network trouble on the way to Google
            self._json({"error": f"could not reach Google Analytics: {err}"}, 502)

    def _file(self, path: Path) -> None:
        if not path.is_file():
            return self._json({"error": "not found"}, 404)
        self._send(200, path.read_bytes(), TYPES.get(path.suffix, "application/octet-stream"))

    def _json(self, obj: dict, status: int = 200) -> None:
        self._send(status, json.dumps(obj, ensure_ascii=False).encode(), TYPES[".json"])

    def _send(self, status: int, body: bytes, ctype: str) -> None:
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, fmt, *args):  # one line per request on stdout
        print(f"{self.log_date_time_string()} {self.client_address[0]} {fmt % args}", flush=True)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--port", type=int, default=config.PORT)
    ap.add_argument("--host", default=config.HOST)
    args = ap.parse_args()
    print(f"sitestats on http://{args.host}:{args.port}/  (GA property {config.PROPERTY_ID})", flush=True)
    ThreadingHTTPServer((args.host, args.port), Handler).serve_forever()


if __name__ == "__main__":
    main()
