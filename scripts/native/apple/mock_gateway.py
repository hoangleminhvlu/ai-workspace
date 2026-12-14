"""AI Gateway giả lập cho CI Apple (CHỈ dùng trên máy macOS của GitHub): DỮ LIỆU MẪU, không có dữ liệu thật.

    python3 mock_gateway.py <cổng> <fixtures.json>

- GET /api/...: trả phản hồi mẫu trong fixtures.json (khớp đường dẫn + query, rồi chỉ đường dẫn); không có thì 404.
  Không bao giờ trả 401, để AI Workspace không tự đăng xuất phiên mẫu.
- POST / PUT / DELETE /api/...: 200 {"status": "SUCCESS"} (không ghi gì).
- /tour/*: bắt tay giữa tour.js (chạy trong ứng dụng) và kịch bản chụp màn hình:
    POST /tour/arm        bắt đầu tour (ứng dụng ghi phiên mẫu rồi tải lại)
    POST /tour/disarm     dừng tour (trước khi mở ứng dụng trên thiết bị kế tiếp)
    GET  /tour/state      { armed, go, ready, name, done }
    GET  /tour/ready?i=&name=   ứng dụng đã mở xong trang thứ i
    POST /tour/go?i=      kịch bản đã chụp, cho ứng dụng sang trang thứ i
    GET  /tour/done       ứng dụng đi hết các trang
"""
import http.server
import json
import sys
import threading
from urllib.parse import parse_qs, urlsplit

FIXTURES = json.load(open(sys.argv[2], encoding="utf-8"))
BY_PATH = {}
for key, value in FIXTURES.items():
    BY_PATH.setdefault(urlsplit(key).path, value)

LOCK = threading.Lock()
TOUR = {"armed": False, "go": 0, "ready": -1, "name": "", "done": False}


class H(http.server.BaseHTTPRequestHandler):
    def _send(self, status, body):
        data = json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self):
        self._send(200, {})

    def _tour(self, url):
        q = {k: v[0] for k, v in parse_qs(url.query).items()}
        with LOCK:
            if url.path == "/tour/arm":
                TOUR.update(armed=True, go=0, ready=-1, name="", done=False)
            elif url.path == "/tour/disarm":
                TOUR.update(armed=False, go=0, ready=-1, name="", done=False)
            elif url.path == "/tour/ready":
                TOUR.update(ready=int(q.get("i", -1)), name=q.get("name", ""))
            elif url.path == "/tour/go":
                TOUR["go"] = int(q.get("i", 0))
            elif url.path == "/tour/done":
                TOUR["done"] = True
            return dict(TOUR)

    def do_GET(self):
        url = urlsplit(self.path)
        if url.path.startswith("/tour/"):
            return self._send(200, self._tour(url))
        if url.path == "/ping":
            return self._send(200, {"status": "SUCCESS"})
        hit = FIXTURES.get(self.path) or BY_PATH.get(url.path)
        if hit:
            return self._send(hit.get("status", 200), hit["body"])
        self._send(404, {"detail": "AI Gateway giả lập: không có dữ liệu mẫu cho " + url.path})

    def _write(self):
        url = urlsplit(self.path)
        length = int(self.headers.get("Content-Length") or 0)
        if length:
            self.rfile.read(length)
        if url.path.startswith("/tour/"):
            return self._send(200, self._tour(url))
        self._send(200, {"status": "SUCCESS", "message": "AI Gateway giả lập: không ghi dữ liệu."})

    do_POST = do_PUT = do_PATCH = do_DELETE = _write

    def log_message(self, *a):
        sys.stderr.write("mock_gateway: " + (a[0] % a[1:]) + "\n")


# Chỉ nghe trên loopback: macOS 26 hỏi quyền "mạng cục bộ" khi Python nghe trên 0.0.0.0 (hộp thoại che ảnh chụp, chặn kết nối)
SERVER = http.server.ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), H)
print(f"mock_gateway: nghe ở 127.0.0.1:{sys.argv[1]}, {len(FIXTURES)} phản hồi mẫu", file=sys.stderr, flush=True)
SERVER.serve_forever()
