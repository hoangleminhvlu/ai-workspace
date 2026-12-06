"""Máy chủ http nhỏ cho chẩn đoán trên CI: /ping trả 200 (có CORS), /report ghi kết quả JSON vào tệp đích."""
import http.server
import sys

OUT = sys.argv[2]


class H(http.server.BaseHTTPRequestHandler):
    def _ok(self, body=b"pong"):
        self.send_response(200)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        self._ok()

    def do_POST(self):
        data = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        with open(OUT, "ab") as f:
            f.write(data + b"\n")
        self._ok(b"ok")

    def log_message(self, *a):
        sys.stderr.write("diag_server: " + (a[0] % a[1:]) + "\n")


http.server.ThreadingHTTPServer(("0.0.0.0", int(sys.argv[1])), H).serve_forever()
