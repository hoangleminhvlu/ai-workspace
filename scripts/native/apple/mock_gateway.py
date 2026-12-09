#!/usr/bin/env python3
"""Mock AI Gateway: a local, in-memory stand-in for the iThunder AI Platform backend, so the AI Workspace client
(iOS Simulator / Capacitor, Tauri, Vite dev server) can be exercised with different role accounts.

Standard library only (asyncio + a minimal HTTP/1.1 and WebSocket implementation). Python 3.8+.

Run:
    python3 scripts/native/apple/mock_gateway.py [--port 8787] [--no-step-up] [--quiet]

In the app, type the AI Gateway address:  http://localhost:8787   (iOS Simulator reaches the Mac on localhost)

Accounts (PassCode -> account). Login returns status SUCCESS directly, so no FaceID / camera step is needed.
    111111  admin     Nguyen Quoc Quan   - Quan tri vien To chuc: every identity/system permission, comm archive, edu can_manage
    222222  manager   Tran Thu Ha        - unit manager of CNPM (identity scoped to unit CNPM), Truong Bo mon in edu
    333333  member    Le Minh Khoa       - member, comm allowed, project PROJ1
    444444  visitor   Khach (uid 1162000)- shared visitor account: comm NOT allowed, Public store read-only, no edu
    555555  lecturer  TS. Pham Thanh Son - LDAP role "active" (Giang vien): teaches CS101/AI301, co-teaches CS201
    666666  student   Ngo Gia Bao        - LDAP role "shared" (Sinh vien): enrolled in CS101 (+lab), AI301, CS498, CS499
    000000  (none)    returns JOIN_REQUIRED to exercise the "become a visitor" offer

Tokens are "mock.<account>" so they survive a restart of the mock. State (messages, uploads, grades...) is in memory only.

Sensitive writes (PassCode reset, deactivate, recycle, FaceID reset, cloud-AI keys, storage links) answer HTTP 428 the
first time so the step-up dialog shows; enter the same account's PassCode. --no-step-up disables this.

Unknown endpoints are logged to stderr as "UNHANDLED" and answered with {"status": "SUCCESS"}; GET /__mock/unhandled
lists them, and they are printed again on Ctrl-C.
"""
import argparse
import asyncio
import base64
import datetime as dt
import hashlib
import json
import random
import re
import struct
import sys
import time
import uuid
from urllib.parse import parse_qs, quote, urlsplit

UTC = dt.timezone.utc
QUIET = False
STEP_UP_ENABLED = True
UNHANDLED = {}
PORT = 8787


def log(*parts):
    sys.stderr.write("mock_gateway: " + " ".join(str(p) for p in parts) + "\n")
    sys.stderr.flush()


def now():
    return dt.datetime.now(UTC)


def iso(t):
    return t.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def ago(days=0, hours=0, minutes=0):
    return iso(now() - dt.timedelta(days=days, hours=hours, minutes=minutes))


def ahead(days=0, hours=0, minutes=0):
    return iso(now() + dt.timedelta(days=days, hours=hours, minutes=minutes))


def parse_iso(s):
    if not s:
        return None
    try:
        return dt.datetime.fromisoformat(str(s).replace("Z", "+00:00"))
    except ValueError:
        return None


def human_size(n):
    n = float(n)
    for unit in ("Bytes", "KB", "MB", "GB"):
        if n < 1024 or unit == "GB":
            return f"{int(n)} {unit}" if unit == "Bytes" else f"{n:.1f} {unit}"
        n /= 1024
    return f"{n:.1f} GB"


# ======================================================================================================================
# Organization, accounts, directory
# ======================================================================================================================

ORG_ID = "DEMO"
ORG_NAME = "Tổ chức Demo"

ACCOUNTS = {
    "admin": dict(passcode="111111", uid="1160001", owner_id="AD0001", name="Nguyễn Quốc Quản", role="admin",
                  title="Quản trị viên Tổ chức", email="admin@demo.local", roles=["admin", "member"]),
    "manager": dict(passcode="222222", uid="1160002", owner_id="QL0001", name="Trần Thu Hà", role="manager",
                    title="Trưởng Bộ môn Công nghệ Phần mềm", email="ha.tt@demo.local", roles=["manager:CNPM", "active:CNPM"]),
    "member": dict(passcode="333333", uid="1160003", owner_id="NV0001", name="Lê Minh Khoa", role="member",
                   title="Kỹ sư AI", email="khoa.lm@demo.local", roles=["member", "member:PROJ1"]),
    "visitor": dict(passcode="444444", uid="1162000", owner_id="KHACH", name="Khách của Tổ chức", role="visitor",
                    title="Tài khoản Khách dùng chung", email="guest@demo.local", roles=["visitor"]),
    "lecturer": dict(passcode="555555", uid="1160005", owner_id="GV0001", name="TS. Phạm Thanh Sơn", role="active",
                     title="Giảng viên", email="son.pt@demo.local", roles=["active:CNPM", "member:PROJ1"]),
    "student": dict(passcode="666666", uid="1160006", owner_id="2274802010001", name="Ngô Gia Bảo", role="shared",
                    title="Sinh viên K27", email="bao.ng@student.demo.local", roles=["shared:K27"]),
}
JOIN_PASSCODE = "000000"
for _key, _a in ACCOUNTS.items():
    _a["key"] = _key

ROLE_LABELS = {"admin": "Quản trị viên", "manager": "Quản lý Đơn vị", "member": "Thành viên", "partner": "Đối tác",
               "intern": "Thực tập", "active": "Giảng viên", "idle": "Thỉnh giảng", "shared": "Sinh viên",
               "graded": "Đã tốt nghiệp", "stoped": "Dừng học", "visitor": "Khách"}

# uid -> person record (identity + comm + edu names)
USERS = {}


def add_person(uid, owner_id, name, title, roles, status="active", faceid=True, email=None, account=None):
    USERS[uid] = dict(uid_number=uid, owner_id=owner_id, name=name, title=title, roles=list(roles), status=status,
                      faceid_enrolled=faceid and status == "active", emails=[email] if email else [],
                      display_name=name.split()[-1] if name else "", mobile="09" + uid[-8:] if name else "",
                      telephone="", postal_address="", description="", account=account,
                      passtime_ms=None, devices=[], photos=None)


for _key, _a in ACCOUNTS.items():
    add_person(_a["uid"], _a["owner_id"], _a["name"], _a["title"], _a["roles"], email=_a["email"],
               faceid=_key != "visitor", account=_key)

_extra = [
    ("GV0002", "ThS. Đỗ Thị Lan", "Giảng viên", ["active:CNPM"], "active"),
    ("GV0003", "TS. Vũ Hoàng Nam", "Giảng viên", ["active:HTTT"], "active"),
    ("GV0004", "ThS. Bùi Quang Huy", "Giảng viên thỉnh giảng", ["idle:CNPM"], "active"),
    ("GV0005", "PGS.TS. Đặng Văn Long", "Trưởng Bộ môn KHMT", ["active:KHMT", "manager:KHMT"], "active"),
    ("NV0002", "Hoàng Minh Tuấn", "Kỹ sư dữ liệu", ["member", "member:PROJ1"], "active"),
    ("NV0003", "Kiều Bảo Ngọc", "Chuyên viên đào tạo", ["member"], "active"),
    ("NV0004", "Lâm Gia Huy", "Đối tác doanh nghiệp (AITech)", ["partner"], "active"),
    ("NV0005", "Đoàn Thị Yến", "Thực tập sinh", ["intern:PROJ1"], "inactive"),
    ("NV0006", "Châu Văn Phúc", "Kỹ thuật viên", ["member"], "suspended"),
    ("2274802010002", "Trịnh Mai Anh", "Sinh viên K27", ["shared:K27"], "active"),
    ("2274802010003", "Phan Đức Trí", "Sinh viên K27", ["shared:K27"], "active"),
    ("2274802010004", "Hồ Ngọc Hân", "Sinh viên K27", ["shared:K27"], "active"),
    ("2274802010005", "Lý Thành Đạt", "Sinh viên K27", ["shared:K27"], "active"),
    ("2274802010006", "Mai Phương Thảo", "Sinh viên K27", ["shared:K27"], "active"),
    ("2374802010007", "Cao Nhật Minh", "Sinh viên K28", ["shared:K28"], "active"),
    ("2374802010008", "Dương Khánh Linh", "Sinh viên K28", ["shared:K28"], "inactive"),
    ("2174802010009", "Tạ Quốc Việt", "Sinh viên K26", ["stoped:K26"], "active"),
]
for _i, (_oid, _name, _title, _roles, _st) in enumerate(_extra):
    _uid = str(1160010 + _i)
    _mail = (_oid.lower() + "@student.demo.local") if _oid[0].isdigit() else (_oid.lower() + "@demo.local")
    add_person(_uid, _oid, _name, _title, _roles, status=_st, email=_mail, faceid=_i % 3 != 2)
for _i in range(3):
    add_person(str(1169990 + _i), "", "", "", [], status="template", faceid=False)

BY_OWNER = {u["owner_id"]: u for u in USERS.values() if u["owner_id"]}
FAKE_ONLINE = {uid: (i % 2 == 0) for i, uid in enumerate(USERS) if not USERS[uid]["account"]}
TOKEN_PREFIX = "mock."


def account_by_token(token):
    if token and token.startswith(TOKEN_PREFIX):
        return ACCOUNTS.get(token[len(TOKEN_PREFIX):])
    return None


def name_of_owner(owner_id):
    u = BY_OWNER.get(owner_id)
    return u["name"] if u else owner_id


def names_for(owner_ids):
    return {o: name_of_owner(o) for o in owner_ids if o}


def role_obj(r):
    role, _, unit = r.partition(":")
    return {"value": f"{ORG_ID}:{r}", "role": role, "unit": unit or ""}


# ======================================================================================================================
# HTTP plumbing
# ======================================================================================================================

class Resp:
    def __init__(self, status=200, body=b"", ctype="application/json; charset=utf-8", headers=None):
        self.status, self.body, self.ctype, self.headers = status, body, ctype, headers or {}


class Stream:
    def __init__(self, agen, ctype="text/event-stream; charset=utf-8"):
        self.agen, self.ctype = agen, ctype


def J(obj, status=200):
    return Resp(status, json.dumps(obj, ensure_ascii=False).encode("utf-8"))


def ok(**kw):
    d = {"status": "SUCCESS", "message": kw.pop("message", "Đã thực hiện (mock).")}
    d.update(kw)
    return d


def err(status, detail):
    return J({"detail": detail}, status)


def file_resp(data, filename, ctype="application/octet-stream"):
    disp = f"attachment; filename=\"{filename.encode('ascii', 'replace').decode()}\"; filename*=UTF-8''{quote(filename)}"
    return Resp(200, data, ctype, {"Content-Disposition": disp})


class Request:
    def __init__(self, method, target, headers, body):
        self.method = method
        parts = urlsplit(target)
        self.path = parts.path
        self.query = {k: v[0] for k, v in parse_qs(parts.query, keep_blank_values=True).items()}
        self.headers = headers
        self.body = body
        self.json, self.form, self.files = {}, {}, []
        ctype = headers.get("content-type", "")
        try:
            if "application/json" in ctype and body:
                self.json = json.loads(body.decode("utf-8")) or {}
            elif "application/x-www-form-urlencoded" in ctype:
                self.form = {k: v[0] for k, v in parse_qs(body.decode("utf-8"), keep_blank_values=True).items()}
            elif "multipart/form-data" in ctype:
                self.form, self.files = parse_multipart(body, ctype)
        except (ValueError, UnicodeDecodeError) as e:
            log("could not parse body:", e)
        if not isinstance(self.json, dict):
            self.json = {"_": self.json}
        auth = headers.get("authorization", "")
        self.token = auth[7:].strip() if auth.lower().startswith("bearer ") else ""
        self.acct = account_by_token(self.token)

    def field(self, name, default=None):
        for src in (self.json, self.form):
            if name in src:
                return src[name]
        return default


def parse_multipart(body, ctype):
    m = re.search(r'boundary="?([^";]+)"?', ctype)
    fields, files = {}, []
    if not m:
        return fields, files
    boundary = ("--" + m.group(1)).encode()
    for part in body.split(boundary)[1:]:
        if part.startswith(b"--"):
            break
        part = part[2:] if part.startswith(b"\r\n") else part
        head, _, data = part.partition(b"\r\n\r\n")
        if data.endswith(b"\r\n"):
            data = data[:-2]
        head_s = head.decode("utf-8", "replace")
        nm = re.search(r'name="([^"]*)"', head_s)
        fn = re.search(r'filename="([^"]*)"', head_s)
        name = nm.group(1) if nm else ""
        if fn is not None:
            if fn.group(1):
                files.append((name, fn.group(1), data))
        else:
            fields[name] = data.decode("utf-8", "replace")
    return fields, files


ALLOWED_ORIGIN = re.compile(r"^(capacitor://localhost|ionic://localhost|tauri://localhost|https?://tauri\.localhost"
                            r"|https?://(localhost|127\.0\.0\.1|\[::1\])(:\d+)?)$", re.I)


def cors_headers(req_headers):
    origin = req_headers.get("origin", "")
    if not origin:
        return {}
    if not ALLOWED_ORIGIN.match(origin):
        log("origin not in the allow-list, allowing anyway (mock):", origin)
    h = {"Access-Control-Allow-Origin": origin, "Vary": "Origin",
         "Access-Control-Allow-Credentials": "true",
         "Access-Control-Expose-Headers": "Content-Disposition"}
    return h


ROUTES = []


def route(method, pattern, public=False):
    rx = re.compile("^" + pattern + "$")

    def deco(fn):
        ROUTES.append((method, rx, fn, public))
        return fn
    return deco


async def dispatch(req):
    for method, rx, fn, public in ROUTES:
        if method != req.method:
            continue
        m = rx.match(req.path)
        if not m:
            continue
        if not public and req.acct is None:
            return err(401, "Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại!" if req.token else "Chưa đăng nhập.")
        res = fn(req, *m.groups())
        if asyncio.iscoroutine(res):
            res = await res
        return res
    key = f"{req.method} {re.sub(r'/[0-9]+(?=/|$)', '/{id}', req.path)}"
    UNHANDLED[key] = UNHANDLED.get(key, 0) + 1
    log("UNHANDLED", req.method, req.path, ("query=" + json.dumps(req.query, ensure_ascii=False)) if req.query else "")
    return {"status": "SUCCESS", "message": "Mock: endpoint chưa được mô phỏng."}


async def write_response(writer, req_headers, res, keep_alive):
    if isinstance(res, (dict, list)):
        res = J(res)
    base = {"Connection": "keep-alive" if keep_alive else "close", "Cache-Control": "no-store"}
    base.update(cors_headers(req_headers))
    if isinstance(res, Stream):
        head = [f"HTTP/1.1 200 OK", f"Content-Type: {res.ctype}", "Transfer-Encoding: chunked",
                "X-Accel-Buffering: no"] + [f"{k}: {v}" for k, v in base.items()]
        writer.write(("\r\n".join(head) + "\r\n\r\n").encode())
        await writer.drain()
        try:
            async for piece in res.agen:
                data = piece.encode("utf-8") if isinstance(piece, str) else piece
                if data:
                    writer.write(f"{len(data):X}\r\n".encode() + data + b"\r\n")
                    await writer.drain()
            writer.write(b"0\r\n\r\n")
            await writer.drain()
        except (ConnectionError, asyncio.CancelledError):
            raise ConnectionError("client went away during stream")
        return 200
    reason = {200: "OK", 204: "No Content", 400: "Bad Request", 401: "Unauthorized", 403: "Forbidden",
              404: "Not Found", 409: "Conflict", 410: "Gone", 422: "Unprocessable Entity",
              428: "Precondition Required", 500: "Internal Server Error"}.get(res.status, "OK")
    head = [f"HTTP/1.1 {res.status} {reason}", f"Content-Type: {res.ctype}", f"Content-Length: {len(res.body)}"]
    head += [f"{k}: {v}" for k, v in {**base, **res.headers}.items()]
    writer.write(("\r\n".join(head) + "\r\n\r\n").encode("utf-8") + res.body)
    await writer.drain()
    return res.status


async def handle_conn(reader, writer):
    try:
        while True:
            line = await reader.readline()
            if not line:
                break
            try:
                method, target, _ = line.decode("latin-1").strip().split(" ", 2)
            except ValueError:
                break
            headers = {}
            while True:
                h = await reader.readline()
                if h in (b"\r\n", b"\n", b""):
                    break
                k, _, v = h.decode("latin-1").partition(":")
                headers[k.strip().lower()] = v.strip()
            body = b""
            if headers.get("transfer-encoding", "").lower() == "chunked":
                while True:
                    size = int((await reader.readline()).strip().split(b";")[0] or b"0", 16)
                    if size == 0:
                        await reader.readline()
                        break
                    body += await reader.readexactly(size)
                    await reader.readline()
            elif headers.get("content-length"):
                body = await reader.readexactly(int(headers["content-length"]))
            # header values arrive as latin-1; re-decode the ones that may carry UTF-8
            for k in list(headers):
                try:
                    headers[k] = headers[k].encode("latin-1").decode("utf-8")
                except UnicodeError:
                    pass
            keep_alive = headers.get("connection", "").lower() != "close"
            path = urlsplit(target).path
            if headers.get("upgrade", "").lower() == "websocket":
                await websocket_entry(reader, writer, headers, path)
                return
            if method == "OPTIONS":
                h = cors_headers(headers)
                h.update({"Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
                          "Access-Control-Allow-Headers": headers.get("access-control-request-headers",
                                                                      "Authorization, Content-Type, X-Identity-Step-Up"),
                          "Access-Control-Max-Age": "600"})
                await write_response(writer, headers, Resp(204, b"", "text/plain", h), keep_alive)
                continue
            req = Request(method, target, headers, body)
            t0 = time.time()
            try:
                res = await dispatch(req)
            except Exception as e:  # keep serving; report the bug
                import traceback
                traceback.print_exc()
                res = err(500, f"Mock gateway error: {e}")
            status = await write_response(writer, headers, res, keep_alive)
            if not QUIET:
                who = req.acct["key"] if req.acct else "-"
                log(f"{method} {target} -> {status} [{who}] {int((time.time() - t0) * 1000)}ms")
            if not keep_alive:
                break
    except (ConnectionError, asyncio.IncompleteReadError):
        pass
    finally:
        try:
            writer.close()
        except Exception:
            pass


# ======================================================================================================================
# WebSocket (RFC 6455, server side, text frames)
# ======================================================================================================================

WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"


class WSConn:
    def __init__(self, reader, writer):
        self.reader, self.writer = reader, writer
        self.lock = asyncio.Lock()
        self.closed = False
        self.acct = None

    async def _send_frame(self, opcode, payload):
        if self.closed and opcode != 8:
            return
        n = len(payload)
        if n < 126:
            head = struct.pack("!BB", 0x80 | opcode, n)
        elif n < 65536:
            head = struct.pack("!BBH", 0x80 | opcode, 126, n)
        else:
            head = struct.pack("!BBQ", 0x80 | opcode, 127, n)
        async with self.lock:
            try:
                self.writer.write(head + payload)
                await self.writer.drain()
            except (ConnectionError, RuntimeError):
                self.closed = True

    async def send(self, obj):
        await self._send_frame(1, json.dumps(obj, ensure_ascii=False).encode("utf-8"))

    async def close(self, code=1000, reason=""):
        if self.closed:
            return
        await self._send_frame(8, struct.pack("!H", code) + reason.encode("utf-8")[:120])
        self.closed = True
        try:
            self.writer.close()
        except Exception:
            pass

    async def recv(self):
        """Next text message, or None when the connection closes."""
        buf = b""
        while True:
            try:
                b1, b2 = await self.reader.readexactly(2)
                ln = b2 & 0x7F
                if ln == 126:
                    ln = struct.unpack("!H", await self.reader.readexactly(2))[0]
                elif ln == 127:
                    ln = struct.unpack("!Q", await self.reader.readexactly(8))[0]
                mask = await self.reader.readexactly(4) if b2 & 0x80 else b"\0\0\0\0"
                data = bytearray(await self.reader.readexactly(ln))
            except (asyncio.IncompleteReadError, ConnectionError):
                self.closed = True
                return None
            for i in range(len(data)):
                data[i] ^= mask[i % 4]
            op = b1 & 0x0F
            if op == 8:
                await self.close(1000)
                return None
            if op == 9:
                await self._send_frame(10, bytes(data))
                continue
            if op == 10:
                continue
            buf += bytes(data)
            if b1 & 0x80:
                return buf.decode("utf-8", "replace")


async def websocket_entry(reader, writer, headers, path):
    key = headers.get("sec-websocket-key", "")
    accept = base64.b64encode(hashlib.sha1((key + WS_GUID).encode()).digest()).decode()
    origin = headers.get("origin", "")
    if origin and not ALLOWED_ORIGIN.match(origin):
        log("websocket origin not in the allow-list, allowing anyway (mock):", origin)
    writer.write(("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                  f"Sec-WebSocket-Accept: {accept}\r\n\r\n").encode())
    await writer.drain()
    ws = WSConn(reader, writer)
    if not QUIET:
        log(f"WS open {path} origin={origin or '-'}")
    try:
        if path == "/ws/comm":
            await comm_ws(ws)
        elif path == "/ws/auth":
            await auth_ws(ws)
        else:
            log("UNHANDLED websocket path", path)
            UNHANDLED["WS " + path] = UNHANDLED.get("WS " + path, 0) + 1
            await ws.close(1008, "unknown path")
    finally:
        await ws.close()
        if not QUIET:
            log(f"WS closed {path}")


async def auth_ws(ws):
    """FaceID channel. The mock logs in by PassCode only, so this just answers politely."""
    while True:
        text = await ws.recv()
        if text is None:
            return
        try:
            msg = json.loads(text)
        except ValueError:
            continue
        action = msg.get("action")
        if action in ("device_challenge", "device_auth"):
            await ws.send({"status": "DEVICE_REJECTED", "message": "Mock: không kiểm tra khóa thiết bị."})
        else:
            await ws.send({"status": "ERROR", "message": "Mock AI Gateway không hỗ trợ FaceID. Hãy đăng nhập bằng PassCode."})


# ======================================================================================================================
# Auth, org, session
# ======================================================================================================================

STEP_UP_TOKENS = {}  # token -> (account key, expires epoch)


def need_step_up(req):
    if not STEP_UP_ENABLED:
        return None
    tok = req.headers.get("x-identity-step-up", "")
    entry = STEP_UP_TOKENS.get(tok)
    if entry and entry[0] == req.acct["key"] and entry[1] > time.time():
        return None
    return J({"detail": {"code": "STEP_UP_REQUIRED",
                         "message": "Thao tác nhạy cảm: hãy nhập lại PassCode của bạn để xác nhận (mock)."}}, 428)


@route("GET", "/api/org/info", public=True)
def org_info(req):
    return {"status": "SUCCESS", "org_id": ORG_ID, "org_name": ORG_NAME, "org_url": f"http://localhost:{PORT}",
            "location": "Mock Gateway (máy Mac)", "network": "onpremise", "switch_enabled": False, "organizations": []}


def session_payload(a):
    return {"status": "SUCCESS", "message": f"Xin chào {a['name']}!", "access_token": TOKEN_PREFIX + a["key"],
            "user_id": a["uid"], "owner_id": a["owner_id"], "user_name": a["name"], "user_role": a["role"],
            "user_org": ORG_NAME}


@route("POST", "/api/auth/login", public=True)
def login(req):
    code = str(req.field("passcode", "")).strip()
    if code == JOIN_PASSCODE:
        return {"status": "JOIN_REQUIRED", "join_token": "mock-join", "org_name": ORG_NAME,
                "message": f"PassCode hợp lệ nhưng tài khoản chưa thuộc {ORG_NAME}. Bạn có muốn trở thành Khách?"}
    for a in ACCOUNTS.values():
        if a["passcode"] == code:
            log(f"login OK: {a['key']} ({a['name']})")
            return session_payload(a)
    return {"status": "FAIL", "message": "Mã PassCode không chính xác! (mock: xem danh sách PassCode khi khởi động)"}


@route("POST", "/api/auth/get-code", public=True)
def get_code(req):
    return ok(message=f"Mock: PassCode đã được gửi tới {req.field('email', '')} (không gửi thật).")


@route("POST", "/api/auth/register", public=True)
def register(req):
    return ok(message=f"Mock: đã ghi nhận đăng ký của {req.field('name', '')} <{req.field('email', '')}>.")


@route("POST", "/api/auth/join-request", public=True)
def join_request(req):
    return ok(message="Mock: liên kết xác nhận trở thành Khách đã được gửi tới Email đăng ký.")


@route("GET", "/api/auth/me")
def auth_me(req):
    a = req.acct
    return {"status": "SUCCESS", "user_id": a["uid"], "owner_id": a["owner_id"], "user_name": a["name"],
            "user_role": a["role"], "org_id": ORG_ID, "org_name": ORG_NAME, "user_org": ORG_NAME,
            "chat_history_enabled": a["role"] != "visitor",
            "chat_history_roles": ["admin", "manager", "member", "active", "idle", "shared", "partner", "intern"],
            "store_info_editable": a["role"] == "admin"}


@route("GET", "/api/logout")
def logout(req):
    return ok(message="Đã đăng xuất.")


# ======================================================================================================================
# Knowledge stores, data store
# ======================================================================================================================

CLOUDS = [
    dict(branch="Projects", gid_number=1161000, name="PROJ1", description="Chatbot tư vấn tuyển sinh", type="research",
         visibility="Public", lifecycle="Pending", primary_member="NV0001", supervisors=["GV0001"],
         member_ids=["NV0001", "NV0002", "NV0005", "GV0001"], provider_uri=""),
    dict(branch="Projects", gid_number=1161001, name="PROJ2", description="Nhận dạng biển số xe bằng thị giác máy tính",
         type="research", visibility="Public", lifecycle="Reported", primary_member="GV0003", supervisors=["GV0005"],
         member_ids=["GV0003", "2274802010002", "2274802010003"], provider_uri=""),
    dict(branch="Projects", gid_number=1161002, name="PROJ3", description="Phân tích cảm xúc phản hồi sinh viên",
         type="service", visibility="Private", lifecycle="Pending", primary_member="QL0001", supervisors=["AD0001"],
         member_ids=["QL0001", "GV0002"], provider_uri=""),
    dict(branch="Internships", gid_number=1171000, name="TT2026", description="Xưởng thực tập AI 2026", type="internship",
         visibility="Public", lifecycle="Pending", primary_member="NV0004", supervisors=["GV0001"],
         member_ids=["NV0004", "2274802010001", "2274802010004"], provider_uri=""),
    dict(branch="Councils", gid_number=1181000, name="HDTN01", description="Hội đồng Tốt nghiệp CNPM 01", type="council",
         visibility="Private", lifecycle="Pending", primary_member="GV0002", supervisors=["QL0001"],
         member_ids=["GV0002", "GV0001", "GV0005"], provider_uri=""),
]
CLOUD_TEMPLATES = {"Projects": 4, "Internships": 2, "Councils": 1}


def cloud_key(c):
    return f"{c['branch']}/{c['gid_number']}"


def cloud_pub(c):
    return {"dn": f"cn={c['gid_number']},ou={c['branch']},ou={ORG_ID}", "branch": c["branch"],
            "gid_number": c["gid_number"], "name": c["name"], "description": c["description"], "type": c["type"],
            "status": {"raw": f"{c['visibility']};{c['lifecycle']}", "visibility": c["visibility"],
                       "lifecycle": c["lifecycle"], "schedule": None},
            "provider_uri": c["provider_uri"], "primary_member": c["primary_member"], "supervisors": c["supervisors"],
            "member_ids": c["member_ids"], "member_uids": [BY_OWNER[o]["uid_number"] for o in c["member_ids"] if o in BY_OWNER],
            "legacy_member_uids": [], "folder": f"/data/{c['branch']}/{c['gid_number']}",
            "collection": f"{c['branch'].lower()}_{c['gid_number']}", "template": False}


ORG_STORES = {
    "Public": dict(display_name="Kho Công khai", description="Quy chế, quy định, thông báo chung của Tổ chức"),
    "Private": dict(display_name="Kho Nội bộ", description="Tài liệu nội bộ dành cho cán bộ, giảng viên"),
}
STORE_OVERRIDES = {}
DATA = {}  # domain -> {path: file entry}
FOLDERS = {}  # domain -> set of folder paths
RAG_ONLY = {}

SEED_FILES = {
    "Personal": ["Ghi chú cá nhân.md", "Kế hoạch tuần.md", "docs/Báo cáo tháng 11.pdf", "docs/Đề cương nghiên cứu.docx"],
    "Public": ["Quy chế đào tạo 2026.pdf", "Thông báo lịch nghỉ Tết.md", "Hướng dẫn sử dụng AI Workspace.md",
               "bieu-mau/Đơn xin phúc khảo.docx", "bieu-mau/Mẫu đề cương khóa luận.docx", "tuyen-sinh/Đề án tuyển sinh 2027.pdf"],
    "Private": ["Kế hoạch năm học 2026-2027.pdf", "Biên bản họp khoa 11-2026.md", "nhan-su/Phân công giảng dạy HK1.xlsx"],
}


def store_files_seed(domain):
    if domain in DATA:
        return
    names = SEED_FILES.get(domain) or ["README.md", "Tài liệu dự án.pdf", "data/dataset_mo_ta.md", "data/ket_qua_thu_nghiem.csv"]
    rnd = random.Random(domain)
    DATA[domain], FOLDERS[domain] = {}, set()
    for i, p in enumerate(names):
        if "/" in p:
            FOLDERS[domain].add(p.rsplit("/", 1)[0])
        size = rnd.randint(3_000, 4_000_000)
        state = ["synced", "synced", "outdated", "not_synced"][i % 4]
        DATA[domain][p] = dict(name=p.rsplit("/", 1)[-1], path=p, ext="." + p.rsplit(".", 1)[-1].lower(), size=size,
                               modified=ago(days=rnd.randint(1, 60)), sync_state=state,
                               last_sync=ago(days=rnd.randint(0, 20)) if state != "not_synced" else None,
                               chunk_count=rnd.randint(4, 120) if state != "not_synced" else 0,
                               rag_id=f"rag-{abs(hash((domain, p))) % 10**8}" if state != "not_synced" else None)
    RAG_ONLY[domain] = [dict(id=f"ragonly-{domain}-1", name="Tài liệu cũ đã xóa.docx", path="cu/Tài liệu cũ đã xóa.docx",
                             origin="deleted", chunk_count=18, size_display="56.0 KB", last_sync=ago(days=40)),
                        dict(id=f"ragonly-{domain}-2", name="Ghi chú nạp trực tiếp.txt", path="Ghi chú nạp trực tiếp.txt",
                             origin="upload", chunk_count=3, size_display="2.1 KB", last_sync=ago(days=5))]


def store_stats(domain):
    store_files_seed(domain)
    files = DATA[domain].values()
    chunks = sum(f["chunk_count"] for f in files) + sum(r["chunk_count"] for r in RAG_ONLY.get(domain, []))
    return len(DATA[domain]), chunks, human_size(sum(f["size"] for f in files))


def acct_clouds(a):
    out = []
    for c in CLOUDS:
        if a["role"] == "admin" or a["owner_id"] in c["member_ids"] or a["owner_id"] in c["supervisors"] \
                or a["owner_id"] == c["primary_member"]:
            lead = a["role"] == "admin" or a["owner_id"] in c["supervisors"] or a["owner_id"] == c["primary_member"]
            if a["role"] == "admin" and a["owner_id"] not in c["member_ids"] + c["supervisors"]:
                continue
            out.append((c, "manage" if lead else "read"))
    return out


def collection_item(key, display, scope, permission, description="", cloud=None, opened=False):
    files, chunks, size = store_stats(key)
    ov = STORE_OVERRIDES.get(key, {})
    item = {"storage_key": key, "display_name": ov.get("display_name", display),
            "collection_name": re.sub(r"[^a-z0-9]+", "_", key.lower()) + "_knowledge", "scope": scope,
            "permission": permission, "file_count": files, "chunk_count": chunks, "storage_size": size,
            "description": ov.get("description", description), "opened": opened}
    if cloud:
        item["cloud"] = cloud
    return item


def collections_for(a, opened_keys=()):
    role = a["role"]
    out = []
    if role != "visitor":
        out.append(collection_item("Personal", "Cá nhân", "personal", "manage", "Kho riêng của bạn"))
    out.append(collection_item("Public", ORG_STORES["Public"]["display_name"], "org",
                               "manage" if role == "admin" else "read", ORG_STORES["Public"]["description"]))
    if role in ("admin", "manager", "member", "active"):
        out.append(collection_item("Private", ORG_STORES["Private"]["display_name"], "org",
                                   "manage" if role == "admin" else "read", ORG_STORES["Private"]["description"]))
    for c, perm in acct_clouds(a):
        out.append(collection_item(cloud_key(c), f"{c['name']}:{c['description']}", "cloud", perm, c["description"],
                                   {"name": c["name"], "description": c["description"], "visibility": c["visibility"]}))
    if a["key"] in ("lecturer", "student"):
        out.append(collection_item("Classes/5001", "CS101_L01:Nhập môn lập trình", "cloud",
                                   "manage" if a["key"] == "lecturer" else "read", "Kho của Lớp Học phần CS101_L01",
                                   {"name": "CS101_L01", "description": "Lớp Nhập môn lập trình", "visibility": "Private"}))
    have = {c["storage_key"] for c in out}
    for k in opened_keys:
        c = next((c for c in CLOUDS if cloud_key(c) == k), None)
        if c and k not in have and (c["visibility"] == "Public" or role == "admin") and role != "visitor":
            out.append(collection_item(k, f"{c['name']}:{c['description']}", "cloud", "read", c["description"],
                                       {"name": c["name"], "description": c["description"],
                                        "visibility": c["visibility"]}, opened=True))
    return out


def can_manage_store(a, domain):
    return any(c["storage_key"] == domain and c["permission"] == "manage"
               for c in collections_for(a, [domain]))


@route("GET", "/api/rag/collections")
def rag_collections(req):
    opened = [k for k in req.query.get("open", "").split(",") if k]
    return collections_for(req.acct, opened)


@route("GET", "/api/rag/public-clouds")
def public_clouds(req):
    a = req.acct
    q = req.query.get("q", "").lower()
    inc_private = req.query.get("include_private") == "true" and a["role"] == "admin"
    out = []
    for c in CLOUDS:
        if c["visibility"] != "Public" and not inc_private:
            continue
        if q and q not in (c["name"] + " " + c["description"]).lower():
            continue
        out.append({"storage_key": cloud_key(c), "display_name": f"{c['name']}:{c['description']}",
                    "cloud": {"name": c["name"], "description": c["description"], "visibility": c["visibility"]},
                    "permission": "manage" if a["role"] == "admin" else "read"})
    if a["role"] == "visitor":
        out = []
    return {"status": "SUCCESS", "clouds": out, "max_opened": 10, "can_include_private": a["role"] == "admin"}


def domain_of_collection(name):
    for d in list(DATA) + ["Personal", "Public", "Private", "Classes/5001"] + [cloud_key(c) for c in CLOUDS]:
        if re.sub(r"[^a-z0-9]+", "_", d.lower()) + "_knowledge" == name:
            return d
    return None


@route("GET", "/api/rag/collection/files")
def rag_collection_files(req):
    d = domain_of_collection(req.query.get("collection_name", ""))
    if not d:
        return []
    store_files_seed(d)
    out = [{"file_name": f["name"], "chunk_count": f["chunk_count"], "file_size": human_size(f["size"])}
           for f in DATA[d].values() if f["chunk_count"]]
    return out


@route("DELETE", "/api/rag/collection/delete-file")
def rag_delete_file(req):
    d = domain_of_collection(req.query.get("collection_name", ""))
    purged = 0
    if d:
        for f in DATA.get(d, {}).values():
            if f["name"] == req.query.get("file_name"):
                purged, f["chunk_count"], f["sync_state"], f["rag_id"] = f["chunk_count"], 0, "not_synced", None
    return ok(detail=f"Đã gỡ {purged} đoạn tri thức.", purged_chunks=purged)


@route("PUT", "/api/rag/store-info")
def rag_store_info(req):
    key = req.field("storage_key")
    STORE_OVERRIDES[key] = {"display_name": req.field("display_name"), "description": req.field("description", "")}
    return ok(detail="Đã cập nhật tên gọi / mô tả Kho Tri thức.")


@route("POST", "/api/rag/sync-directory")
def rag_sync_dir(req):
    d = req.field("domain")
    sub = req.field("subdir", "")
    store_files_seed(d)
    n = 0
    for f in DATA[d].values():
        if (not sub or f["path"].startswith(sub + "/")) and (f["sync_state"] != "synced" or req.field("force") == "true"):
            f.update(sync_state="synced", last_sync=iso(now()), chunk_count=f["chunk_count"] or random.randint(5, 40),
                     rag_id=f["rag_id"] or "rag-" + uuid.uuid4().hex[:8])
            n += 1
    return ok(detail=f"Đã RAG {n} tệp vào Kho Tri thức (mock).", remaining=0)


def add_data_file(domain, subdir, filename, data, sync):
    store_files_seed(domain)
    path = f"{subdir}/{filename}" if subdir else filename
    DATA[domain][path] = dict(name=filename, path=path, ext="." + filename.rsplit(".", 1)[-1].lower() if "." in filename else "",
                              size=len(data), modified=iso(now()), sync_state="synced" if sync else "not_synced",
                              last_sync=iso(now()) if sync else None, chunk_count=max(1, len(data) // 2000) if sync else 0,
                              rag_id=("rag-" + uuid.uuid4().hex[:8]) if sync else None, content=data)
    return path


@route("POST", "/api/rag/upload")
def rag_upload(req):
    d = req.field("domain", "Personal")
    if not can_manage_store(req.acct, d):
        return err(403, f"Vai trò {req.acct['role']} không được nạp tài liệu vào kho {d}.")
    if not req.files:
        return err(422, "Thiếu tệp tải lên.")
    _, fn, data = req.files[0]
    path = add_data_file(d, "", fn, data, True)
    return ok(stored=True, path=path, detail=f"{max(1, len(data) // 2000)} đoạn tri thức (mock).")


@route("GET", "/api/data/files")
def data_files(req):
    d = req.query.get("domain", "Personal")
    sub = req.query.get("subdir", "").strip("/")
    if not any(c["storage_key"] == d for c in collections_for(req.acct, [d])):
        return err(403, "Không có quyền truy cập Kho Dữ liệu này.")
    store_files_seed(d)
    folders, files = [], []
    for fp in sorted(FOLDERS[d]):
        parent = fp.rsplit("/", 1)[0] if "/" in fp else ""
        if parent == sub:
            rag = sum(1 for f in DATA[d].values() if f["path"].startswith(fp + "/") and f["sync_state"] != "not_synced")
            folders.append({"name": fp.rsplit("/", 1)[-1], "path": fp, "rag_files": rag})
    for f in sorted(DATA[d].values(), key=lambda f: f["name"]):
        parent = f["path"].rsplit("/", 1)[0] if "/" in f["path"] else ""
        if parent == sub:
            item = {k: f[k] for k in ("name", "path", "ext", "modified", "sync_state", "last_sync", "chunk_count", "rag_id")}
            item["size_display"] = human_size(f["size"])
            files.append(item)
    return {"status": "SUCCESS", "subdir": sub, "folders": folders, "files": files,
            "rag_only": RAG_ONLY.get(d, []) if not sub else [], "rag_error": ""}


def fake_text(domain, path):
    title = path.rsplit("/", 1)[-1].rsplit(".", 1)[0]
    return (f"# {title}\n\nTài liệu mô phỏng trong Kho Dữ liệu `{domain}` của **{ORG_NAME}** (Mock AI Gateway).\n\n"
            "## 1. Mục đích\n\nNội dung này chỉ dùng để kiểm tra giao diện xem tập tin của AI Workspace.\n\n"
            "## 2. Nội dung chính\n\n- Điều 1: Phạm vi áp dụng.\n- Điều 2: Đối tượng áp dụng.\n- Điều 3: Hiệu lực thi hành.\n\n"
            "| Mục | Hạn | Phụ trách |\n|---|---|---|\n| Chuẩn bị | 15/12/2026 | Phòng Đào tạo |\n| Triển khai | 05/01/2027 | Các Khoa |\n\n"
            "```python\nprint('Xin chào từ Mock AI Gateway')\n```\n")


def make_pdf(title, lines):
    """Tiny single-page PDF (Helvetica, ASCII only) so the PDF viewer has something real to render."""
    def esc(s):
        s = s.encode("ascii", "replace").decode()
        return s.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
    text = ["BT /F1 20 Tf 72 760 Td (" + esc(title) + ") Tj ET"]
    y = 720
    for ln in lines:
        text.append(f"BT /F1 12 Tf 72 {y} Td ({esc(ln)}) Tj ET")
        y -= 20
    stream = "\n".join(text).encode()
    objs = [b"<< /Type /Catalog /Pages 2 0 R >>", b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
            b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n" + stream + b"\nendstream",
            b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    out = b"%PDF-1.4\n"
    offsets = []
    for i, o in enumerate(objs, 1):
        offsets.append(len(out))
        out += f"{i} 0 obj\n".encode() + o + b"\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode()
    out += b"".join(f"{off:010d} 00000 n \n".encode() for off in offsets)
    out += f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    return out


@route("GET", "/api/data/file/text")
def data_file_text(req):
    d, p = req.query.get("domain", ""), req.query.get("path", "")
    store_files_seed(d)
    f = DATA[d].get(p)
    if not f:
        return err(404, "Không tìm thấy tập tin.")
    if f.get("content"):
        return {"status": "SUCCESS", "content": f["content"][:200_000].decode("utf-8", "replace"), "truncated": False}
    return {"status": "SUCCESS", "content": fake_text(d, p), "truncated": False}


@route("GET", "/api/data/file/raw")
def data_file_raw(req):
    d, p = req.query.get("domain", ""), req.query.get("path", "")
    store_files_seed(d)
    f = DATA[d].get(p)
    if not f:
        return err(404, "Không tìm thấy tập tin.")
    if f.get("content"):
        return file_resp(f["content"], f["name"])
    if f["ext"] == ".pdf":
        return file_resp(make_pdf("Mock AI Gateway", [f"File: {f['name']}", f"Store: {d}",
                                                      "This PDF is generated by the mock gateway."]),
                         f["name"], "application/pdf")
    return file_resp(fake_text(d, p).encode("utf-8"), f["name"], "text/plain; charset=utf-8")


@route("POST", "/api/data/upload")
def data_upload(req):
    d = req.field("domain", "Personal")
    if not can_manage_store(req.acct, d):
        return err(403, "Bạn chỉ được khai thác kho này, không được tải tệp lên.")
    if not req.files:
        return err(422, "Thiếu tệp tải lên.")
    _, fn, data = req.files[0]
    sub = (req.field("subdir", "") or "").strip("/")
    path = f"{sub}/{fn}" if sub else fn
    store_files_seed(d)
    if path in DATA[d] and req.field("overwrite") != "true":
        return err(409, f"Tập tin {fn} đã tồn tại trong Kho Dữ liệu.")
    add_data_file(d, sub, fn, data, req.field("sync") == "true")
    return ok(detail=f"Đã lưu {fn} vào Kho Dữ liệu.")


@route("POST", "/api/data/sync-file")
def data_sync_file(req):
    d, p = req.field("domain"), req.field("path")
    store_files_seed(d)
    f = DATA[d].get(p)
    if f:
        f.update(sync_state="synced", last_sync=iso(now()), chunk_count=f["chunk_count"] or 12,
                 rag_id=f["rag_id"] or "rag-" + uuid.uuid4().hex[:8])
    return ok(detail=f"Đã RAG {p}.")


@route("DELETE", "/api/data/file")
def data_delete_file(req):
    d, p = req.query.get("domain"), req.query.get("path")
    store_files_seed(d)
    DATA[d].pop(p, None)
    return ok(detail=f"Đã chuyển {p} vào thùng rác .Trash.")


@route("DELETE", "/api/data/rag-chunks")
def data_delete_chunks(req):
    d, rid = req.query.get("domain"), req.query.get("id")
    store_files_seed(d)
    RAG_ONLY[d] = [r for r in RAG_ONLY.get(d, []) if r["id"] != rid]
    for f in DATA[d].values():
        if f["rag_id"] == rid:
            f.update(rag_id=None, chunk_count=0, sync_state="not_synced", last_sync=None)
    return ok(detail="Đã gỡ các đoạn tri thức.")


@route("GET", "/api/sidebar/rag-summary")
def rag_summary(req):
    cols = collections_for(req.acct)
    return {"status": "SUCCESS", "total_files": sum(c["file_count"] for c in cols),
            "total_chunks": sum(c["chunk_count"] for c in cols)}


# ======================================================================================================================
# Models and chat
# ======================================================================================================================

MODELS = [
    dict(name="gemma4:latest", runtime="dgx1", runtime_name="DGX-01", location="onpremise", family="gemma",
         parameter_size="27B", quantization="Q4_K_M", context_length=131072, size_gb=17.2,
         capabilities=["completion", "vision", "tools"], loaded=True),
    dict(name="qwen3-coder:30b", runtime="dgx1", runtime_name="DGX-01", location="onpremise", family="qwen3",
         parameter_size="30.5B", quantization="Q4_K_M", context_length=262144, size_gb=18.6,
         capabilities=["completion", "tools"], loaded=False),
    dict(name="llama3.1:8b", runtime="ws2", runtime_name="Workstation-02", location="onpremise", family="llama",
         parameter_size="8.0B", quantization="Q8_0", context_length=131072, size_gb=8.5,
         capabilities=["completion", "tools"], loaded=True),
    dict(name="gpt-4o-mini", runtime="openai", runtime_name="OpenAI", location="onclouds", family="gpt",
         parameter_size="", quantization="", context_length=128000, size_gb=0, capabilities=["completion", "vision", "tools"],
         loaded=False),
]


def models_for(a, show_all=False):
    out = []
    for m in MODELS:
        allowed = m["location"] == "onpremise" or a["role"] in ("admin", "manager")
        if allowed or show_all:
            out.append(dict(m, allowed=allowed))
    return out


@route("GET", "/api/models")
def api_models(req):
    return {"status": "SUCCESS", "models": models_for(req.acct, req.query.get("all") == "true"),
            "runtimes": [{"id": "dgx1", "name": "DGX-01", "location": "onpremise"},
                         {"id": "ws2", "name": "Workstation-02", "location": "onpremise"},
                         {"id": "openai", "name": "OpenAI", "location": "onclouds"}],
            "default_model": "gemma4:latest", "default_runtime": "dgx1", "auto": {"enabled": True, "default": True}}


def pick_model(aimodel, runtime, prompt):
    route_info = None
    if not aimodel or aimodel.lower() == "auto":
        code = bool(re.search(r"code|mã|python|lập trình|sql|hàm", prompt, re.I))
        m = MODELS[1] if code else MODELS[0]
        route_info = {"intent": "lap_trinh" if code else "hoi_dap_noi_bo",
                      "intent_label": "Lập trình" if code else "Hỏi đáp Tri thức nội bộ",
                      "reason": "Câu hỏi có yếu tố lập trình" if code else "Câu hỏi về tài liệu của Tổ chức",
                      "note": "Mock: AI Gateway tự chọn mô hình theo ý định câu hỏi."}
        return m, route_info
    m = next((m for m in MODELS if m["name"] == aimodel and (not runtime or m["runtime"] == runtime)), None)
    return m or MODELS[0], route_info


def chat_answer(prompt, store, model_name):
    short = prompt if len(prompt) < 200 else prompt[:200] + "…"
    return (
        f"Chào bạn! Đây là câu trả lời **mô phỏng** của Mock AI Gateway cho câu hỏi:\n\n> {short}\n\n"
        f"Kho Tri thức đang khai thác: `{store}` · mô hình `{model_name}`.\n\n"
        "### 1. Tóm tắt nhanh\n\n"
        "| Hạng mục | Nội dung | Nguồn |\n"
        "|---|---|---|\n"
        "| Phạm vi | Toàn bộ sinh viên chính quy | [1] |\n"
        "| Thời hạn | Trước ngày 15/12/2026 | [2] |\n"
        "| Đầu mối | Phòng Đào tạo – P.A.03.05 | [1] |\n\n"
        "### 2. Ví dụ mã nguồn\n\n"
        "```python\nimport pandas as pd\n\n"
        "def tong_hop_diem(df: pd.DataFrame) -> pd.DataFrame:\n"
        "    \"\"\"Tính điểm tổng kết theo trọng số thành phần.\"\"\"\n"
        "    trong_so = {\"th\": 0.3, \"gk\": 0.2, \"bc\": 0.2, \"ex\": 0.3}\n"
        "    df[\"tong\"] = sum(df[k] * w for k, w in trong_so.items())\n"
        "    return df.sort_values(\"tong\", ascending=False)\n```\n\n"
        "### 3. Các bước tiếp theo\n\n"
        "1. Kiểm tra lại tài liệu gốc trong Kho Dữ liệu.\n"
        "2. Gõ `/history` để xem các phiên hội thoại đã lưu.\n"
        "3. Thử chọn mô hình **Tự động** để AI Gateway tự chọn mô hình.\n\n"
        "_Nguồn: [1] Quy chế đào tạo 2026.pdf · [2] Thông báo lịch nghỉ Tết.md_"
    )


THREADS = {}  # uid -> {thread_id: thread}


def seed_threads(a):
    if a["uid"] in THREADS:
        return THREADS[a["uid"]]
    th = {}
    if a["role"] != "visitor":
        seeds = [("Tóm tắt quy chế đào tạo 2026", "Public", 1), ("Viết hàm Python tính điểm tổng kết", "Personal", 3),
                 ("Lịch nghỉ Tết của Tổ chức", "Public", 6), ("Ý tưởng đề tài nghiên cứu", "Personal", 12)]
        for title, domain, days in seeds:
            tid = "thread_" + uuid.uuid5(uuid.NAMESPACE_URL, a["uid"] + title).hex
            t0 = now() - dt.timedelta(days=days)
            m = MODELS[0]
            msgs = [{"role": "user", "content": title + "?", "timestamp": iso(t0)[:-1]},
                    {"role": "assistant", "content": chat_answer(title, domain, m["name"]),
                     "timestamp": iso(t0 + dt.timedelta(seconds=6))[:-1],
                     "metadata": {"model": m["name"], "runtime": m["runtime"], "runtime_name": m["runtime_name"],
                                  "location": m["location"], "started_at": iso(t0), "finished_at": iso(t0 + dt.timedelta(seconds=6)),
                                  "duration_ms": 6100, "first_token_ms": 640,
                                  "usage": {"input_tokens": 1840, "output_tokens": 412, "total_tokens": 2252}, "sources": 2}}]
            th[tid] = {"thread_id": tid, "title": title, "domain": domain, "created_at": iso(t0)[:-1],
                       "updated_at": iso(t0 + dt.timedelta(seconds=6))[:-1], "messages": msgs}
    THREADS[a["uid"]] = th
    return th


@route("GET", "/api/chat/threads")
def chat_threads(req):
    d = req.query.get("domain", "Personal")
    th = [t for t in seed_threads(req.acct).values() if t["domain"] == d]
    th.sort(key=lambda t: t["updated_at"], reverse=True)
    return [{"thread_id": t["thread_id"], "title": t["title"], "created_at": t["updated_at"]} for t in th]


@route("GET", "/api/chat/threads/all")
def chat_threads_all(req):
    q, d = req.query.get("q", "").lower(), req.query.get("domain", "")
    items = [t for t in seed_threads(req.acct).values() if (not d or t["domain"] == d) and (not q or q in t["title"].lower())]
    items.sort(key=lambda t: t["updated_at"], reverse=True)
    return {"status": "SUCCESS", "chat_history_enabled": req.acct["role"] != "visitor",
            "items": [{"thread_id": t["thread_id"], "title": t["title"], "domain": t["domain"], "created_at": t["created_at"],
                       "updated_at": t["updated_at"], "message_count": len(t["messages"])}
                      for t in items[:int(req.query.get("limit", "200") or 200)]]}


@route("GET", "/api/chat/history")
def chat_history(req):
    t = seed_threads(req.acct).get(req.query.get("thread_id", ""))
    if not t:
        return err(404, "Phiên hội thoại không tồn tại hoặc không thuộc về bạn.")
    return t["messages"]


@route("DELETE", "/api/chat/delete-thread")
def chat_delete(req):
    seed_threads(req.acct).pop(req.query.get("thread_id", ""), None)
    return ok(detail="Đã xóa phiên hội thoại.")


@route("POST", "/api/chat/export-docx")
def chat_export(req):
    content = str(req.field("content", ""))
    title = str(req.field("title", "") or "iThunder-AI")
    # Not a real DOCX: the mock returns the Markdown so the download path can be tested.
    return file_resp(content.encode("utf-8"), re.sub(r"[^\w\- ]+", "", title)[:40].strip() + ".md", "text/markdown; charset=utf-8")


@route("POST", "/api/chat/rag-stream")
def rag_stream(req):
    a = req.acct
    prompt = str(req.field("prompt", "")).strip()
    domain = req.field("domain", "Personal")
    cols = collections_for(a, [domain])
    col = next((c for c in cols if c["storage_key"] == domain), None)
    if not col:
        return err(403, f"Vai trò {a['role']} không được khai thác Kho Tri thức {domain}.")
    model, route_info = pick_model(req.field("aimodel"), req.field("runtime"), prompt)
    if model["location"] == "onclouds" and a["role"] not in ("admin", "manager"):
        return err(422, f"Mô hình {model['name']} không dành cho vai trò của bạn.")
    tid = req.field("thread_id") or ("thread_" + uuid.uuid4().hex)
    answer = chat_answer(prompt, col["display_name"], model["name"])

    async def gen():
        started = now()
        start = {"event": "start", "model": model["name"], "runtime": model["runtime"],
                 "runtime_name": model["runtime_name"], "location": model["location"], "started_at": iso(started)}
        if route_info:
            start["route"] = route_info
        yield "data: " + json.dumps({"meta": start}, ensure_ascii=False) + "\n\n"
        await asyncio.sleep(0.5)
        first = None
        for i in range(0, len(answer), 14):
            if first is None:
                first = int((now() - started).total_seconds() * 1000)
            yield "data: " + json.dumps({"choices": [{"delta": {"content": answer[i:i + 14]}}]}, ensure_ascii=False) + "\n\n"
            await asyncio.sleep(0.025)
        fin = now()
        usage = {"input_tokens": 1500 + len(prompt), "output_tokens": len(answer) // 4,
                 "total_tokens": 1500 + len(prompt) + len(answer) // 4}
        end = {"event": "end", "finished_at": iso(fin), "duration_ms": int((fin - started).total_seconds() * 1000),
               "first_token_ms": first or 0, "usage": usage, "sources": 2}
        yield "data: " + json.dumps({"meta": end}, ensure_ascii=False) + "\n\n"
        yield "data: [DONE]\n\n"
        if a["role"] != "visitor":
            th = seed_threads(a)
            t = th.setdefault(tid, {"thread_id": tid, "title": prompt[:60] or "Hội thoại mới", "domain": domain,
                                    "created_at": iso(started)[:-1], "messages": []})
            t["updated_at"] = iso(fin)[:-1]
            t["messages"] += [{"role": "user", "content": prompt, "timestamp": iso(started)[:-1]},
                              {"role": "assistant", "content": answer, "timestamp": iso(fin)[:-1],
                               "metadata": {k: v for k, v in {**start, **end}.items() if k != "event"}}]
        USAGE_LOG.append((a["uid"], model["name"], model["location"], usage["total_tokens"]))
    return Stream(gen())


USAGE_LOG = []


# ======================================================================================================================
# Identity (/api/identity)
# ======================================================================================================================

ALL_PERMS = ["identity.users.read", "identity.users.write", "identity.roles.assign", "identity.security.reset",
             "identity.import", "identity.audit.read", "identity.groups.manage"]


def perms_of(a):
    if a["role"] == "admin":
        return ALL_PERMS, None
    if a["role"] == "manager":
        return ["identity.users.read", "identity.users.write", "identity.roles.assign", "identity.security.reset"], ["CNPM"]
    return [], []


def user_units(u):
    return {r.partition(":")[2] for r in u["roles"] if ":" in r}


def visible_users(a):
    perms, scope = perms_of(a)
    if not perms:
        return []
    users = list(USERS.values())
    if scope is not None:
        users = [u for u in users if user_units(u) & set(scope)]
    return users


def user_summary(u):
    return {"uid_number": u["uid_number"], "name": u["name"], "owner_id": u["owner_id"], "title": u["title"],
            "emails": u["emails"], "roles": [role_obj(r) for r in u["roles"]], "status": u["status"],
            "faceid_enrolled": u["faceid_enrolled"]}


def primary_role(u):
    order = ["admin", "manager", "active", "idle", "member", "partner", "intern", "shared", "graded", "stoped", "visitor"]
    roles = [r.partition(":")[0] for r in u["roles"]]
    return next((r for r in order if r in roles), "")


def user_full(u):
    d = user_summary(u)
    d.update({"display_name": u["display_name"], "mobile": u["mobile"], "telephone": u["telephone"],
              "postal_address": u["postal_address"], "description": u["description"], "primary_role": primary_role(u),
              "security": {"has_passcode": u["status"] in ("active", "suspended"), "faceid_enrolled": u["faceid_enrolled"],
                           "faceid_threshold": 0.6 if u["faceid_enrolled"] else None,
                           "last_faceid": {"time": ago(hours=5), "ip": "10.10.5.23", "accuracy": 0.94} if u["faceid_enrolled"] else None,
                           "passtime_ms": u["passtime_ms"]}})
    return d


AUDIT = []


def audit(actor, action, target, message, changes=None, success=True):
    AUDIT.insert(0, {"id": (AUDIT[0]["id"] + 1) if AUDIT else 1, "created_at": iso(now()), "actor_name": actor["name"],
                     "actor_id": actor["uid"], "actor_ip": "127.0.0.1", "action": action, "target_id": target,
                     "success": success, "message": message, "changes": changes or []})


def seed_audit():
    acts = [("user.provision", "Cấp tài khoản mới"), ("user.roles.change", "Cập nhật vai trò"),
            ("user.passcode.reset", "Cấp lại PassCode"), ("user.update", "Cập nhật hồ sơ"),
            ("cloud.allocate", "Cấp phát phân vùng"), ("cloud.members", "Cập nhật thành viên phân vùng"),
            ("user.faceid.reset", "Xóa dữ liệu FaceID"), ("user.deactivate", "Vô hiệu hóa tài khoản")]
    uids = [u for u in USERS if USERS[u]["owner_id"]]
    rnd = random.Random(7)
    items = []
    for i in range(60):
        act, msg = acts[i % len(acts)]
        target = rnd.choice(uids) if act.startswith("user") else cloud_key(rnd.choice(CLOUDS))
        actor = ACCOUNTS["admin"] if i % 3 else ACCOUNTS["manager"]
        ch = [{"field": "roles", "old": ["member"], "new": ["member", "member:PROJ1"]}] if act == "user.roles.change" else []
        items.append({"id": 60 - i, "created_at": ago(hours=i * 7 + 1), "actor_name": actor["name"], "actor_id": actor["uid"],
                      "actor_ip": f"10.10.5.{20 + i % 9}", "action": act, "target_id": target, "success": i % 11 != 5,
                      "message": msg if i % 11 != 5 else msg + " thất bại: OpenLDAP không phản hồi", "changes": ch})
    AUDIT.extend(items)


seed_audit()


def require(req, perm):
    perms, _ = perms_of(req.acct)
    if perm not in perms:
        return err(403, "Vai trò của bạn không có quyền thực hiện thao tác này.")
    return None


@route("GET", "/api/identity/me/permissions")
def id_my_perms(req):
    a = req.acct
    perms, scope = perms_of(a)
    led = [{"name": c["name"], "key": cloud_key(c)} for c in CLOUDS
           if a["owner_id"] == c["primary_member"] or a["owner_id"] in c["supervisors"]]
    return {"status": "SUCCESS", "user_id": a["uid"], "user_role": a["role"], "permissions": perms, "scope_units": scope,
            "led_clouds": led, "scope_members_count": len(visible_users(a)) if scope else 0,
            "assign_policy": {"roles": ["manager", "active", "idle", "member"], "units": ["CNPM"], "unitless_roles": []}
            if a["role"] == "manager" else None, "role_changed": False, "step_up_minutes": 10}


def my_user(req):
    return USERS[req.acct["uid"]]


@route("GET", "/api/identity/me/profile")
def id_my_profile(req):
    return user_full(my_user(req))


@route("PATCH", "/api/identity/me/profile")
def id_update_my_profile(req):
    u = my_user(req)
    if req.acct["role"] == "visitor":
        return err(403, "Tài khoản Khách dùng chung không được sửa hồ sơ.")
    for k in ("display_name", "title", "mobile", "postal_address"):
        if k in req.json:
            u[k] = req.json[k]
    return ok(message="Đã cập nhật hồ sơ.", user=user_full(u))


@route("POST", "/api/identity/me/emails")
def id_add_my_email(req):
    u = my_user(req)
    e = str(req.field("email", "")).strip()
    if e and e not in u["emails"]:
        u["emails"].append(e)
    return ok(message=f"Đã thêm {e}.", user=user_full(u))


@route("DELETE", "/api/identity/me/emails")
def id_del_my_email(req):
    u = my_user(req)
    u["emails"] = [e for e in u["emails"] if e != req.query.get("email")]
    return ok(message="Đã xóa email.", user=user_full(u))


ROLE_DEFS = [
    ("admin", 100, False, {"Public": "manage", "Private": "manage", "Personal": "manage"}, ALL_PERMS),
    ("manager", 80, True, {"Public": "read", "Private": "read", "Personal": "manage"},
     ["identity.users.read", "identity.users.write", "identity.roles.assign", "identity.security.reset"]),
    ("active", 60, True, {"Public": "read", "Private": "read", "Personal": "manage"}, []),
    ("idle", 55, True, {"Public": "read", "Personal": "manage"}, []),
    ("member", 50, False, {"Public": "read", "Private": "read", "Personal": "manage"}, []),
    ("partner", 40, False, {"Public": "read", "Personal": "manage"}, []),
    ("intern", 30, True, {"Public": "read", "Personal": "manage"}, []),
    ("shared", 20, True, {"Public": "read", "Personal": "manage"}, []),
    ("stoped", 5, True, {}, []),
    ("visitor", 1, False, {"Public": "read"}, []),
]


@route("GET", "/api/identity/roles")
def id_roles(req):
    deny = require(req, "identity.users.read")
    if deny:
        return deny
    roles, groups = [], {}
    for role, pr, scoped, sp, ip in ROLE_DEFS:
        cnt = sum(1 for u in USERS.values() if any(r.partition(":")[0] == role for r in u["roles"]))
        roles.append({"role": role, "label": ROLE_LABELS.get(role, role), "priority": pr, "scoped": scoped,
                      "member_count": cnt, "storage_permissions": sp, "identity_permissions": ip})
    for u in USERS.values():
        for r in u["roles"]:
            g = groups.setdefault(r, {**role_obj(r), "label": "", "member_count": 0})
            g["member_count"] += 1
    return {"status": "SUCCESS", "org_id": ORG_ID, "org_name": ORG_NAME, "roles": roles, "groups": list(groups.values())}


@route("GET", "/api/identity/pool")
def id_pool(req):
    st = [u["status"] for u in USERS.values()]
    return {"status": "SUCCESS", "active": st.count("active"), "inactive": st.count("inactive"),
            "suspended": st.count("suspended"), "free": st.count("template")}


@route("GET", "/api/identity/units")
def id_units(req):
    units = {}
    for u in visible_users(req.acct):
        for r in u["roles"]:
            role, _, unit = r.partition(":")
            if unit:
                e = units.setdefault(unit, {"unit": unit, "member_count": 0, "role_counts": {}, "_m": set()})
                e["_m"].add(u["uid_number"])
                e["role_counts"][role] = e["role_counts"].get(role, 0) + 1
    out = []
    for e in sorted(units.values(), key=lambda e: e["unit"]):
        e["member_count"] = len(e.pop("_m"))
        out.append(e)
    out.append({"unit": "K29", "member_count": 0, "role_counts": {}})
    return {"status": "SUCCESS", "units": out, "can_manage": False}


@route("GET", "/api/identity/users")
def id_users(req):
    deny = require(req, "identity.users.read")
    if deny:
        return deny
    q = req.query
    items = visible_users(req.acct)
    if q.get("q"):
        s = q["q"].lower()
        items = [u for u in items if s in (u["name"] + " " + u["owner_id"] + " " + " ".join(u["emails"])).lower()]
    if q.get("role"):
        items = [u for u in items if any(r.partition(":")[0] == q["role"] for r in u["roles"])]
    if q.get("status"):
        items = [u for u in items if u["status"] == q["status"]]
    if q.get("unit"):
        items = [u for u in items if q["unit"] in user_units(u)]
    key = {"owner_id": lambda u: u["owner_id"], "uid": lambda u: u["uid_number"], "role": primary_role}.get(
        q.get("sort", "name"), lambda u: u["name"].split()[-1] if u["name"] else "~")
    items.sort(key=key)
    page, size = max(1, int(q.get("page", "1") or 1)), int(q.get("size", "25") or 25)
    return {"status": "SUCCESS", "total": len(items),
            "items": [user_summary(u) for u in items[(page - 1) * size: page * size]]}


@route("GET", "/api/identity/users/export.csv")
def id_export(req):
    deny = require(req, "identity.users.read")
    if deny:
        return deny
    rows = ["uid_number,owner_id,name,email,roles,status"]
    for u in visible_users(req.acct):
        if req.query.get("status") and u["status"] != req.query["status"]:
            continue
        rows.append(",".join([u["uid_number"], u["owner_id"], f"\"{u['name']}\"", (u["emails"] or [""])[0],
                              "|".join(u["roles"]), u["status"]]))
    return file_resp(("\ufeff" + "\n".join(rows)).encode("utf-8"), "users.csv", "text/csv; charset=utf-8")


def find_user(uid):
    return USERS.get(uid)


@route("GET", r"/api/identity/users/([^/]+)")
def id_user(req, uid):
    deny = require(req, "identity.users.read")
    if deny:
        return deny
    u = find_user(uid)
    return user_full(u) if u else err(404, "Không tìm thấy người dùng.")


@route("POST", "/api/identity/users")
def id_provision(req):
    deny = require(req, "identity.users.write")
    if deny:
        return deny
    tpl = next((u for u in USERS.values() if u["status"] == "template"), None)
    if not tpl:
        return err(409, "Hết tài khoản trống.")
    tpl.update(owner_id=req.field("owner_id", ""), name=req.field("full_name", ""), title=req.field("title", ""),
               emails=[req.field("email")] if req.field("email") else [], roles=list(req.field("roles", []) or ["member"]),
               status="inactive", display_name=(req.field("full_name", "") or " ").split()[-1])
    BY_OWNER[tpl["owner_id"]] = tpl
    audit(req.acct, "user.provision", tpl["uid_number"], f"Cấp tài khoản {tpl['name']}")
    return ok(message=f"Đã cấp tài khoản cho {tpl['name']}.", uid_number=tpl["uid_number"], user=user_full(tpl))


@route("PATCH", r"/api/identity/users/([^/]+)")
def id_update_user(req, uid):
    deny = require(req, "identity.users.write")
    if deny:
        return deny
    u = find_user(uid)
    if not u:
        return err(404, "Không tìm thấy người dùng.")
    changes = []
    for k, v in req.json.items():
        field = "name" if k == "full_name" else k
        if field in u and u[field] != v:
            changes.append({"field": k, "old": u[field], "new": v})
            u[field] = v
    audit(req.acct, "user.update", uid, "Cập nhật hồ sơ", changes)
    return ok(message="Đã lưu hồ sơ.", user=user_full(u), changes=changes)


@route("POST", r"/api/identity/users/([^/]+)/roles")
def id_roles_change(req, uid):
    deny = require(req, "identity.roles.assign")
    if deny:
        return deny
    u = find_user(uid)
    old = list(u["roles"])
    rm = {r.split(":", 1)[1] if r.startswith(ORG_ID + ":") else r for r in req.field("remove", [])}
    u["roles"] = [r for r in u["roles"] if r not in rm] + [r for r in req.field("add", []) if r not in u["roles"]]
    audit(req.acct, "user.roles.change", uid, "Cập nhật vai trò", [{"field": "roles", "old": old, "new": u["roles"]}])
    return ok(message="Đã cập nhật vai trò.", user=user_full(u))


@route("POST", r"/api/identity/users/([^/]+)/emails")
def id_add_email(req, uid):
    u = find_user(uid)
    e = req.field("email", "")
    if e and e not in u["emails"]:
        u["emails"].append(e)
    return ok(message=f"Đã thêm {e}.", user=user_full(u))


@route("DELETE", r"/api/identity/users/([^/]+)/emails")
def id_del_email(req, uid):
    u = find_user(uid)
    u["emails"] = [e for e in u["emails"] if e != req.query.get("email")]
    return ok(message="Đã xóa email.", user=user_full(u))


def sensitive(req, uid, action, msg, mutate=None):
    deny = require(req, "identity.security.reset") or need_step_up(req)
    if deny:
        return deny
    u = find_user(uid)
    if not u:
        return err(404, "Không tìm thấy người dùng.")
    if mutate:
        mutate(u)
    audit(req.acct, action, uid, msg)
    return ok(message=msg + f" cho {u['name']} (mock).", user=user_full(u))


@route("POST", r"/api/identity/users/([^/]+)/passcode/reset")
def id_reset_passcode(req, uid):
    return sensitive(req, uid, "user.passcode.reset", "Đã cấp lại PassCode và gửi qua Email",
                     lambda u: u.update(status="active" if u["status"] == "inactive" else u["status"]))


@route("POST", r"/api/identity/users/([^/]+)/deactivate")
def id_deactivate(req, uid):
    return sensitive(req, uid, "user.deactivate", "Đã vô hiệu hóa tài khoản", lambda u: u.update(status="suspended"))


@route("PUT", r"/api/identity/users/([^/]+)/passtime")
def id_passtime(req, uid):
    return sensitive(req, uid, "user.passtime", "Đã đặt PassTime", lambda u: u.update(passtime_ms=req.field("passtime_ms")))


@route("DELETE", r"/api/identity/users/([^/]+)/faceid")
def id_reset_faceid(req, uid):
    return sensitive(req, uid, "user.faceid.reset", "Đã xóa dữ liệu FaceID", lambda u: u.update(faceid_enrolled=False))


@route("POST", r"/api/identity/users/([^/]+)/recycle")
def id_recycle(req, uid):
    deny = require(req, "identity.users.write") or need_step_up(req)
    if deny:
        return deny
    u = find_user(uid)
    if req.field("confirm_owner_id") != u["owner_id"]:
        return err(422, "Mã định danh xác nhận không khớp.")
    name = u["name"]
    BY_OWNER.pop(u["owner_id"], None)
    u.update(owner_id="", name="", title="", emails=[], roles=[], status="template", faceid_enrolled=False)
    audit(req.acct, "user.recycle", uid, f"Thu hồi tài khoản {name}")
    return ok(message=f"Đã thu hồi tài khoản {name} về Tài khoản trống.", mode="template")


FACE_SVG = ("<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><rect width='160' height='160' fill='{bg}'/>"
            "<circle cx='80' cy='70' r='38' fill='#f1c27d'/><circle cx='66' cy='64' r='5' fill='#333'/>"
            "<circle cx='94' cy='64' r='5' fill='#333'/><path d='M62 86 Q80 100 98 86' stroke='#333' stroke-width='4' fill='none'/>"
            "<rect x='40' y='112' width='80' height='48' rx='20' fill='#3b82f6'/></svg>")


def face_photos(u):
    if u["photos"] is None:
        qual = ["good", "good", "good", "low", "unusable"]
        u["photos"] = []
        for i, q in enumerate(qual if u["faceid_enrolled"] else []):
            svg = FACE_SVG.replace("{bg}", ["#e2e8f0", "#cbd5e1", "#f8fafc", "#94a3b8", "#475569"][i])
            u["photos"].append({"id": f"p{i + 1}", "index": i, "image": "data:image/svg+xml;base64," + base64.b64encode(svg.encode()).decode(),
                                "quality": q, "issues": [] if q == "good" else (["Ảnh hơi tối"] if q == "low" else ["Không thấy rõ khuôn mặt"]),
                                "faces": 1 if q != "unusable" else 0, "face_px": 180 - i * 20, "sharpness": 140.5 - i * 20,
                                "brightness": 130 - i * 18, "consistency": 0.92 - i * 0.05 if q != "unusable" else None,
                                "width": 640, "height": 480})
    photos = u["photos"]
    counts = {k: sum(1 for p in photos if p["quality"] == k) for k in ("good", "low", "unusable")}
    return {"status": "SUCCESS", "photos": photos, "photo_count": len(photos),
            "template_count": counts["good"] + counts["low"], "counts": counts}


def face_devices(u):
    if not u["devices"] and u["faceid_enrolled"]:
        u["devices"] = [{"device_id": "a1b2c3d4e5f60718", "name": "iPhone 16 Pro (Simulator)", "kind": "mobile", "revoked_at": None,
                         "created_at": ago(days=30), "last_used_at": ago(hours=3), "last_ip": "10.10.5.23"},
                        {"device_id": "f0e1d2c3b4a59687", "name": "MacBook Pro", "kind": "desktop", "revoked_at": None,
                         "created_at": ago(days=90), "last_used_at": ago(days=2), "last_ip": "10.10.5.40"},
                        {"device_id": "0011223344556677", "name": "", "kind": "desktop", "revoked_at": ago(days=10),
                         "created_at": ago(days=200), "last_used_at": ago(days=12), "last_ip": "192.168.1.9"}]
    return {"status": "SUCCESS", "devices": u["devices"]}


def set_device(u, dev_id, revoked):
    face_devices(u)
    for d in u["devices"]:
        if d["device_id"] == dev_id:
            d["revoked_at"] = iso(now()) if revoked else None
    return ok(message="Đã thu hồi thiết bị." if revoked else "Đã cho phép lại thiết bị.", devices=u["devices"])


def delete_photos(u, ids):
    face_photos(u)
    u["photos"] = [p for p in u["photos"] if p["id"] not in set(ids)]
    for i, p in enumerate(u["photos"]):
        p["index"] = i
    return dict(face_photos(u), message=f"Đã xóa {len(ids)} ảnh FaceID.")


@route("GET", "/api/identity/me/faceid/photos")
def id_my_photos(req):
    return face_photos(my_user(req))


@route("POST", "/api/identity/me/faceid/photos/delete")
def id_my_photos_del(req):
    return delete_photos(my_user(req), req.field("ids", []))


@route("GET", "/api/identity/me/faceid/devices")
def id_my_devices(req):
    return face_devices(my_user(req))


@route("POST", r"/api/identity/me/faceid/devices/([^/]+)")
def id_my_device_set(req, dev):
    return set_device(my_user(req), dev, bool(req.field("revoked")))


@route("GET", r"/api/identity/users/([^/]+)/faceid/photos")
def id_user_photos(req, uid):
    return require(req, "identity.security.reset") or face_photos(find_user(uid))


@route("POST", r"/api/identity/users/([^/]+)/faceid/photos/delete")
def id_user_photos_del(req, uid):
    return require(req, "identity.security.reset") or delete_photos(find_user(uid), req.field("ids", []))


@route("GET", r"/api/identity/users/([^/]+)/faceid/devices")
def id_user_devices(req, uid):
    return require(req, "identity.security.reset") or face_devices(find_user(uid))


@route("POST", r"/api/identity/users/([^/]+)/faceid/devices/([^/]+)")
def id_user_device_set(req, uid, dev):
    return require(req, "identity.security.reset") or set_device(find_user(uid), dev, bool(req.field("revoked")))


@route("POST", "/api/identity/step-up")
def id_step_up(req):
    if str(req.field("passcode", "")) != req.acct["passcode"]:
        return err(403, "PassCode không đúng.")
    tok = "stepup-" + uuid.uuid4().hex
    STEP_UP_TOKENS[tok] = (req.acct["key"], time.time() + 600)
    return {"status": "SUCCESS", "step_up_token": tok, "expires_in": 600}


@route("POST", "/api/identity/import")
def id_import(req):
    deny = require(req, "identity.import")
    if deny:
        return deny
    dry = req.field("dry_run", "true") == "true"
    rows = []
    text = req.files[0][2].decode("utf-8-sig", "replace") if req.files else ""
    for i, line in enumerate([ln for ln in text.splitlines()[1:] if ln.strip()][:200], start=2):
        cols = [c.strip().strip('"') for c in line.split(",")]
        oid = cols[0] if cols else ""
        name = cols[1] if len(cols) > 1 else ""
        if not oid:
            rows.append({"line": i, "owner_id": "", "full_name": name, "action": "error", "changes": [], "errors": ["Thiếu mã nhân sự"]})
        elif oid in BY_OWNER:
            rows.append({"line": i, "owner_id": oid, "full_name": name, "action": "update",
                         "changes": [{"field": "title", "old": BY_OWNER[oid]["title"], "new": cols[3] if len(cols) > 3 else ""}], "errors": []})
        else:
            rows.append({"line": i, "owner_id": oid, "full_name": name, "action": "create",
                         "changes": [{"field": "roles", "old": [], "new": ["member"]}], "errors": []})
    if not rows:
        rows = [{"line": 2, "owner_id": "NV0100", "full_name": "Nguyễn Văn Mẫu", "action": "create",
                 "changes": [{"field": "roles", "old": [], "new": ["member", "member:PROJ1"]}], "errors": []}]
    summary = {k: sum(1 for r in rows if r["action"] == k) for k in ("create", "update", "recycle", "unchanged", "error")}
    if not dry:
        for r in rows:
            r["status"] = "failed" if r["action"] == "error" else "done"
            r["passcode_sent"] = req.field("send_passcode") == "true" and r["action"] == "create"
        summary.update(done=sum(1 for r in rows if r["status"] == "done"), failed=sum(1 for r in rows if r["status"] == "failed"))
    return {"status": "SUCCESS", "dry_run": dry, "file_hash": "sha256:" + hashlib.sha256(text.encode()).hexdigest()[:16],
            "summary": summary, "rows": rows}


@route("GET", "/api/identity/audit")
def id_audit(req):
    deny = require(req, "identity.audit.read")
    if deny:
        return deny
    q = req.query
    items = AUDIT
    if q.get("target_id"):
        items = [i for i in items if i["target_id"] == q["target_id"]]
    if q.get("actor_id"):
        items = [i for i in items if i["actor_id"] == q["actor_id"]]
    if q.get("action"):
        items = [i for i in items if i["action"] == q["action"]]
    if q.get("before_id"):
        items = [i for i in items if i["id"] < int(q["before_id"])]
    return {"status": "SUCCESS", "source": "db", "items": items[:int(q.get("limit", "50") or 50)]}


@route("GET", "/api/identity/clouds")
def id_clouds(req):
    a = req.acct
    q = req.query
    if not perms_of(a)[0] and not any(a["owner_id"] in c["member_ids"] for c in CLOUDS):
        return err(403, "Không có quyền xem phân vùng.")
    items = CLOUDS
    if q.get("branch"):
        items = [c for c in items if c["branch"] == q["branch"]]
    if q.get("lifecycle"):
        items = [c for c in items if c["lifecycle"] == q["lifecycle"]]
    if q.get("q"):
        items = [c for c in items if q["q"].lower() in (c["name"] + c["description"]).lower()]
    out = [cloud_pub(c) for c in items]
    if q.get("include_templates") == "true":
        for b, n in CLOUD_TEMPLATES.items():
            for i in range(min(n, 2)):
                gid = {"Projects": 1161900, "Internships": 1171900, "Councils": 1181900}[b] + i
                out.append({"dn": f"cn={gid},ou={b},ou={ORG_ID}", "branch": b, "gid_number": gid, "name": "", "description": "",
                            "type": "", "status": {"raw": "", "visibility": "Private", "lifecycle": "", "schedule": None},
                            "provider_uri": "", "primary_member": "", "supervisors": [], "member_ids": [], "member_uids": [],
                            "legacy_member_uids": [], "folder": "", "collection": "", "template": True})
    return {"status": "SUCCESS", "clouds": out, "templates_free": dict(CLOUD_TEMPLATES),
            "branches": {"Projects": "Dự án", "Internships": "Thực tập", "Councils": "Hội đồng"},
            "types": {"research": "Nghiên cứu", "service": "Dịch vụ", "internship": "Thực tập", "council": "Hội đồng"},
            "lifecycle": {"Pending": "Đang thực hiện", "Reported": "Đã báo cáo", "Completed": "Hoàn thành"},
            "visibility": {"Private": "Riêng tư", "Public": "Công khai"}, "can_manage": a["role"] == "admin"}


def find_cloud(branch, gid):
    return next((c for c in CLOUDS if c["branch"] == branch and str(c["gid_number"]) == str(gid)), None)


@route("GET", r"/api/identity/clouds/([^/]+)/([^/]+)")
def id_cloud(req, branch, gid):
    c = find_cloud(branch, gid)
    return {"status": "SUCCESS", "cloud": cloud_pub(c)} if c else err(404, "Không tìm thấy phân vùng.")


@route("POST", "/api/identity/clouds")
def id_cloud_alloc(req):
    if req.acct["role"] != "admin":
        return err(403, "Chỉ Quản trị viên được cấp phát phân vùng.")
    b = req.field("branch", "Projects")
    if CLOUD_TEMPLATES.get(b, 0) <= 0:
        return err(409, "Hết phân vùng trống trong nhánh này.")
    CLOUD_TEMPLATES[b] -= 1
    st = str(req.field("status", "Private;Pending"))
    gid = max(c["gid_number"] for c in CLOUDS) + 1
    CLOUDS.append(dict(branch=b, gid_number=gid, name=req.field("name", f"NEW{gid}"), description=req.field("description", ""),
                       type=req.field("type", "research"), visibility="Public" if "Public" in st else "Private",
                       lifecycle="Pending", primary_member=req.field("primary_member", ""),
                       supervisors=list(req.field("supervisors", [])), member_ids=list(req.field("members", [])), provider_uri=""))
    audit(req.acct, "cloud.allocate", f"{b}/{gid}", "Cấp phát phân vùng")
    return ok(message=f"Đã cấp phát phân vùng {req.field('name')}.")


@route("PATCH", r"/api/identity/clouds/([^/]+)/([^/]+)")
def id_cloud_update(req, branch, gid):
    c = find_cloud(branch, gid)
    if not c:
        return err(404, "Không tìm thấy phân vùng.")
    for k in ("name", "description", "type", "provider_uri", "primary_member", "supervisors"):
        if k in req.json:
            c[k] = req.json[k]
    if "status" in req.json and isinstance(req.json["status"], str):
        s = req.json["status"]
        c["visibility"] = "Public" if "Public" in s else "Private"
        for lc in ("Pending", "Reported", "Completed"):
            if lc in s:
                c["lifecycle"] = lc
    return ok(message="Đã cập nhật phân vùng.")


@route("POST", r"/api/identity/clouds/([^/]+)/([^/]+)/members")
def id_cloud_members(req, branch, gid):
    c = find_cloud(branch, gid)
    rm = set(req.field("remove", []))
    c["member_ids"] = [m for m in c["member_ids"] if m not in rm] + [m for m in req.field("add", []) if m not in c["member_ids"]]
    return ok(message="Đã cập nhật thành viên phân vùng.", cloud=cloud_pub(c))


@route("POST", r"/api/identity/clouds/([^/]+)/([^/]+)/recycle")
def id_cloud_recycle(req, branch, gid):
    deny = need_step_up(req)
    if deny:
        return deny
    c = find_cloud(branch, gid)
    if not c or req.field("confirm_name") != c["name"]:
        return err(422, "Tên phân vùng xác nhận không khớp.")
    CLOUDS.remove(c)
    CLOUD_TEMPLATES[branch] = CLOUD_TEMPLATES.get(branch, 0) + 1
    ARCHIVES.insert(0, {"collection": f"{branch.lower()}_{gid}__a{now():%Y%m%d}", "key": f"{branch}/{gid}", "cloud_name": c["name"],
                        "archived_at": iso(now()), "archived_by": req.acct["owner_id"], "reason": "recycle",
                        "chunks": 240, "files": 12, "synced_chunks": 0})
    return ok(message=f"Đã thu hồi phân vùng {c['name']} về Template; Kho Tri thức đã được lưu trữ.")


ARCHIVES = [{"collection": "projects_1161005__a20261120", "key": "Projects/1161005", "cloud_name": "PROJ0",
             "archived_at": ago(days=19), "archived_by": "AD0001", "reason": "recycle", "chunks": 512, "files": 23, "synced_chunks": 0},
            {"collection": "internships_1171004__a20260901", "key": "Internships/1171004", "cloud_name": "TT2025",
             "archived_at": ago(days=99), "archived_by": "AD0001", "reason": "allocate", "chunks": 130, "files": 7, "synced_chunks": 130}]


@route("GET", "/api/identity/knowledge/archives")
def id_archives(req):
    q = req.query.get("q", "").lower()
    return {"status": "SUCCESS", "archives": [x for x in ARCHIVES if not q or q in (x["cloud_name"] + x["key"]).lower()]}


@route("POST", r"/api/identity/knowledge/archives/([^/]+)/restore")
def id_archive_restore(req, coll):
    deny = need_step_up(req)
    return deny or ok(message=f"Đã khôi phục {coll} vào {req.field('branch')}/{req.field('gid_number')} (mock).", mode="merge", chunks=512)


# ======================================================================================================================
# Comm (REST + /ws/comm)
# ======================================================================================================================

CONVS = {}
MSGS = {}
ATTACH = {}  # attachment id -> (name, mime, bytes)
_msg_seq = [1000]
_conv_seq = [100]
CLIENTS = {}  # uid -> set(WSConn)
CALLS = {}


def next_msg_id():
    _msg_seq[0] += 1
    return _msg_seq[0]


def user_name(uid):
    u = USERS.get(uid)
    return u["name"] if u else uid


def is_online(uid):
    return bool(CLIENTS.get(uid)) or FAKE_ONLINE.get(uid, False)


def comm_allowed(a):
    return a["role"] != "visitor"


def new_conv(kind, title, members, owner, domain="Public", ldap_unit=None, created_days=10, ended=False):
    _conv_seq[0] += 1
    cid = _conv_seq[0]
    CONVS[cid] = {"id": cid, "kind": kind, "title": title, "ldap_unit": ldap_unit, "metadata": {"domain": domain},
                  "members": [{"user_id": m, "member_role": "owner" if m == owner else "member", "last_read_id": 0,
                               "joined_at": ago(days=created_days), "left_at": None} for m in members],
                  "created_at": ago(days=created_days), "ended_at": None, "ended_by_name": None,
                  "ai": {"model": "", "runtime": ""}}
    MSGS[cid] = []
    if ended:
        CONVS[cid]["ended_at"] = ago(days=3)
        CONVS[cid]["ended_by_name"] = user_name(owner)
    return cid


def make_msg(cid, sender, content, sender_type="user", kind="text", minutes_ago=0, reply_to=None, metadata=None,
             attachments=None, client_msg_id=None):
    m = {"id": next_msg_id(), "conversation_id": cid, "client_msg_id": client_msg_id,
         "sender_id": sender if sender_type == "user" else None,
         "sender_name": user_name(sender) if sender_type == "user" else ("Trợ lý AI" if sender_type == "assistant" else "Hệ thống"),
         "sender_type": sender_type, "kind": kind, "content": content, "attachments": attachments or [], "reply_to": reply_to,
         "created_at": ago(minutes=minutes_ago), "edited_at": None, "deleted": False, "deleted_at": None,
         "metadata": metadata or {}, "versions": []}
    MSGS[cid].append(m)
    return m


def ai_meta(model, t0, t1, n_out):
    return {"model": model["name"], "runtime": model["runtime"], "runtime_name": model["runtime_name"],
            "location": model["location"], "started_at": iso(t0), "finished_at": iso(t1),
            "duration_ms": int((t1 - t0).total_seconds() * 1000), "first_token_ms": 580,
            "usage": {"input_tokens": 1200, "output_tokens": n_out, "total_tokens": 1200 + n_out}, "sources": 2}


def seed_comm():
    U = {k: a["uid"] for k, a in ACCOUNTS.items()}
    fake = {u["owner_id"]: u["uid_number"] for u in USERS.values() if not u["account"] and u["owner_id"]}
    # 1. team group
    g = new_conv("group", "Phòng AI-TECH", [U["admin"], U["manager"], U["member"], U["lecturer"], fake["NV0002"], fake["NV0003"],
                                            fake["GV0002"]], U["admin"], "Public", created_days=30)
    lines = [(U["admin"], "Chào cả nhà, tuần này mình chốt kế hoạch triển khai AI Workspace bản iOS nhé.", 600),
             (U["manager"], "Bộ môn CNPM đã gửi danh sách lớp thử nghiệm cho HK1.", 560),
             (fake["NV0002"], "Em đã cập nhật Kho Tri thức Public với Quy chế đào tạo 2026.", 300),
             (U["member"], "Bản build TestFlight tối nay em đẩy lên ạ.", 200),
             (fake["GV0002"], "Đã nhận, cảm ơn mọi người!", 120)]
    last = None
    for s, c, mins in lines:
        last = make_msg(g, s, c, minutes_ago=mins)
    q = make_msg(g, U["lecturer"], "@ai tóm tắt giúp các mốc thời gian chính của Quy chế đào tạo 2026", minutes_ago=60)
    t1 = now() - dt.timedelta(minutes=59)
    make_msg(g, None, "Các mốc chính:\n\n| Mốc | Thời gian |\n|---|---|\n| Đăng ký học phần | 01/08 – 31/08 |\n"
                      "| Bắt đầu học | 07/09/2026 |\n| Thi cuối kỳ | 21/12/2026 – 10/01/2027 |\n\n_Nguồn: Quy chế đào tạo 2026.pdf_",
             sender_type="assistant", minutes_ago=59, reply_to=q["id"],
             metadata=ai_meta(MODELS[0], t1 - dt.timedelta(seconds=5), t1, 96))
    for mem in CONVS[g]["members"]:
        mem["last_read_id"] = last["id"] if mem["user_id"] != U["member"] else 0
    # 2. direct conversations for every account with a fake peer; manager <-> member between two accounts
    peers = {"admin": "NV0003", "manager": "GV0005", "member": "NV0002", "lecturer": "GV0002", "student": "2274802010002"}
    for k, peer in peers.items():
        d = new_conv("direct", None, [U[k], fake[peer]], U[k], created_days=7)
        make_msg(d, fake[peer], "Chào bạn, mình gửi tài liệu cuộc họp chiều nay nhé.", minutes_ago=180)
        att = "att-" + uuid.uuid4().hex[:8]
        ATTACH[att] = ("Bien-ban-hop.pdf", "application/pdf", make_pdf("Bien ban hop", ["Mock attachment"]))
        make_msg(d, fake[peer], "", kind="file", minutes_ago=179,
                 attachments=[{"id": att, "name": "Biên bản họp.pdf", "size": len(ATTACH[att][2]), "mime": "application/pdf"}])
        m = make_msg(d, U[k], "Cảm ơn bạn, mình đọc rồi phản hồi sau.", minutes_ago=170)
        make_msg(d, None, "📞 Cuộc gọi thoại nhỡ", sender_type="system", kind="call", minutes_ago=90,
                 metadata={"status": "missed", "media": "audio"})
        make_msg(d, fake[peer], "Khi nào rảnh gọi lại mình nhé 🙂", minutes_ago=30)
        for mem in CONVS[d]["members"]:
            mem["last_read_id"] = m["id"]
    d = new_conv("direct", None, [U["manager"], U["member"]], U["manager"], created_days=4)
    make_msg(d, U["manager"], "Khoa ơi, em xem giúp chị lỗi đăng nhập trên iPad nhé.", minutes_ago=240)
    make_msg(d, U["member"], "Dạ chị, em đang dùng Mock Gateway để thử lại.", minutes_ago=235)
    # 3. assistant conversation per account
    for k in ("admin", "manager", "member", "lecturer", "student"):
        a = new_conv("assistant", "Trợ lý AI cá nhân", [U[k]], U[k], "Personal", created_days=2)
        q = make_msg(a, U[k], "Viết giúp mình hàm Python đảo ngược chuỗi.", minutes_ago=50)
        t1 = now() - dt.timedelta(minutes=49)
        last = make_msg(a, None, "Đây là hàm bạn cần:\n\n```python\ndef dao_nguoc(s: str) -> str:\n    return s[::-1]\n```\n\n"
                                 "| Đầu vào | Kết quả |\n|---|---|\n| `\"abc\"` | `\"cba\"` |",
                        sender_type="assistant", minutes_ago=49, reply_to=q["id"],
                        metadata=ai_meta(MODELS[1], t1 - dt.timedelta(seconds=4), t1, 64))
        CONVS[a]["members"][0]["last_read_id"] = last["id"]
    # 4. class group (edu conv_id)
    c = new_conv("group", "CS101_L01 – Nhập môn lập trình", [U["lecturer"], U["student"], fake["2274802010002"],
                                                             fake["2274802010003"], fake["2274802010004"]],
                 U["lecturer"], "Classes/5001", ldap_unit="Classes/5001", created_days=90)
    make_msg(c, U["lecturer"], "Các em nhớ nộp Bài 2 trước 23:59 thứ Sáu nhé.", minutes_ago=1500)
    make_msg(c, fake["2274802010003"], "Dạ thầy, bài 2 có được nộp file .ipynb không ạ?", minutes_ago=1400)
    make_msg(c, U["lecturer"], "Được em, nộp .py hoặc .ipynb đều được.", minutes_ago=1390)
    CLASS_CONV["20261_CS101_L01"] = c
    # 5. ended group for the archive
    e = new_conv("group", "Dự án Chatbot tuyển sinh 2025 (đã kết thúc)", [U["admin"], U["manager"], fake["NV0002"], fake["NV0005"]],
                 U["manager"], "Projects/1161000", created_days=200, ended=True)
    m1 = make_msg(e, U["manager"], "Khởi động dự án chatbot tuyển sinh.", minutes_ago=200 * 1440)
    m2 = make_msg(e, fake["NV0002"], "Đã thu thập xong 1.200 câu hỏi thường gặp.", minutes_ago=150 * 1440)
    m2["versions"] = [{"content": "Đã thu thập xong 1.000 câu hỏi.", "written_at": ago(days=150), "replaced_at": ago(days=149)}]
    m2["edited_at"] = ago(days=149)
    m3 = make_msg(e, fake["NV0005"], "Tin nhắn nhầm nhóm, xin lỗi mọi người.", minutes_ago=100 * 1440)
    m3.update(deleted=True, deleted_at=ago(days=100))
    make_msg(e, U["manager"], "Dự án đã nghiệm thu, nhóm kết thúc tại đây. Cảm ơn mọi người!", minutes_ago=4 * 1440)
    CONVS[e]["members"][3]["left_at"] = ago(days=60)


CLASS_CONV = {}


def pub_msg(m, archive=False):
    d = {k: v for k, v in m.items() if archive or k not in ("versions", "deleted_at")}
    if m["deleted"] and not archive:
        d["content"], d["attachments"] = "", []
    return d


def member_of(conv, uid):
    return next((x for x in conv["members"] if x["user_id"] == uid and not x.get("left_at")), None)


def conv_summary(conv, uid):
    me = member_of(conv, uid)
    msgs = MSGS[conv["id"]]
    last = msgs[-1] if msgs else None
    peer = None
    if conv["kind"] == "direct":
        o = next((x for x in conv["members"] if x["user_id"] != uid), None)
        if o:
            peer = {"user_id": o["user_id"], "user_name": user_name(o["user_id"]), "online": is_online(o["user_id"])}
    unread = sum(1 for m in msgs if m["id"] > (me["last_read_id"] if me else 0) and m["sender_id"] != uid)
    return {"id": conv["id"], "kind": conv["kind"], "title": conv["title"], "ldap_unit": conv["ldap_unit"],
            "metadata": conv["metadata"], "member_role": me["member_role"] if me else "member", "unread": unread,
            "member_count": len([x for x in conv["members"] if not x.get("left_at")]), "peer": peer,
            "last_message": pub_msg(last) if last else None, "last_msg_at": last["created_at"] if last else conv["created_at"]}


def conv_detail(conv, a):
    d = conv_summary(conv, a["uid"])
    d["members"] = [{"user_id": x["user_id"], "user_name": user_name(x["user_id"]), "member_role": x["member_role"],
                     "online": is_online(x["user_id"]), "last_read_id": x["last_read_id"]}
                    for x in conv["members"] if not x.get("left_at")]
    if conv["kind"] != "direct":
        d["ai"] = {"model": conv["ai"]["model"], "runtime": conv["ai"]["runtime"],
                   "onclouds": a["role"] in ("admin", "manager"), "auto": True, "default_model": "gemma4:latest",
                   "role": a["role"], "role_label": ROLE_LABELS.get(a["role"], a["role"])}
    else:
        d["ai"] = None
    return d


def comm_gate(req):
    return None if comm_allowed(req.acct) else err(403, "Vai trò của bạn không được dùng Trao đổi trực tuyến.")


def get_conv_for(req, cid):
    conv = CONVS.get(int(cid)) if str(cid).isdigit() else None
    if not conv or not member_of(conv, req.acct["uid"]):
        return None, err(404, "Không tìm thấy hội thoại.")
    if conv["ended_at"]:
        return None, err(410, "Nhóm đã kết thúc.")
    return conv, None


@route("GET", "/api/comm/info")
def comm_info(req):
    a = req.acct
    allowed = comm_allowed(a)
    return {"status": "SUCCESS", "allowed": allowed, "user_id": a["uid"], "user_name": a["name"],
            "can_create_group": allowed and a["role"] != "shared", "can_bind_ldap_group": a["role"] in ("admin", "manager", "active"),
            "can_view_archive": a["role"] == "admin", "assistant_available": allowed, "default_model": "gemma4:latest",
            "storages": ["Personal", "Public"] if allowed else ["Public"],
            "limits": {"attachment_max_mb": 20, "attachment_extensions": [".pdf", ".docx", ".xlsx", ".pptx", ".png", ".jpg", ".txt", ".md", ".zip", ".py", ".ipynb"],
                       "message_max_chars": 8000},
            "calls": {"allowed": allowed}}


@route("GET", "/api/comm/conversations")
def comm_list(req):
    deny = comm_gate(req)
    if deny:
        return deny
    uid = req.acct["uid"]
    convs = [conv_summary(c, uid) for c in CONVS.values() if member_of(c, uid) and not c["ended_at"]]
    convs.sort(key=lambda c: c["last_msg_at"], reverse=True)
    return {"status": "SUCCESS", "conversations": convs}


@route("POST", "/api/comm/conversations")
async def comm_create(req):
    deny = comm_gate(req)
    if deny:
        return deny
    a = req.acct
    kind = req.field("kind", "group")
    members = [str(x) for x in (req.field("member_ids") or [])]
    if kind == "direct" and members:
        for c in CONVS.values():
            ids = {x["user_id"] for x in c["members"]}
            if c["kind"] == "direct" and ids == {a["uid"], members[0]} and not c["ended_at"]:
                return ok(created=False, conversation=conv_summary(c, a["uid"]))
    unit = req.field("ldap_unit")
    if unit:
        c = next((c for c in CLOUDS if cloud_key(c) == unit), None)
        members = [BY_OWNER[o]["uid_number"] for o in (c["member_ids"] if c else []) if o in BY_OWNER]
    domain = req.field("domain") or ("Personal" if kind == "assistant" else "Public")
    cid = new_conv(kind, req.field("title") or None, [a["uid"]] + [m for m in members if m != a["uid"]], a["uid"], domain,
                   ldap_unit=unit, created_days=0)
    make_msg(cid, None, f"{a['name']} đã tạo {'hội thoại' if kind == 'direct' else 'nhóm'}.", sender_type="system", kind="text")
    for m in CONVS[cid]["members"]:
        await push(m["user_id"], {"type": "conversation", "conversation_id": cid})
    return ok(created=True, conversation=conv_summary(CONVS[cid], a["uid"]))


@route("GET", r"/api/comm/conversations/(\d+)")
def comm_get(req, cid):
    conv, deny = get_conv_for(req, cid)
    return deny or {"status": "SUCCESS", "conversation": conv_detail(conv, req.acct)}


@route("PATCH", r"/api/comm/conversations/(\d+)")
async def comm_patch(req, cid):
    conv, deny = get_conv_for(req, cid)
    if deny:
        return deny
    if "model" in req.json:
        conv["ai"] = {"model": req.json.get("model") or "", "runtime": req.json.get("runtime") or ""}
    if "title" in req.json and req.json["title"] is not None:
        conv["title"] = req.json["title"]
    if req.json.get("domain"):
        conv["metadata"]["domain"] = req.json["domain"]
    for m in conv["members"]:
        if m["user_id"] != req.acct["uid"]:
            await push(m["user_id"], {"type": "conversation", "conversation_id": conv["id"]})
    return ok(conversation=conv_detail(conv, req.acct))


@route("POST", r"/api/comm/conversations/(\d+)/members")
async def comm_add_members(req, cid):
    conv, deny = get_conv_for(req, cid)
    if deny:
        return deny
    for uid in req.field("member_ids", []):
        uid = str(uid)
        ex = next((x for x in conv["members"] if x["user_id"] == uid), None)
        if ex:
            ex["left_at"] = None
        else:
            conv["members"].append({"user_id": uid, "member_role": "member", "last_read_id": 0, "joined_at": iso(now()), "left_at": None})
    await broadcast_conv(conv, {"type": "conversation", "conversation_id": conv["id"]})
    return ok(message="Đã thêm thành viên.")


@route("DELETE", r"/api/comm/conversations/(\d+)/members/([^/]+)")
async def comm_remove_member(req, cid, uid):
    conv, deny = get_conv_for(req, cid)
    if deny:
        return deny
    for x in conv["members"]:
        if x["user_id"] == uid:
            x["left_at"] = iso(now())
    await broadcast_conv(conv, {"type": "conversation", "conversation_id": conv["id"]})
    await push(uid, {"type": "conversation", "conversation_id": conv["id"]})
    return ok(message="Đã bớt thành viên.")


@route("GET", r"/api/comm/conversations/(\d+)/messages")
def comm_messages(req, cid):
    conv, deny = get_conv_for(req, cid)
    if deny:
        return deny
    msgs = MSGS[conv["id"]]
    before = req.query.get("before")
    if before and before.isdigit():
        msgs = [m for m in msgs if m["id"] < int(before)]
    page = msgs[-30:]
    me = member_of(conv, req.acct["uid"])
    return {"status": "SUCCESS", "messages": [pub_msg(m) for m in page], "has_more": len(msgs) > len(page),
            "last_read_id": me["last_read_id"]}


@route("POST", r"/api/comm/conversations/(\d+)/messages")
async def comm_send_rest(req, cid):
    conv, deny = get_conv_for(req, cid)
    if deny:
        return deny
    msg = await post_message(conv, req.acct, req.json)
    return ok(message=pub_msg(msg))


@route("PATCH", r"/api/comm/messages/(\d+)")
async def comm_edit(req, mid):
    for cid, msgs in MSGS.items():
        for m in msgs:
            if m["id"] == int(mid):
                if m["sender_id"] != req.acct["uid"]:
                    return err(403, "Chỉ sửa được tin của mình.")
                m["versions"].append({"content": m["content"], "written_at": m["edited_at"] or m["created_at"], "replaced_at": iso(now())})
                m["content"], m["edited_at"] = req.field("content", ""), iso(now())
                await broadcast_conv(CONVS[cid], {"type": "message_updated", "conversation_id": cid, "message": pub_msg(m)})
                return ok(message=pub_msg(m))
    return err(404, "Không tìm thấy tin nhắn.")


@route("DELETE", r"/api/comm/messages/(\d+)")
async def comm_delete(req, mid):
    for cid, msgs in MSGS.items():
        for m in msgs:
            if m["id"] == int(mid):
                if m["sender_id"] != req.acct["uid"]:
                    return err(403, "Chỉ xóa được tin của mình.")
                m["deleted"], m["deleted_at"] = True, iso(now())
                await broadcast_conv(CONVS[cid], {"type": "message_updated", "conversation_id": cid, "message": pub_msg(m)})
                return ok(message=pub_msg(m))
    return err(404, "Không tìm thấy tin nhắn.")


@route("POST", r"/api/comm/conversations/(\d+)/read")
async def comm_read(req, cid):
    conv, deny = get_conv_for(req, cid)
    if deny:
        return deny
    await mark_read(conv, req.acct["uid"], int(req.field("message_id", 0) or 0))
    return ok()


@route("GET", "/api/comm/users/search")
def comm_search(req):
    q = req.query.get("q", "").lower()
    me = req.acct["uid"]
    out = [{"user_id": u["uid_number"], "user_name": u["name"], "online": is_online(u["uid_number"]), "title": u["title"],
            "role": primary_role(u)}
           for u in USERS.values() if u["status"] == "active" and u["uid_number"] != me and u["name"]
           and "visitor" not in u["roles"] and (q in u["name"].lower() or q in u["owner_id"].lower())]
    return {"status": "SUCCESS", "users": out[:20]}


@route("GET", "/api/comm/units")
def comm_units(req):
    return {"status": "SUCCESS", "units": [{"unit": cloud_key(c), "description": f"{c['name']} – {c['description']}",
                                            "member_count": len(c["member_ids"])} for c in CLOUDS]}


@route("GET", "/api/comm/calls")
def comm_calls(req):
    cid = int(req.query.get("conversation_id", "0") or 0)
    return {"status": "SUCCESS", "calls": [c for c in CALLS.values() if c["conversation_id"] == cid]}


@route("POST", r"/api/comm/conversations/(\d+)/attachments")
def comm_upload(req, cid):
    conv, deny = get_conv_for(req, cid)
    if deny:
        return deny
    if not req.files:
        return err(422, "Thiếu tệp.")
    _, fn, data = req.files[0]
    att = "att-" + uuid.uuid4().hex[:10]
    mime = "application/pdf" if fn.lower().endswith(".pdf") else "application/octet-stream"
    ATTACH[att] = (fn, mime, data)
    return ok(attachment={"id": att, "name": fn, "size": len(data), "mime": mime})


@route("GET", r"/api/comm/conversations/(\d+)/attachments/([^/]+)")
def comm_download(req, cid, att):
    if att not in ATTACH:
        return err(404, "Không tìm thấy tệp.")
    name, mime, data = ATTACH[att]
    return file_resp(data, name, mime)


@route("POST", r"/api/comm/conversations/(\d+)/end")
async def comm_end(req, cid):
    conv, deny = get_conv_for(req, cid)
    if deny:
        return deny
    conv["ended_at"], conv["ended_by_name"] = iso(now()), req.acct["name"]
    await broadcast_conv(conv, {"type": "conversation", "conversation_id": conv["id"]})
    return ok(message="Nhóm đã kết thúc; lịch sử được lưu trữ.")


def export_text(conv):
    lines = [f"# {conv['title'] or 'Hội thoại'}", ""]
    for m in MSGS[conv["id"]]:
        lines.append(f"[{m['created_at']}] {m['sender_name']}: {m['content']}")
    return "\n".join(lines).encode("utf-8")


@route("GET", r"/api/comm/conversations/(\d+)/export")
def comm_export(req, cid):
    conv, deny = get_conv_for(req, cid)
    return deny or file_resp(export_text(conv), f"Hoi-thoai-{cid}.txt", "text/plain; charset=utf-8")


def archive_gate(req):
    return None if req.acct["role"] == "admin" else err(403, "Chỉ Quản trị viên được xem Lưu trữ nhóm.")


@route("GET", "/api/comm/archive")
def comm_archive(req):
    deny = archive_gate(req)
    if deny:
        return deny
    return {"status": "SUCCESS", "conversations": [
        {"id": c["id"], "title": c["title"], "ended_at": c["ended_at"], "member_count": len(c["members"]),
         "message_count": len(MSGS[c["id"]])} for c in CONVS.values() if c["ended_at"]]}


@route("GET", r"/api/comm/archive/(\d+)")
def comm_archive_get(req, cid):
    deny = archive_gate(req)
    if deny:
        return deny
    c = CONVS.get(int(cid))
    if not c or not c["ended_at"]:
        return err(404, "Không tìm thấy nhóm đã kết thúc.")
    return {"status": "SUCCESS",
            "conversation": {"id": c["id"], "title": c["title"], "created_at": c["created_at"], "ended_at": c["ended_at"],
                             "ended_by_name": c["ended_by_name"], "ldap_unit": c["ldap_unit"]},
            "members": [{"user_id": x["user_id"], "user_name": user_name(x["user_id"]), "member_role": x["member_role"],
                         "joined_at": x["joined_at"], "left_at": x["left_at"]} for x in c["members"]],
            "messages": [pub_msg(m, archive=True) for m in MSGS[c["id"]]]}


@route("GET", r"/api/comm/archive/(\d+)/export")
def comm_archive_export(req, cid):
    deny = archive_gate(req)
    c = CONVS.get(int(cid))
    return deny or (file_resp(export_text(c), f"Luu-tru-{cid}.txt", "text/plain; charset=utf-8") if c else err(404, "Không tìm thấy."))


@route("GET", r"/api/comm/archive/(\d+)/attachments/([^/]+)")
def comm_archive_att(req, cid, att):
    return archive_gate(req) or comm_download(req, cid, att)


async def push(uid, frame):
    for ws in list(CLIENTS.get(uid, ())):
        await ws.send(frame)


async def broadcast_conv(conv, frame, exclude=None):
    for x in conv["members"]:
        if x["user_id"] != exclude and not x.get("left_at"):
            await push(x["user_id"], frame)


async def mark_read(conv, uid, mid):
    me = member_of(conv, uid)
    if me and mid > me["last_read_id"]:
        me["last_read_id"] = mid
        await broadcast_conv(conv, {"type": "read", "conversation_id": conv["id"], "user_id": uid, "message_id": mid})


AI_RX = re.compile(r"(^|\s)@ai\b", re.I)
CANNED = ["Ok bạn, mình nhận được rồi 👍", "Để mình kiểm tra lại rồi báo bạn nhé.", "Chiều nay 3h họp online được không?",
          "Mình gửi file trong Kho Dữ liệu rồi đó.", "Cảm ơn bạn nhiều!", "Bạn thử gõ @ai trong nhóm xem Trợ lý trả lời không."]


async def post_message(conv, a, data):
    atts = []
    for att in data.get("attachments") or []:
        if att in ATTACH:
            name, mime, blob = ATTACH[att]
            atts.append({"id": att, "name": name, "size": len(blob), "mime": mime})
    content = str(data.get("content") or "")
    msg = make_msg(conv["id"], a["uid"], content, kind="file" if atts and not content else "text", reply_to=data.get("reply_to"),
                   attachments=atts, client_msg_id=data.get("client_msg_id"))
    member_of(conv, a["uid"])["last_read_id"] = msg["id"]
    await broadcast_conv(conv, {"type": "message", "conversation_id": conv["id"], "message": pub_msg(msg)})
    if conv["kind"] == "assistant" or AI_RX.search(content):
        asyncio.ensure_future(ai_reply(conv, a, msg, data))
    elif conv["kind"] == "direct":
        peer = next((x["user_id"] for x in conv["members"] if x["user_id"] != a["uid"]), None)
        if peer and not USERS.get(peer, {}).get("account"):
            asyncio.ensure_future(fake_reply(conv, peer, msg))
    return msg


async def fake_reply(conv, peer, msg):
    await asyncio.sleep(1.2)
    await mark_read(conv, peer, msg["id"])
    await broadcast_conv(conv, {"type": "typing", "conversation_id": conv["id"], "user_id": peer, "user_name": user_name(peer)},
                         exclude=peer)
    await asyncio.sleep(2.0)
    if conv["ended_at"]:
        return
    m = make_msg(conv["id"], peer, random.choice(CANNED))
    member_of(conv, peer)["last_read_id"] = m["id"]
    await broadcast_conv(conv, {"type": "message", "conversation_id": conv["id"], "message": pub_msg(m)})


async def ai_reply(conv, a, msg, data):
    model_name = conv["ai"]["model"] or data.get("aimodel") or "auto"
    model, route_info = pick_model(model_name, conv["ai"]["runtime"] or data.get("runtime"), msg["content"])
    sid = "s-" + uuid.uuid4().hex[:8]
    base = {"conversation_id": conv["id"], "stream_id": sid}
    t0 = now()
    await broadcast_conv(conv, dict(base, type="ai_start", model="auto" if route_info else model["name"]))
    await asyncio.sleep(0.4)
    await broadcast_conv(conv, dict(base, type="ai_meta", model=model["name"], location=model["location"], route=route_info,
                                    started_at=iso(t0)))
    await broadcast_conv(conv, dict(base, type="ai_status", text="Đang tra cứu Kho Tri thức…"))
    await asyncio.sleep(0.8)
    prompt = AI_RX.sub(" ", msg["content"]).strip() or "(tin nhắn trống)"
    text = chat_answer(prompt, conv["metadata"].get("domain", "Public"), model["name"])
    for i in range(0, len(text), 16):
        await broadcast_conv(conv, dict(base, type="ai_delta", text=text[i:i + 16]))
        await asyncio.sleep(0.02)
    t1 = now()
    meta = ai_meta(model, t0, t1, len(text) // 4)
    if route_info:
        meta["route"] = route_info
    m = make_msg(conv["id"], None, text, sender_type="assistant", reply_to=msg["id"], metadata=meta)
    await broadcast_conv(conv, dict(base, type="ai_done", message=pub_msg(m)))
    USAGE_LOG.append((a["uid"], model["name"], model["location"], meta["usage"]["total_tokens"]))


def contacts_of(uid):
    out = set()
    for c in CONVS.values():
        if member_of(c, uid):
            out.update(x["user_id"] for x in c["members"])
    out.discard(uid)
    return out


async def broadcast_presence(uid, online):
    for other in contacts_of(uid):
        await push(other, {"type": "presence", "user_id": uid, "online": online})


async def comm_ws(ws):
    try:
        text = await asyncio.wait_for(ws.recv(), timeout=20)
    except asyncio.TimeoutError:
        await ws.close(4401, "auth timeout")
        return
    try:
        first = json.loads(text or "{}")
    except ValueError:
        first = {}
    a = account_by_token(first.get("token", "")) if first.get("type") == "auth" else None
    if not a:
        await ws.close(4401, "invalid token")
        return
    if not comm_allowed(a):
        await ws.close(4403, "role not allowed")
        return
    ws.acct = a
    uid = a["uid"]
    was_online = bool(CLIENTS.get(uid))
    CLIENTS.setdefault(uid, set()).add(ws)
    await ws.send({"type": "ready", "user_id": uid})
    if not was_online:
        await broadcast_presence(uid, True)
    try:
        while True:
            text = await ws.recv()
            if text is None:
                break
            try:
                f = json.loads(text)
            except ValueError:
                continue
            await handle_comm_frame(ws, a, f)
    finally:
        CLIENTS.get(uid, set()).discard(ws)
        if not CLIENTS.get(uid):
            CLIENTS.pop(uid, None)
            await broadcast_presence(uid, False)


async def handle_comm_frame(ws, a, f):
    t = f.get("type")
    ref = f.get("ref")
    uid = a["uid"]

    async def reply_error(detail):
        await ws.send({"type": "error", "ref": ref, "detail": detail})

    if t == "ping":
        await ws.send({"type": "pong"})
    elif t == "send":
        conv = CONVS.get(int(f.get("conversation_id") or 0))
        if not conv or not member_of(conv, uid) or conv["ended_at"]:
            return await reply_error("Không gửi được: hội thoại không tồn tại hoặc đã kết thúc.")
        msg = await post_message(conv, a, f)
        await ws.send({"type": "ack", "ref": ref, "message": pub_msg(msg)})
    elif t == "read":
        conv = CONVS.get(int(f.get("conversation_id") or 0))
        if conv:
            await mark_read(conv, uid, int(f.get("message_id") or 0))
    elif t == "typing":
        conv = CONVS.get(int(f.get("conversation_id") or 0))
        if conv and member_of(conv, uid):
            await broadcast_conv(conv, {"type": "typing", "conversation_id": conv["id"], "user_id": uid, "user_name": a["name"]},
                                 exclude=uid)
    elif t == "call_invite":
        conv = CONVS.get(int(f.get("conversation_id") or 0))
        if not conv or conv["kind"] != "direct":
            return await reply_error("Chỉ gọi được trong hội thoại trực tiếp.")
        peer = next(x["user_id"] for x in conv["members"] if x["user_id"] != uid)
        call = {"id": "call-" + uuid.uuid4().hex[:8], "media": f.get("media", "audio"), "conversation_id": conv["id"],
                "caller_id": uid, "caller_name": a["name"], "callee_id": peer, "status": "ringing", "created": time.time()}
        CALLS[call["id"]] = call
        await ws.send({"type": "ack", "ref": ref, "call": call, "ice_servers": []})
        if CLIENTS.get(peer):
            await push(peer, {"type": "call_ringing", "call": call, "ice_servers": []})
        asyncio.ensure_future(call_timeout(call))
    elif t == "call_accept":
        call = CALLS.get(f.get("call_id"))
        if not call or call["status"] != "ringing":
            return await reply_error("Cuộc gọi không còn.")
        call["status"], call["accepted"] = "active", time.time()
        await ws.send({"type": "ack", "ref": ref})
        for p in (call["caller_id"], call["callee_id"]):
            await push(p, {"type": "call_update", "call": {"id": call["id"], "status": "active"}})
    elif t == "call_signal":
        call = CALLS.get(f.get("call_id"))
        if call:
            other = call["callee_id"] if uid == call["caller_id"] else call["caller_id"]
            await push(other, {"type": "call_signal", "call_id": call["id"], "data": f.get("data")})
    elif t == "call_end":
        call = CALLS.get(f.get("call_id"))
        if not call:
            if ref is not None:
                await ws.send({"type": "ack", "ref": ref})
            return
        await finish_call(call, uid, ref, ws)
    elif t == "call_rejoin":
        call = CALLS.get(f.get("call_id"))
        if call and call["status"] == "active":
            await ws.send({"type": "ack", "ref": ref})
        else:
            await reply_error("Cuộc gọi đã kết thúc.")
    elif ref is not None:
        await reply_error(f"Mock: không hỗ trợ khung {t}.")


async def finish_call(call, by_uid, ref=None, ws=None, status=None):
    if call["status"] in ("ended", "missed", "rejected", "cancelled", "busy"):
        if ws and ref is not None:
            await ws.send({"type": "ack", "ref": ref, "call": call})
        return
    if status is None:
        if call["status"] == "active":
            status = "ended"
        else:
            status = "cancelled" if by_uid == call["caller_id"] else "rejected"
    call["status"] = status
    call["duration"] = int(time.time() - call.get("accepted", time.time())) if status == "ended" else 0
    upd = {"id": call["id"], "status": status, "duration": call["duration"], "end_reason": None}
    if ws and ref is not None:
        await ws.send({"type": "ack", "ref": ref, "call": upd})
    for p in (call["caller_id"], call["callee_id"]):
        await push(p, {"type": "call_update", "call": upd})
    conv = CONVS.get(call["conversation_id"])
    if conv:
        label = "Cuộc gọi video" if call["media"] == "video" else "Cuộc gọi thoại"
        text = {"ended": f"📞 {label} · {call['duration']} giây", "missed": f"📞 {label} nhỡ",
                "rejected": f"📞 {label} bị từ chối", "cancelled": f"📞 {label} đã hủy"}.get(status, f"📞 {label}")
        m = make_msg(conv["id"], None, text, sender_type="system", kind="call",
                     metadata={"status": status, "media": call["media"]})
        await broadcast_conv(conv, {"type": "message", "conversation_id": conv["id"], "message": pub_msg(m)})


async def call_timeout(call):
    await asyncio.sleep(25)
    if call["status"] == "ringing":
        await finish_call(call, call["callee_id"], status="missed")


async def presence_flapper():
    """Every ~40 s a fake user goes online/offline so presence dots move."""
    fakes = list(FAKE_ONLINE)
    while True:
        await asyncio.sleep(40)
        if not fakes:
            continue
        uid = random.choice(fakes)
        FAKE_ONLINE[uid] = not FAKE_ONLINE[uid]
        for other in contacts_of(uid):
            await push(other, {"type": "presence", "user_id": uid, "online": FAKE_ONLINE[uid]})


# ======================================================================================================================
# System monitoring, AI usage, cloud AI, storage links, MCP
# ======================================================================================================================

def monitor_gate(req, admin_only=False):
    roles = ("admin",) if admin_only else ("admin", "manager")
    return None if req.acct["role"] in roles else err(403, "Vai trò của bạn không được xem Giám sát Hệ thống.")


@route("GET", "/api/system/metrics")
def sys_metrics(req):
    deny = monitor_gate(req)
    if deny:
        return deny
    r = random.Random(int(time.time() / 5))
    gpus = [{"index": i, "name": "NVIDIA H100 80GB HBM3", "vram_total_gb": 80, "vram_used_gb": round(r.uniform(12, 70), 1),
             "load_percent": r.randint(3, 95), "temperature_c": r.randint(38, 74), "power_w": r.randint(90, 640)} for i in range(4)]
    return {"status": "SUCCESS", "config_error": None, "runtimes": [
        {"id": "dgx1", "name": "DGX-01", "sources": ["ollama", "dcgm", "node_exporter"],
         "ollama": {"ok": True, "version": "0.12.6", "url": "http://10.10.1.11:11434"},
         "models": {"ok": True, "installed": [{"name": m["name"], "parameter_size": m["parameter_size"], "quantization": m["quantization"],
                                               "size_gb": m["size_gb"]} for m in MODELS[:2]],
                    "loaded": [{"name": "gemma4:latest", "vram_gb": 21.4}]},
         "monitored": True,
         "host": {"ok": True, "errors": [], "hostname": "dgx01", "uptime_seconds": 1_234_567,
                  "cpu": {"cores": 224, "percent": round(r.uniform(5, 60), 1)},
                  "memory": {"total_gb": 2048, "used_gb": round(r.uniform(300, 900), 1), "unified": False},
                  "disks": [{"mount": "/", "used_gb": 812, "total_gb": 1900}, {"mount": "/raid", "used_gb": 11200, "total_gb": 30000}],
                  "gpus": gpus}},
        {"id": "ws2", "name": "Workstation-02", "sources": ["ollama", "node_exporter"],
         "ollama": {"ok": True, "version": "0.12.3", "url": "http://10.10.1.22:11434"},
         "models": {"ok": True, "installed": [{"name": "llama3.1:8b", "parameter_size": "8.0B", "quantization": "Q8_0", "size_gb": 8.5}],
                    "loaded": [{"name": "llama3.1:8b", "vram_gb": 9.8}]},
         "monitored": True,
         "host": {"ok": True, "errors": [], "hostname": "ws02", "uptime_seconds": 86_400 * 12,
                  "cpu": {"cores": 32, "percent": round(r.uniform(2, 40), 1)},
                  "memory": {"total_gb": 128, "used_gb": round(r.uniform(20, 90), 1), "unified": False},
                  "disks": [{"mount": "/", "used_gb": 640, "total_gb": 1800}],
                  "gpus": [{"index": 0, "name": "Quadro RTX 6000", "vram_total_gb": 24, "vram_used_gb": round(r.uniform(9, 20), 1),
                            "load_percent": r.randint(0, 80), "temperature_c": r.randint(35, 70), "power_w": r.randint(30, 260)}]}},
        {"id": "openai", "name": "OpenAI (On-Clouds)", "sources": ["api"], "ollama": {"ok": True, "version": "api", "url": "https://api.openai.com/v1"},
         "models": {"ok": True, "installed": [{"name": "gpt-4o-mini", "parameter_size": "", "quantization": "", "size_gb": 0}], "loaded": []},
         "monitored": False, "host": None}]}


@route("GET", "/api/system/logs")
def sys_logs(req):
    deny = monitor_gate(req, admin_only=True)
    if deny:
        return deny
    lvls = ["INFO", "INFO", "INFO", "DEBUG", "WARNING", "INFO", "ERROR"]
    msgs = ["GET /api/rag/collections 200", "rag-stream model=gemma4:latest tokens=2140", "ws/comm ready uid=1160003",
            "embedding batch=32 ms=210", "OpenLDAP slow response 1.8s", "POST /api/data/upload 200", "SMTP timeout (mock)"]
    n = int(req.query.get("lines", "100") or 100)
    return {"status": "SUCCESS", "file": "/var/log/ithunder/gateway.log",
            "lines": [{"level": lvls[i % 7], "text": f"{ago(minutes=n - i)} {lvls[i % 7]:7} {msgs[i % 7]}"} for i in range(min(n, 120))]}


@route("GET", "/api/system/status")
def sys_status(req):
    deny = monitor_gate(req)
    if deny:
        return deny
    services = [
        {"id": "postgres", "name": "PostgreSQL + pgvector", "role": "Cơ sở dữ liệu, Kho Tri thức", "state": "ok", "target": "10.10.1.5:5432", "latency_ms": 3, "detail": "16.4, pgvector 0.8"},
        {"id": "ldap", "name": "OpenLDAP", "role": "Định danh, vai trò", "state": "warning", "target": "ldap://10.10.1.6", "latency_ms": 1800, "detail": "Phản hồi chậm (mock)"},
        {"id": "redis", "name": "Redis", "role": "Phiên, hàng đợi", "state": "ok", "target": "10.10.1.7:6379", "latency_ms": 1, "detail": "7.2"},
        {"id": "embedding", "name": "Embedding", "role": "Vector hóa tài liệu", "state": "ok", "target": "bge-m3", "latency_ms": 45, "detail": "",
         "items": [{"id": "bge-m3", "name": "bge-m3", "target": "DGX-01", "state": "ok", "detail": "1024 chiều", "checked_at": ago(minutes=1)}]},
        {"id": "smtp", "name": "SMTP", "role": "Gửi PassCode, thông báo", "state": "error", "target": "smtp.demo.local:587", "latency_ms": None, "detail": "Không kết nối được (mock)"},
        {"id": "storage", "name": "iDragonCloud Storage", "role": "Kho Dữ liệu", "state": "ok", "target": "/data", "latency_ms": 2, "detail": "Còn trống 18.8 TB"},
        {"id": "mcp", "name": "MCP Client", "role": "Công cụ bên ngoài", "state": "disabled", "target": "", "latency_ms": None, "detail": "Chưa bật"},
    ]
    summary = {k: sum(1 for s in services if s["state"] == k) for k in ("ok", "warning", "error", "disabled")}
    return {"status": "SUCCESS", "timestamp": iso(now()), "services": services, "summary": summary,
            "warnings": [{"level": "warning", "message": "OpenLDAP phản hồi chậm hơn 1 giây."},
                         {"level": "danger", "message": "SMTP lỗi: người dùng không nhận được PassCode qua Email."},
                         {"level": "info", "message": "Đây là Mock AI Gateway – số liệu là giả lập."}],
            "platform": {"version": "6.12.9-mock", "hostname": "mock-gateway", "pid": 4242, "os": sys.platform,
                         "python": sys.version.split()[0], "uptime_seconds": int(time.time() - START_TIME),
                         "started_at": iso(dt.datetime.fromtimestamp(START_TIME, UTC)), "org_name": ORG_NAME, "org_id": ORG_ID,
                         "location": "Mock Gateway (máy Mac)", "gateway_network": "onpremise",
                         "workspace_url": f"http://localhost:{PORT}", "gateway_url": f"http://localhost:{PORT}",
                         "features": {"mcp_server": True, "mcp_client": False, "comm": True, "comm_calls_turn": False, "org_switch": False}}}


START_TIME = time.time()


def usage_data(q, a):
    gran = q.get("granularity", "day")
    try:
        end = dt.date.fromisoformat(q.get("end") or "")
    except ValueError:
        end = dt.date.today()
    try:
        start = dt.date.fromisoformat(q.get("start") or "")
    except ValueError:
        start = end - dt.timedelta(days=29)
    if start > end:
        start, end = end, start
    users = [u for u in USERS.values() if u["status"] == "active" and u["name"] and "visitor" not in u["roles"]][:14]
    if a["role"] == "manager":
        users = [u for u in users if "CNPM" in user_units(u)]
    series, d = [], start
    periods = []
    while d <= end:
        p = d.strftime("%Y-%m") if gran == "month" else d.isoformat()
        if not periods or periods[-1] != p:
            periods.append(p)
        d += dt.timedelta(days=1)
    loc_f, user_f = q.get("location"), q.get("user_id")
    tot_on = tot_cl = reqs = 0
    for p in periods:
        r = random.Random(p)
        scale = 25 if gran == "month" else 1
        weekend = gran == "day" and dt.date.fromisoformat(p).weekday() >= 5
        on = 0 if loc_f == "onclouds" else int(r.randint(40_000, 260_000) * scale * (0.3 if weekend else 1))
        cl = 0 if loc_f == "onpremise" else int(r.randint(2_000, 60_000) * scale * (0.3 if weekend else 1))
        if user_f:
            on, cl = on // 9, cl // 9
        n = (on + cl) // 2100
        series.append({"period": p, "onpremise": {"total_tokens": on}, "onclouds": {"total_tokens": cl},
                       "total_tokens": on + cl, "requests": n})
        tot_on, tot_cl, reqs = tot_on + on, tot_cl + cl, reqs + n
    total = tot_on + tot_cl
    rnd = random.Random(str(start) + str(end))
    weights = [rnd.random() + 0.2 for _ in users]
    sw = sum(weights) or 1
    urows = []
    for u, w in zip(users, weights):
        if user_f and u["uid_number"] != user_f:
            continue
        on, cl = int(tot_on * w / sw), int(tot_cl * w / sw)
        urows.append({"user_id": u["uid_number"], "user_name": u["name"], "owner_id": u["owner_id"],
                      "requests": int(reqs * w / sw), "onpremise_tokens": on, "onclouds_tokens": cl, "total_tokens": on + cl})
    urows.sort(key=lambda r: r["total_tokens"], reverse=True)
    mshare = [(MODELS[0], 0.55), (MODELS[1], 0.25), (MODELS[2], 0.2)]
    mrows = [{"model": m["name"], "location": "onpremise", "provider": "ollama", "runtime_name": m["runtime_name"],
              "requests": int(reqs * s * 0.9), "input_tokens": int(tot_on * s * 0.8), "output_tokens": int(tot_on * s * 0.2),
              "total_tokens": int(tot_on * s)} for m, s in mshare]
    mrows.append({"model": "gpt-4o-mini", "location": "onclouds", "provider": "openai", "runtime_name": "OpenAI",
                  "requests": int(reqs * 0.1), "input_tokens": int(tot_cl * 0.75), "output_tokens": int(tot_cl * 0.25), "total_tokens": tot_cl})
    intents = [("hoi_dap_noi_bo", 0.34), ("lap_trinh", 0.22), ("tom_tat", 0.14), ("soan_thao", 0.12), ("dich_thuat", 0.08),
               ("phan_tich", 0.06), ("tro_chuyen", 0.04)]
    irows = [{"intent": k, "location": "onpremise", "requests": int(reqs * s), "input_tokens": int(total * s * 0.78),
              "output_tokens": int(total * s * 0.22), "total_tokens": int(total * s)} for k, s in intents]
    return {"status": "SUCCESS", "granularity": gran, "start": start.isoformat(), "end": end.isoformat(),
            "timezone": "Asia/Ho_Chi_Minh",
            "totals": {"total_tokens": total, "input_tokens": int(total * 0.78), "output_tokens": int(total * 0.22),
                       "requests": reqs, "users": len(urows), "unmeasured": 3},
            "locations": {"onpremise": {"total_tokens": tot_on, "requests": int(reqs * 0.9)},
                          "onclouds": {"total_tokens": tot_cl, "requests": int(reqs * 0.1)}},
            "channels": {"chat": {"requests": int(reqs * 0.6)}, "comm": {"requests": int(reqs * 0.25)}, "edu": {"requests": int(reqs * 0.15)}},
            "series": series, "users": urows, "models": mrows, "intents": irows,
            "scope": "units" if a["role"] == "manager" else "org", "scope_units": ["CNPM"] if a["role"] == "manager" else None,
            "can_backfill": a["role"] == "admin"}


@route("GET", "/api/system/ai-usage")
def sys_usage(req):
    return monitor_gate(req) or usage_data(req.query, req.acct)


@route("GET", "/api/system/ai-usage.csv")
def sys_usage_csv(req):
    deny = monitor_gate(req)
    if deny:
        return deny
    d = usage_data(req.query, req.acct)
    rows = ["period,total_tokens,onpremise,onclouds,requests"] + [
        f"{s['period']},{s['total_tokens']},{s['onpremise']['total_tokens']},{s['onclouds']['total_tokens']},{s['requests']}" for s in d["series"]]
    return file_resp("\n".join(rows).encode(), f"ai_tokens_{d['start']}_{d['end']}.csv", "text/csv")


@route("POST", "/api/system/ai-usage/backfill")
def sys_backfill(req):
    return monitor_gate(req, True) or ok(message="Đã nạp 1.234 câu trả lời cũ vào thống kê (mock).")


PROVIDERS = [
    dict(id="openai", name="OpenAI", protocol="openai", base_url="https://api.openai.com/v1", console="https://platform.openai.com/api-keys",
         configured=True, undecryptable=False, enabled=True, models=["gpt-4o-mini", "gpt-4.1"], default_models=["gpt-4o-mini", "gpt-4.1", "o4-mini"],
         key_set_at=ago(days=20), key_set_by_name="Nguyễn Quốc Quản", updated_at=ago(days=5), updated_by_name="Nguyễn Quốc Quản"),
    dict(id="anthropic", name="Anthropic", protocol="anthropic", base_url="https://api.anthropic.com", console="https://console.anthropic.com/settings/keys",
         configured=False, undecryptable=False, enabled=False, models=[], default_models=["claude-sonnet", "claude-haiku"],
         key_set_at=None, key_set_by_name=None, updated_at=None, updated_by_name=None),
    dict(id="gemini", name="Google Gemini", protocol="openai", base_url="https://generativelanguage.googleapis.com/v1beta/openai",
         console="https://aistudio.google.com/apikey", configured=True, undecryptable=True, enabled=False, models=["gemini-2.5-flash"],
         default_models=["gemini-2.5-flash", "gemini-2.5-pro"], key_set_at=ago(days=200), key_set_by_name="Admin cũ",
         updated_at=ago(days=200), updated_by_name="Admin cũ"),
]


def providers_resp(**kw):
    return dict({"status": "SUCCESS", "providers": PROVIDERS, "step_up_minutes": 10, "outside_knowledge_onclouds": False}, **kw)


def provider(pid):
    return next((p for p in PROVIDERS if p["id"] == pid), None)


@route("GET", "/api/cloud-ai/providers")
def cai_list(req):
    return monitor_gate(req, True) or providers_resp()


@route("PUT", r"/api/cloud-ai/providers/([^/]+)/key")
def cai_set_key(req, pid):
    deny = monitor_gate(req, True) or need_step_up(req)
    if deny:
        return deny
    provider(pid).update(configured=True, undecryptable=False, key_set_at=iso(now()), key_set_by_name=req.acct["name"])
    return providers_resp(message="Đã lưu khóa API.")


@route("DELETE", r"/api/cloud-ai/providers/([^/]+)/key")
def cai_clear_key(req, pid):
    deny = monitor_gate(req, True) or need_step_up(req)
    if deny:
        return deny
    provider(pid).update(configured=False, undecryptable=False, enabled=False, key_set_at=None, key_set_by_name=None)
    return providers_resp(message="Đã xóa khóa API.")


@route("PATCH", r"/api/cloud-ai/providers/([^/]+)")
def cai_update(req, pid):
    deny = monitor_gate(req, True)
    if deny:
        return deny
    p = provider(pid)
    for k in ("models", "enabled"):
        if k in req.json:
            p[k] = req.json[k]
    p.update(updated_at=iso(now()), updated_by_name=req.acct["name"])
    return providers_resp(message="Đã cập nhật.")


@route("POST", r"/api/cloud-ai/providers/([^/]+)/test")
def cai_test(req, pid):
    p = provider(pid)
    good = bool(req.field("api_key")) or (p and p["configured"] and not p["undecryptable"])
    return {"status": "SUCCESS", "ok": good, "http_status": 200 if good else 401,
            "detail": "Khóa API hợp lệ (mock)." if good else "Khóa API không hợp lệ hoặc chưa lưu (mock)."}


LINKS = {}


@route("GET", "/api/storage-links/providers")
def sl_providers(req):
    return {"status": "SUCCESS", "available": True, "detail": "", "subdir": "Cloud", "max_per_store": 5, "max_file_mb": 200,
            "max_total_mb": 5000, "step_up_minutes": 10, "schedules": [0, 60, 360, 1440],
            "providers": [
                {"id": "onedrive", "label": "OneDrive (Microsoft 365)", "path_help": "Ví dụ: Documents/AI", "oauth": True,
                 "fields": [{"name": "token", "label": "Mã ủy quyền (rclone authorize)", "kind": "secret_text", "required": True, "help": "Chạy rclone authorize \"onedrive\""}]},
                {"id": "drive", "label": "Google Drive", "path_help": "Thư mục trong My Drive", "oauth": True,
                 "fields": [{"name": "token", "label": "Mã ủy quyền", "kind": "secret_text", "required": True},
                            {"name": "scope", "label": "Phạm vi", "kind": "select", "choices": [["drive.readonly", "Chỉ đọc"], ["drive", "Toàn quyền"]], "default": "drive.readonly"}]},
                {"id": "s3", "label": "S3 / MinIO", "path_help": "bucket/thư mục", "oauth": False,
                 "fields": [{"name": "endpoint", "label": "Endpoint", "kind": "text", "required": True},
                            {"name": "access_key_id", "label": "Access key", "kind": "text", "required": True},
                            {"name": "secret_access_key", "label": "Secret key", "kind": "secret", "required": True}]},
                {"id": "sftp", "label": "SFTP", "path_help": "/home/user/data", "oauth": False,
                 "fields": [{"name": "host", "label": "Máy chủ", "kind": "text", "required": True},
                            {"name": "port", "label": "Cổng", "kind": "number", "default": 22},
                            {"name": "user", "label": "Tài khoản", "kind": "text", "required": True},
                            {"name": "pass", "label": "Mật khẩu", "kind": "secret"}]},
            ]}


def links_of(storage):
    if storage not in LINKS:
        LINKS[storage] = [{"id": f"lnk-{abs(hash(storage)) % 10000}", "name": "OneDrive Tài liệu", "provider": "onedrive",
                           "options": {}, "remote_path": "Documents/AI", "folder": "Cloud/OneDrive Tài liệu", "mode": "mirror",
                           "auto_index": True, "schedule_minutes": 360, "enabled": True, "last_status": "ok",
                           "last_run_at": ago(hours=2), "last_message": "Đồng bộ 3 tệp thay đổi.",
                           "last_stats": {"changed_files": ["Kế hoạch.docx", "Báo cáo.pdf", "Ghi chú.md"]},
                           "secrets_ok": True, "secret_fields": ["token"]}]
    return LINKS[storage]


@route("GET", "/api/storage-links")
def sl_list(req):
    return {"status": "SUCCESS", "links": links_of(req.query.get("storage", "Personal"))}


@route("POST", "/api/storage-links")
def sl_create(req):
    deny = need_step_up(req)
    if deny:
        return deny
    b = req.json
    link = {"id": "lnk-" + uuid.uuid4().hex[:6], "name": b.get("name", ""), "provider": b.get("provider"), "options": b.get("options", {}),
            "remote_path": b.get("remote_path", ""), "folder": "Cloud/" + b.get("name", ""), "mode": b.get("mode", "mirror"),
            "auto_index": b.get("auto_index", True), "schedule_minutes": b.get("schedule_minutes", 0), "enabled": True,
            "last_status": None, "last_run_at": None, "last_message": "", "last_stats": {"changed_files": []},
            "secrets_ok": True, "secret_fields": list((b.get("secrets") or {}).keys())}
    links_of(b.get("storage", "Personal")).append(link)
    return ok(link=link)


def find_link(lid):
    for lst in LINKS.values():
        for l in lst:
            if l["id"] == lid:
                return lst, l
    return None, None


@route("PATCH", r"/api/storage-links/([^/]+)")
def sl_update(req, lid):
    _, l = find_link(lid)
    if not l:
        return err(404, "Không tìm thấy kết nối.")
    for k, v in req.json.items():
        if k != "secrets":
            l[k] = v
    return ok(link=l)


@route("DELETE", r"/api/storage-links/([^/]+)")
def sl_delete(req, lid):
    deny = need_step_up(req)
    if deny:
        return deny
    lst, l = find_link(lid)
    if l:
        lst.remove(l)
    return ok()


@route("POST", r"/api/storage-links/([^/]+)/sync")
def sl_sync(req, lid):
    _, l = find_link(lid)
    if not l:
        return err(404, "Không tìm thấy kết nối.")
    l.update(last_status="ok", last_run_at=iso(now()), last_message="Đồng bộ xong, 1 tệp thay đổi (mock).",
             last_stats={"changed_files": ["Mới cập nhật.docx"]})
    return ok(link=l)


@route("POST", "/api/storage-links/browse")
def sl_browse(req):
    p = req.field("path", "") or ""
    return {"status": "SUCCESS", "path": p, "truncated": False,
            "entries": [{"name": "Documents", "is_dir": True, "size": 0}, {"name": "Shared", "is_dir": True, "size": 0},
                        {"name": "Báo cáo quý 4.pdf", "is_dir": False, "size": 1_204_000},
                        {"name": "Kế hoạch 2027.docx", "is_dir": False, "size": 88_000}]}


MCP_SERVERS = [
    {"id": "github", "name": "GitHub", "url": "https://api.githubcopilot.com/mcp/", "description": "Tra cứu issue, PR",
     "enabled": True, "allowed_roles": ["admin", "manager"], "allowed_tools": [], "auth_header": "Authorization",
     "token_source": "env", "token_env": "GITHUB_MCP_TOKEN", "effective_roles": ["admin", "manager"],
     "status": {"error": None, "tool_count": 12, "fetched_at": ago(minutes=30)}},
    {"id": "weather", "name": "Thời tiết", "url": "http://10.10.1.30:8080/mcp", "description": "Dự báo thời tiết nội bộ",
     "enabled": False, "allowed_roles": [], "allowed_tools": ["forecast"], "auth_header": "", "token_source": None,
     "token_env": "", "effective_roles": ["admin", "manager", "member"], "status": {"error": "Connection refused (mock)", "tool_count": 0, "fetched_at": ago(hours=3)}},
]


@route("GET", "/api/mcp/info")
def mcp_info(req):
    return {"status": "SUCCESS", "is_admin": req.acct["role"] == "admin",
            "roles": ["admin", "manager", "active", "member", "shared", "visitor"],
            "server": {"enabled": True, "url": f"http://localhost:{PORT}/api/mcp",
                       "tools": [{"name": "rag_search", "description": "Tra cứu Kho Tri thức của bạn"},
                                 {"name": "list_stores", "description": "Liệt kê Kho Tri thức được phân quyền"},
                                 {"name": "read_file", "description": "Đọc nội dung tập tin trong Kho Dữ liệu"}]},
            "client": {"enabled": True, "max_tool_rounds": 3, "default_roles": ["admin", "manager"]}}


@route("GET", "/api/mcp/tools")
def mcp_tools(req):
    if req.acct["role"] not in ("admin", "manager"):
        return {"status": "SUCCESS", "tools": []}
    return {"status": "SUCCESS", "tools": [{"name": "github.search_issues", "tool": "search_issues", "server_id": "github",
                                            "description": "Tìm issue trên GitHub"},
                                           {"name": "github.get_pull_request", "tool": "get_pull_request", "server_id": "github",
                                            "description": "Đọc Pull Request"}]}


@route("GET", "/api/mcp/servers")
def mcp_servers(req):
    return monitor_gate(req, True) or {"status": "SUCCESS", "servers": MCP_SERVERS}


@route("POST", "/api/mcp/servers")
def mcp_create(req):
    b = dict(req.json)
    b.pop("auth_token", None)
    b.setdefault("allowed_roles", [])
    b.update(effective_roles=b["allowed_roles"] or ["admin", "manager"], token_source=None, token_env="", status=None)
    MCP_SERVERS.append(b)
    return ok(message=f"Đã đăng ký MCP Server {b.get('name')}.")


@route("PATCH", r"/api/mcp/servers/([^/]+)")
def mcp_update(req, sid):
    s = next((s for s in MCP_SERVERS if s["id"] == sid), None)
    if not s:
        return err(404, "Không tìm thấy MCP Server.")
    for k, v in req.json.items():
        if k != "auth_token":
            s[k] = v
    s["effective_roles"] = s.get("allowed_roles") or ["admin", "manager"]
    return ok(message="Đã cập nhật MCP Server.")


@route("DELETE", r"/api/mcp/servers/([^/]+)")
def mcp_delete(req, sid):
    MCP_SERVERS[:] = [s for s in MCP_SERVERS if s["id"] != sid]
    return ok(message="Đã gỡ MCP Server.")


@route("POST", r"/api/mcp/servers/([^/]+)/test")
def mcp_test(req, sid):
    return ok(message="Kết nối thành công (mock).", server_info={"name": sid, "version": "1.0.0"},
              tools=[{"name": "search", "description": "Tìm kiếm"}, {"name": "fetch", "description": "Đọc tài nguyên"}])


# ======================================================================================================================
# Edu edition (/api/edu)
# ======================================================================================================================

TERM = "20261"
TERMS = [
    {"term_id": "20262", "name": "Học kỳ 2 năm học 2026-2027", "status": "planning", "registration_open": False,
     "reg_start": None, "reg_end": None, "start_date": "2027-02-15", "end_date": "2027-06-30"},
    {"term_id": "20261", "name": "Học kỳ 1 năm học 2026-2027", "status": "teaching", "registration_open": True,
     "reg_start": "2026-08-01T00:00:00+07:00", "reg_end": "2026-12-31T23:59:00+07:00", "start_date": "2026-09-07", "end_date": "2027-01-15"},
    {"term_id": "20253", "name": "Học kỳ hè 2025-2026", "status": "closed", "registration_open": False,
     "reg_start": None, "reg_end": None, "start_date": "2026-06-15", "end_date": "2026-08-15"},
    {"term_id": "20252", "name": "Học kỳ 2 năm học 2025-2026", "status": "archived", "registration_open": False,
     "reg_start": None, "reg_end": None, "start_date": "2026-02-10", "end_date": "2026-06-10"},
]
COURSES = {
    "CS101": dict(name="Nhập môn lập trình", credits=3, department="CNPM", category="Cơ sở ngành", cohorts=["K27", "K28"]),
    "CS201": dict(name="Cấu trúc dữ liệu và giải thuật", credits=4, department="KHMT", category="Cơ sở ngành", cohorts=["K27"]),
    "AI301": dict(name="Học máy", credits=3, department="KHMT", category="Chuyên ngành", cohorts=["K27"]),
    "DB202": dict(name="Cơ sở dữ liệu", credits=3, department="HTTT", category="Cơ sở ngành", cohorts=["K27", "K28"]),
    "CS498": dict(name="Thực tập doanh nghiệp", credits=4, department="CNPM", category="Thực tập", cohorts=["K27"]),
    "CS499": dict(name="Khóa luận tốt nghiệp", credits=10, department="CNPM", category="Tốt nghiệp", cohorts=["K27"]),
    "MA101": dict(name="Toán rời rạc", credits=3, department=None, category="Đại cương", cohorts=["K28"]),
}
WEEKS = [{"from_year": 2026, "from_week": 36, "to_year": 2027, "to_week": 2}]
STUDENTS_K27 = ["2274802010001", "2274802010002", "2274802010003", "2274802010004", "2274802010005", "2274802010006"]


def slot(day, start, end, room):
    return {"weekday": day, "start": start, "end": end, "room": room, "weeks": WEEKS}


CLASSES = {}


def add_class(code, kind, section, parent, capacity, staff, students, schedule, cloud_gid=None, status="open"):
    term, course = code.split("_")[0], code.split("_")[1]
    CLASSES[code] = dict(class_code=code, term_id=term, course_id=course, course_name=COURSES[course]["name"], section=section,
                         parent_section=parent, kind=kind, capacity=capacity, status=status, staff=staff, students=students,
                         schedule=schedule, cloud_gid=cloud_gid)


add_class("20261_CS101_L01", "lecture", "L01", None, 60, [("GV0001", "teacher"), ("GV0004", "coteacher")], STUDENTS_K27,
          [slot("T2", "07:00", "09:25", "A.03.01")], cloud_gid="5001")
add_class("20261_CS101_L01.1", "lab", "L01.1", "L01", 30, [("GV0004", "teacher")], STUDENTS_K27[:4],
          [slot("T4", "13:00", "15:25", "LAB.02")])
add_class("20261_CS101_L01.2", "lab", "L01.2", "L01", 30, [("GV0004", "teacher")], STUDENTS_K27[4:],
          [slot("T4", "15:35", "18:00", "LAB.02")])
add_class("20261_CS101_L02", "lecture", "L02", None, 60, [("GV0002", "teacher")], ["2374802010007", "2374802010008"],
          [slot("T3", "13:00", "15:25", "A.03.02")])
add_class("20261_CS201_L01", "lecture", "L01", None, 50, [("GV0005", "teacher"), ("GV0001", "coteacher")], STUDENTS_K27[1:],
          [slot("T3", "09:35", "12:00", "B.02.04")])
add_class("20261_AI301_L01", "lecture", "L01", None, 40, [("GV0001", "teacher")], STUDENTS_K27,
          [slot("T5", "07:00", "09:25", "C.05.01"), slot("T6", "13:00", "14:40", "LAB.AI")])
add_class("20261_DB202_L01", "lecture", "L01", None, 45, [("GV0003", "teacher")], STUDENTS_K27[2:], [slot("T2", "13:00", "15:25", "B.01.01")])
add_class("20261_MA101_L01", "lecture", "L01", None, None, [], [], [], status="open")
add_class("20261_CS498_01", "course", "01", None, 40, [("GV0001", "teacher")], STUDENTS_K27[:3], [])
add_class("20261_CS499_01", "course", "01", None, 40, [("GV0002", "teacher")], STUDENTS_K27[:4], [])
SUPERVISORS = {(TERM, "CS101"): ["QL0001"], (TERM, "AI301"): ["GV0005"]}
DEPT_HEADS = {"QL0001": ["CNPM"], "GV0005": ["KHMT"]}
COURSE_REQUESTS = [{"owner_id": "2274802010001", "term_id": TERM, "course_id": "DB202", "status": "requested", "requested_at": ago(days=20)},
                   {"owner_id": "2374802010007", "term_id": TERM, "course_id": "CS101", "status": "requested", "requested_at": ago(days=15)},
                   {"owner_id": "2374802010008", "term_id": TERM, "course_id": "CS101", "status": "requested", "requested_at": ago(days=14)}]
TEACH_REQUESTS = [{"class_code": "20261_MA101_L01", "course_id": "MA101", "owner_id": "GV0001", "note": "Đã dạy Toán rời rạc 3 năm."},
                  {"class_code": "20261_MA101_L01", "course_id": "MA101", "owner_id": "GV0002", "note": ""}]


def edu_role(a):
    return a["role"]


def edu_can_read(a):
    return a["role"] != "visitor"


def edu_can_manage(a):
    return a["role"] == "admin"


def class_role(a, c):
    o = a["owner_id"]
    for s, r in c["staff"]:
        if s == o:
            return r
    if o in c["students"]:
        return "student"
    if o in SUPERVISORS.get((c["term_id"], c["course_id"]), []):
        return "supervisor"
    return None


def class_staff(a, c):
    r = class_role(a, c)
    return edu_can_manage(a) or r in ("teacher", "coteacher", "supervisor") or \
        COURSES[c["course_id"]]["department"] in DEPT_HEADS.get(a["owner_id"], [])


def class_pub(c, a=None):
    d = {k: c[k] for k in ("class_code", "term_id", "course_id", "course_name", "section", "parent_section", "kind", "capacity",
                           "status", "schedule", "cloud_gid")}
    d["enrolled"] = len(c["students"])
    d["seats_left"] = max(0, (c["capacity"] or 0) - len(c["students"]))
    d["conv_id"] = CLASS_CONV.get(c["class_code"])
    d["teachers"] = [s for s, _ in c["staff"]]
    if a:
        d["role"] = class_role(a, c)
    return d


def edu_gate(req):
    if not edu_can_read(req.acct):
        return err(403, "Vai trò của bạn không được xem danh mục đào tạo.")
    return None


@route("GET", "/api/edu/info")
def edu_info(req):
    a = req.acct
    return {"status": "SUCCESS", "enabled": True, "edition": "edu", "role": edu_role(a), "can_read": edu_can_read(a),
            "can_manage": edu_can_manage(a), "current_term": next(t for t in TERMS if t["term_id"] == TERM)}


@route("GET", "/api/edu/me")
def edu_me(req):
    deny = edu_gate(req)
    if deny:
        return deny
    a = req.acct
    classes = [class_pub(c, a) for c in CLASSES.values() if class_role(a, c)]
    return {"status": "SUCCESS", "owner_id": a["owner_id"], "departments": DEPT_HEADS.get(a["owner_id"], []), "classes": classes,
            "course_requests": [dict(r, course_name=COURSES[r["course_id"]]["name"]) for r in COURSE_REQUESTS if r["owner_id"] == a["owner_id"]],
            "teach_requests": [r for r in TEACH_REQUESTS if r["owner_id"] == a["owner_id"]]}


@route("GET", "/api/edu/terms")
def edu_terms(req):
    out = []
    for t in TERMS:
        cls = [c for c in CLASSES.values() if c["term_id"] == t["term_id"]]
        out.append(dict(t, course_count=len({c["course_id"] for c in cls}), class_count=len(cls)))
    return {"status": "SUCCESS", "terms": out}


@route("PATCH", r"/api/edu/terms/([^/]+)")
def edu_term_update(req, term):
    if not edu_can_manage(req.acct):
        return err(403, "Chỉ Quản trị đào tạo.")
    t = next((t for t in TERMS if t["term_id"] == term), None)
    for k, v in req.json.items():
        t[k] = v
    t["registration_open"] = bool(t.get("reg_start")) and t["status"] in ("open", "teaching")
    return ok()


@route("GET", r"/api/edu/terms/([^/]+)/courses")
def edu_term_courses(req, term):
    out = []
    for cid, c in COURSES.items():
        n = sum(1 for k in CLASSES.values() if k["term_id"] == term and k["course_id"] == cid)
        if n:
            out.append({"course_id": cid, "name": c["name"], "credits": c["credits"], "class_count": n, "cohorts": c["cohorts"],
                        "department": c["department"]})
    return {"status": "SUCCESS", "courses": out}


@route("GET", "/api/edu/classes")
def edu_classes(req):
    q = req.query
    items = [c for c in CLASSES.values() if (not q.get("term") or c["term_id"] == q["term"])
             and (not q.get("course") or c["course_id"] == q["course"])
             and (not q.get("q") or q["q"].lower() in (c["class_code"] + c["course_name"]).lower())]
    return {"status": "SUCCESS", "total": len(items), "classes": [class_pub(c, req.acct) for c in items]}


def get_class(code):
    return CLASSES.get(code)


@route("GET", r"/api/edu/classes/([^/]+)")
def edu_class(req, code):
    c = get_class(code)
    return {"status": "SUCCESS", "class": class_pub(c, req.acct)} if c else err(404, "Không tìm thấy Lớp Học phần.")


@route("PATCH", r"/api/edu/classes/([^/]+)")
def edu_class_update(req, code):
    c = get_class(code)
    for k in ("capacity", "status"):
        if k in req.json:
            c[k] = req.json[k]
    return ok()


@route("GET", "/api/edu/courses")
def edu_courses(req):
    q = req.query
    items = [(k, v) for k, v in COURSES.items()]
    if "department" in q:
        items = [(k, v) for k, v in items if (v["department"] or "") == q["department"]]
    if q.get("q"):
        items = [(k, v) for k, v in items if q["q"].lower() in (k + " " + v["name"]).lower()]
    return {"status": "SUCCESS", "total": len(items),
            "courses": [{"course_id": k, "name": v["name"], "category": v["category"], "department": v["department"],
                         "credits": v["credits"]} for k, v in items]}


@route("GET", "/api/edu/departments")
def edu_departments(req):
    cnt = {}
    for v in COURSES.values():
        cnt[v["department"]] = cnt.get(v["department"], 0) + 1
    return {"status": "SUCCESS", "departments": [{"department": d, "course_count": n} for d, n in cnt.items()]}


@route("PUT", r"/api/edu/courses/([^/]+)/department")
def edu_set_dept(req, course):
    COURSES[course]["department"] = req.field("department") or None
    return ok(warnings=[])


@route("GET", "/api/edu/summary")
def edu_summary(req):
    return {"status": "SUCCESS", "terms": len(TERMS), "courses": len(COURSES), "classes": len(CLASSES)}


@route("POST", "/api/edu/enroll")
def edu_enroll(req):
    a = req.acct
    for code in (req.field("class_code"), req.field("lab_code")):
        c = get_class(code) if code else None
        if c and a["owner_id"] not in c["students"]:
            c["students"].append(a["owner_id"])
    return ok(message="Đã đăng ký Lớp Học phần.")


@route("POST", "/api/edu/withdraw")
def edu_withdraw(req):
    a = req.acct
    for c in CLASSES.values():
        if c["term_id"] == req.field("term_id") and c["course_id"] == req.field("course_id") and a["owner_id"] in c["students"]:
            c["students"].remove(a["owner_id"])
    return ok(message="Đã rút môn học.")


@route("POST", "/api/edu/course-requests")
def edu_course_request(req):
    COURSE_REQUESTS.append({"owner_id": req.acct["owner_id"], "term_id": req.field("term_id"), "course_id": req.field("course_id"),
                            "status": "requested", "requested_at": iso(now())})
    return ok()


@route("DELETE", r"/api/edu/course-requests/([^/]+)/([^/]+)")
def edu_cancel_request(req, term, course):
    COURSE_REQUESTS[:] = [r for r in COURSE_REQUESTS if not (r["owner_id"] == req.acct["owner_id"] and r["term_id"] == term and r["course_id"] == course)]
    return ok()


@route("GET", "/api/edu/course-requests")
def edu_course_requests(req):
    q = req.query
    rs = [r for r in COURSE_REQUESTS if (not q.get("term") or r["term_id"] == q["term"]) and (not q.get("course") or r["course_id"] == q["course"])
          and (not q.get("status") or r["status"] == q["status"])]
    return {"status": "SUCCESS", "requests": rs, "names": names_for(r["owner_id"] for r in rs)}


@route("GET", "/api/edu/teach-requests")
def edu_teach_requests(req):
    return {"status": "SUCCESS", "requests": TEACH_REQUESTS, "names": names_for(r["owner_id"] for r in TEACH_REQUESTS)}


@route("POST", r"/api/edu/classes/([^/]+)/teach-request")
def edu_teach_request(req, code):
    TEACH_REQUESTS.append({"class_code": code, "course_id": code.split("_")[1], "owner_id": req.acct["owner_id"], "note": req.field("note", "")})
    return ok()


@route("POST", "/api/edu/place")
def edu_place(req):
    term, course = req.field("term_id"), req.field("course_id")
    owners = req.field("owner_ids") or [r["owner_id"] for r in COURSE_REQUESTS if r["course_id"] == course and r["status"] == "requested"]
    target = get_class(req.field("class_code") or "") or next((c for c in CLASSES.values() if c["term_id"] == term and c["course_id"] == course and c["kind"] != "lab"), None)
    placed = []
    for o in owners:
        if target and o not in target["students"]:
            target["students"].append(o)
            placed.append({"owner_id": o, "unchanged": False, "forced": []})
        else:
            placed.append({"owner_id": o, "unchanged": True, "forced": []})
        for r in COURSE_REQUESTS:
            if r["owner_id"] == o and r["course_id"] == course:
                r["status"] = "placed"
    return ok(placed=placed, failed=[], warnings=[] if target else ["Không có lớp phù hợp."])


@route("GET", r"/api/edu/classes/([^/]+)/roster")
def edu_roster(req, code):
    c = get_class(code)
    if not c:
        return err(404, "Không tìm thấy Lớp Học phần.")
    sups = SUPERVISORS.get((c["term_id"], c["course_id"]), [])
    ids = [s for s, _ in c["staff"]] + sups + c["students"]
    return {"status": "SUCCESS", "staff": [{"owner_id": s, "role": r} for s, r in c["staff"]], "supervisors": sups,
            "students": [{"owner_id": s, "source": ["self", "placed", "import"][i % 3]} for i, s in enumerate(c["students"])],
            "names": names_for(ids)}


@route("POST", r"/api/edu/classes/([^/]+)/remove")
def edu_remove_students(req, code):
    c = get_class(code)
    c["students"] = [s for s in c["students"] if s not in set(req.field("owner_ids", []))]
    return ok(warnings=[])


@route("PUT", r"/api/edu/classes/([^/]+)/teachers")
def edu_set_teachers(req, code):
    c = get_class(code)
    ids = req.field("owner_ids", [])
    c["staff"] = [(o, "teacher" if i == 0 else "coteacher") for i, o in enumerate(ids)]
    return ok(warnings=[])


@route("GET", r"/api/edu/supervisors/([^/]+)/([^/]+)")
def edu_supervisors(req, term, course):
    s = SUPERVISORS.get((term, course), [])
    return {"status": "SUCCESS", "supervisors": s, "names": names_for(s)}


@route("PUT", r"/api/edu/supervisors/([^/]+)/([^/]+)")
def edu_set_supervisors(req, term, course):
    SUPERVISORS[(term, course)] = list(req.field("owner_ids", []))
    return ok()


# ---------------------------------------------------------------- assignments

ASSIGNMENTS = {}
_aid = [100]


def add_assignment(code, title, component, due_days, status="published", ai=False, open_days=None, desc="", graded_all=False):
    _aid[0] += 1
    aid = _aid[0]
    ASSIGNMENTS[aid] = dict(id=aid, class_code=code, title=title, component=component, max_score=10, weight=1,
                            description=desc or f"## Yêu cầu\n\n{title}.\n\n- Nộp mã nguồn `.py` hoặc `.ipynb`.\n- Kèm báo cáo ngắn (tối đa 2 trang).",
                            open_at=ahead(days=open_days) if open_days else ago(days=30), due_at=ahead(days=due_days) if due_days >= 0 else ago(days=-due_days),
                            allow_late=True, rubric="Chạy đúng: 6; Trình bày: 2; Giải thích: 2", ai_enabled=ai, ai_model="",
                            status=status, scores_published=graded_all, attachments=[{"name": "de_bai.pdf", "size": 184_320}],
                            subs={})
    return ASSIGNMENTS[aid]


def seed_assignments():
    a1 = add_assignment("20261_CS101_L01", "Bài 1 – Biến và kiểu dữ liệu", "th", -20, graded_all=True)
    a2 = add_assignment("20261_CS101_L01", "Bài 2 – Vòng lặp và hàm", "th", 3, ai=True)
    add_assignment("20261_CS101_L01", "Đồ án giữa kỳ – Quản lý thư viện", "bc", 30, status="draft")
    add_assignment("20261_CS101_L01", "Bài 3 – Danh sách và từ điển", "th", 12, open_days=4)
    a5 = add_assignment("20261_AI301_L01", "Lab 1 – Hồi quy tuyến tính", "th", -5, ai=True)
    add_assignment("20261_AI301_L01", "Lab 2 – Phân loại với scikit-learn", "th", 9, ai=True)
    add_assignment("20261_CS201_L01", "Bài tập 1 – Danh sách liên kết", "th", 6)
    rnd = random.Random(3)
    for i, s in enumerate(STUDENTS_K27):
        a1["subs"][s] = sub(rnd, 1, graded=True)
        if i % 3 != 2:
            a2["subs"][s] = sub(rnd, 1 + i % 2, ai=(i % 2 == 0), ai_status="done" if i % 2 == 0 else None)
        a5["subs"][s] = sub(rnd, 1, ai=True, ai_status=["done", "done", "running", "failed", "done", "queued"][i])


def sub(rnd, attempt, graded=False, ai=False, ai_status=None):
    score = round(rnd.uniform(5.5, 9.8), 1)
    s = {"files": [{"name": "bai_lam.ipynb", "size": rnd.randint(4000, 90000)}], "text": "Em gửi bài ạ.", "attempt": attempt,
         "submitted_at": ago(days=rnd.randint(1, 6), hours=rnd.randint(0, 20)), "late": rnd.random() < 0.15,
         "score": score if graded else None, "feedback": "Bài làm tốt, cần chú thích rõ hơn." if graded else "",
         "graded": graded, "ai_status": ai_status, "ai_score": None, "ai_feedback": None, "ai_criteria": [], "ai_error": None,
         "ai_model": None, "ai_at": None, "ai_meta": None}
    if ai_status == "done":
        s.update(ai_score=round(score - 0.3, 1), ai_feedback="**Nhận xét AI:** chương trình chạy đúng, thiếu xử lý ngoại lệ.",
                 ai_criteria=[{"name": "Chạy đúng", "score": 5, "max": 6, "comment": "Thiếu kiểm tra đầu vào rỗng"},
                              {"name": "Trình bày", "score": 2, "max": 2, "comment": "Rõ ràng"},
                              {"name": "Giải thích", "score": 1.5, "max": 2, "comment": "Cần giải thích độ phức tạp"}],
                 ai_model="gemma4:latest", ai_at=ago(hours=6), ai_meta={"usage": {"total_tokens": 3456}})
    if ai_status == "failed":
        s.update(ai_error="Mô hình hết thời gian chờ (mock).")
    return s


seed_assignments()


def assignment_staff_view(x):
    subs = x["subs"].values()
    d = {k: v for k, v in x.items() if k != "subs"}
    d.update(submitted=sum(1 for s in subs if s["attempt"] > 0), graded=sum(1 for s in subs if s["graded"]),
             ai_graded=sum(1 for s in subs if s.get("ai_status") == "done"),
             ai_pending=sum(1 for s in subs if s.get("ai_status") in ("queued", "running")))
    return d


def assignment_student_view(x, owner):
    d = {k: v for k, v in x.items() if k not in ("subs", "rubric", "ai_model")}
    due = parse_iso(x["due_at"])
    opn = parse_iso(x["open_at"])
    past_due = bool(due and due < now())
    not_open = bool(opn and opn > now())
    s = x["subs"].get(owner)
    closed = None
    if x["status"] == "closed":
        closed = "Bài tập đã đóng."
    elif not_open:
        closed = "Chưa đến thời gian mở bài."
    elif past_due and not x["allow_late"]:
        closed = "Đã hết hạn nộp."
    d.update(can_submit=closed is None, would_be_late=past_due, closed_reason=closed)
    if s:
        pub = dict(s)
        if not x["scores_published"]:
            pub.update(score=None, feedback="", graded=False)
        for k in ("ai_status", "ai_score", "ai_feedback", "ai_criteria", "ai_error", "ai_model", "ai_at", "ai_meta"):
            pub.pop(k, None)
        d["submission"] = pub
    else:
        d["submission"] = None
    return d


@route("GET", r"/api/edu/classes/([^/]+)/assignments")
def edu_assignments(req, code):
    c = get_class(code)
    if not c:
        return err(404, "Không tìm thấy Lớp Học phần.")
    manage = class_staff(req.acct, c)
    lect = c["class_code"] if c["kind"] != "lab" else f"{c['term_id']}_{c['course_id']}_{c['parent_section']}"
    xs = [x for x in ASSIGNMENTS.values() if x["class_code"] in (code, lect)]
    if manage:
        return {"status": "SUCCESS", "manage": True, "assignments": [assignment_staff_view(x) for x in xs]}
    return {"status": "SUCCESS", "manage": False,
            "assignments": [assignment_student_view(x, req.acct["owner_id"]) for x in xs if x["status"] != "draft"]}


@route("POST", "/api/edu/assignments")
def edu_create_assignment(req):
    out = []
    for code in req.field("class_codes", []):
        x = add_assignment(code, req.field("title", "Bài tập mới"), req.field("component", "th"), 7, status=req.field("status", "draft"),
                           ai=bool(req.field("ai_enabled")))
        for k in ("description", "max_score", "weight", "open_at", "due_at", "allow_late", "rubric", "ai_model"):
            if k in req.json:
                x[k] = req.json[k]
        x["attachments"] = []
        out.append({"id": x["id"], "class_code": code})
    return ok(assignments=out)


@route("PATCH", r"/api/edu/assignments/(\d+)")
def edu_update_assignment(req, aid):
    x = ASSIGNMENTS.get(int(aid))
    if not x:
        return err(404, "Không tìm thấy bài tập.")
    for k, v in req.json.items():
        if k in x and k != "subs":
            x[k] = v
    return ok(assignment=assignment_staff_view(x))


@route("DELETE", r"/api/edu/assignments/(\d+)")
def edu_delete_assignment(req, aid):
    ASSIGNMENTS.pop(int(aid), None)
    return ok()


@route("POST", r"/api/edu/assignments/(\d+)/attachments")
def edu_assignment_attach(req, aid):
    x = ASSIGNMENTS[int(aid)]
    for _, fn, data in req.files:
        x["attachments"].append({"name": fn, "size": len(data)})
    return ok(assignment=assignment_staff_view(x))


@route("DELETE", r"/api/edu/assignments/(\d+)/attachments/([^/]+)")
def edu_assignment_detach(req, aid, name):
    x = ASSIGNMENTS[int(aid)]
    x["attachments"] = [f for f in x["attachments"] if f["name"] != name]
    return ok(assignment=assignment_staff_view(x))


@route("POST", r"/api/edu/assignments/(\d+)/submit")
def edu_submit(req, aid):
    x = ASSIGNMENTS.get(int(aid))
    if not x:
        return err(404, "Không tìm thấy bài tập.")
    o = req.acct["owner_id"]
    prev = x["subs"].get(o)
    files = [{"name": fn, "size": len(data)} for _, fn, data in req.files]
    if req.field("keep_files") == "true" and prev:
        files = prev["files"] + files
    due = parse_iso(x["due_at"])
    s = sub(random.Random(), (prev["attempt"] if prev else 0) + 1)
    s.update(files=files, text=req.field("text", ""), submitted_at=iso(now()), late=bool(due and due < now()), score=None, graded=False)
    x["subs"][o] = s
    return ok(message="Đã nộp bài.", submission=s)


@route("DELETE", r"/api/edu/assignments/(\d+)/submit")
def edu_unsubmit(req, aid):
    ASSIGNMENTS[int(aid)]["subs"].pop(req.acct["owner_id"], None)
    return ok()


def roster_of_assignment(x):
    c = get_class(x["class_code"])
    return c["students"] if c else []


@route("GET", r"/api/edu/assignments/(\d+)/submissions")
def edu_submissions(req, aid):
    x = ASSIGNMENTS.get(int(aid))
    if not x:
        return err(404, "Không tìm thấy bài tập.")
    owners = roster_of_assignment(x)
    rows = [{"owner_id": o, "submission": x["subs"].get(o), "left_class": False} for o in owners]
    return {"status": "SUCCESS", "assignment": assignment_staff_view(x), "rows": rows, "names": names_for(owners)}


@route("PUT", r"/api/edu/assignments/(\d+)/grades")
def edu_set_grades(req, aid):
    x = ASSIGNMENTS[int(aid)]
    n = 0
    for g in req.field("grades", []):
        s = x["subs"].get(g["owner_id"])
        if s:
            s.update(score=g.get("score"), feedback=g.get("feedback", ""), graded=g.get("score") is not None)
            n += 1
    return ok(updated=n)


@route("POST", r"/api/edu/assignments/(\d+)/accept-ai")
def edu_accept_ai(req, aid):
    x = ASSIGNMENTS[int(aid)]
    ids = req.field("owner_ids")
    n = 0
    for o, s in x["subs"].items():
        if (ids is None or o in ids) and s.get("ai_status") == "done":
            s.update(score=s["ai_score"], feedback=s["ai_feedback"], graded=True)
            n += 1
    return ok(updated=n)


@route("POST", r"/api/edu/assignments/(\d+)/ai-grade")
def edu_ai_grade(req, aid):
    x = ASSIGNMENTS[int(aid)]
    ids = req.field("owner_ids")
    queued = []
    for o, s in x["subs"].items():
        if (ids is None or o in ids) and (req.field("regrade") or s.get("ai_status") != "done"):
            s["ai_status"] = "queued"
            queued.append(o)
            asyncio.ensure_future(finish_ai_grade(s))
    return ok(queued=queued, model="gemma4:latest")


async def finish_ai_grade(s):
    await asyncio.sleep(2)
    s["ai_status"] = "running"
    await asyncio.sleep(3)
    s.update(ai_status="done", ai_score=round(random.uniform(6, 9.5), 1), ai_feedback="**Nhận xét AI (mock):** đạt yêu cầu.",
             ai_criteria=[{"name": "Chạy đúng", "score": 5, "max": 6, "comment": "Tốt"}], ai_model="gemma4:latest", ai_at=iso(now()),
             ai_meta={"usage": {"total_tokens": 2800}})


@route("GET", "/api/edu/rubric-templates")
def edu_rubrics(req):
    return {"status": "SUCCESS", "templates": [
        {"key": "Rubric", "text": "Chạy đúng yêu cầu: 6\nTrình bày mã nguồn: 2\nGiải thích, báo cáo: 2"},
        {"key": "Project", "text": "Phân tích yêu cầu: 2\nThiết kế: 2\nCài đặt: 4\nKiểm thử: 1\nBáo cáo: 1"}]}


# ---------------------------------------------------------------- exams

EXAMS = {}


def add_exam(eid, codes, title, kind, component, start_delta_h, dur_h, status="scheduled", room="C.10.01"):
    start = (now() + dt.timedelta(hours=start_delta_h)) if start_delta_h is not None else None
    EXAMS[eid] = dict(id=eid, title=title, instructions="Không sử dụng tài liệu. Nộp bài trước khi hết giờ.", kind=kind,
                      component=component, max_score=10, weight=1, class_codes=codes,
                      start_at=iso(start) if start else None, end_at=iso(start + dt.timedelta(hours=dur_h)) if start else None,
                      grace_minutes=5, room=room, allowed_ips=["10.10.5.0/24"], proctors=["GV0002"], require_checkin=True,
                      quiz_options="ABCD", rubric="", ai_enabled=kind == "file", ai_model="", status=status,
                      scores_published=False, legacy_key=None,
                      variants=[{"code": "101", "paper": [{"name": "de_101.pdf", "size": 120_000}], "questions": 20, "total": 10},
                                {"code": "102", "paper": [{"name": "de_102.pdf", "size": 118_000}], "questions": 20, "total": 10}],
                      attempts={})


add_exam(7, ["20261_CS101_L01"], "Kiểm tra giữa kỳ (trắc nghiệm)", "quiz", "gk", -1, 3)
add_exam(8, ["20261_CS101_L01", "20261_CS101_L02"], "Thi cuối kỳ Nhập môn lập trình", "file", "ex", 24 * 14, 2)
add_exam(9, ["20261_AI301_L01"], "Thi cuối kỳ Học máy", "file", "ex", None, 0, status="draft")
add_exam(10, ["20261_AI301_L01"], "Kiểm tra 15 phút – Hồi quy", "quiz", "gk", -24 * 7, 1)
for _i, _s in enumerate(STUDENTS_K27):
    if _i < 4:
        EXAMS[7]["attempts"][_s] = {"checkin_at": ago(hours=1, minutes=10), "checkin_by": "GV0002", "checkin_note": "",
                                    "started_at": ago(minutes=55), "variant": "101" if _i % 2 == 0 else "102", "start_ip": f"10.10.5.{30 + _i}",
                                    "attempt": 1 if _i < 2 else 0, "submitted_at": ago(minutes=10) if _i < 2 else None, "late": False,
                                    "submit_ip": f"10.10.5.{30 + _i}" if _i < 2 else None, "files": [], "text": "",
                                    "answers": {f"Q.{q}": [["A", "B", "C", "D"][(q + _i) % 4]] for q in range(1, 21)} if _i < 2 else {},
                                    "quiz_score": 7.5 if _i < 2 else None, "ai_status": None, "score": None, "feedback": "",
                                    "checked_in": True, "graded": False}
    EXAMS[10]["attempts"][_s] = {"checkin_at": ago(days=7), "checkin_by": "GV0001", "checkin_note": "", "started_at": ago(days=7),
                                 "variant": "101", "start_ip": "10.10.5.40", "attempt": 1, "submitted_at": ago(days=7), "late": False,
                                 "submit_ip": "10.10.5.40", "files": [], "text": "", "answers": {"Q.1": ["A"], "Q.2": ["C"]},
                                 "quiz_score": 8.0, "ai_status": None, "score": 8.0, "feedback": "Tốt", "checked_in": True, "graded": True}
EXAMS[10]["scores_published"] = True


def exam_phase(e):
    if not e["start_at"]:
        return "unscheduled"
    s, t = parse_iso(e["start_at"]), parse_iso(e["end_at"])
    n = now()
    if n < s:
        return "before"
    if n <= t:
        return "open"
    if n <= t + dt.timedelta(minutes=e["grace_minutes"]):
        return "grace"
    return "after"


def exam_staff(e):
    d = {k: v for k, v in e.items() if k != "attempts"}
    at = e["attempts"].values()
    d.update(phase=exam_phase(e), started=sum(1 for x in at if x.get("started_at")), submitted=sum(1 for x in at if x.get("attempt")),
             graded=sum(1 for x in at if x.get("graded")), checked_in=sum(1 for x in at if x.get("checkin_at")))
    return d


def exam_student(e, owner):
    d = {k: v for k, v in e.items() if k not in ("attempts", "variants", "allowed_ips", "proctors", "rubric", "ai_model", "legacy_key")}
    ph = exam_phase(e)
    d["phase"] = ph
    at = e["attempts"].get(owner)
    d["start_reason"] = None if ph in ("open", "grace") and e["status"] == "scheduled" else "Ca thi chưa mở hoặc đã kết thúc."
    d["submit_reason"] = None if ph in ("open", "grace") else "Ngoài thời gian làm bài."
    if at:
        a = dict(at)
        v = next((v for v in e["variants"] if v["code"] == at["variant"]), e["variants"][0])
        a.update(paper=v["paper"], questions=[f"Q.{i}" for i in range(1, v["questions"] + 1)])
        if not e["scores_published"]:
            a.update(score=None, feedback="", graded=False)
        d["attempt"] = a
    else:
        d["attempt"] = None
    return d


def exams_for_class(code):
    return [e for e in EXAMS.values() if code in e["class_codes"]]


@route("GET", r"/api/edu/classes/([^/]+)/exams")
def edu_exams(req, code):
    c = get_class(code)
    if not c:
        return err(404, "Không tìm thấy Lớp Học phần.")
    lect = code if c["kind"] != "lab" else f"{c['term_id']}_{c['course_id']}_{c['parent_section']}"
    xs = exams_for_class(lect)
    if class_staff(req.acct, c):
        return {"status": "SUCCESS", "manage": True, "exams": [exam_staff(e) for e in xs]}
    return {"status": "SUCCESS", "manage": False, "your_ip": "10.10.5.23",
            "exams": [exam_student(e, req.acct["owner_id"]) for e in xs if e["status"] != "draft"]}


@route("GET", "/api/edu/exams/proctoring")
def edu_proctoring(req):
    o = req.acct["owner_id"]
    xs = [e for e in EXAMS.values() if o in e["proctors"] or any(class_role(req.acct, get_class(cc)) in ("teacher", "coteacher")
                                                               for cc in e["class_codes"] if get_class(cc))]
    if req.acct["role"] == "admin":
        xs = list(EXAMS.values())
    return {"status": "SUCCESS", "exams": [exam_staff(e) for e in xs if e["status"] != "draft"]}


@route("GET", r"/api/edu/exams/(\d+)")
def edu_exam(req, eid):
    e = EXAMS.get(int(eid))
    return {"status": "SUCCESS", "exam": exam_staff(e)} if e else err(404, "Không tìm thấy ca thi.")


@route("POST", "/api/edu/exams")
def edu_create_exam(req):
    eid = max(EXAMS) + 1
    add_exam(eid, req.field("class_codes", []), req.field("title", "Ca thi mới"), req.field("kind", "file"),
             req.field("component", "ex"), None, 0, status="draft")
    e = EXAMS[eid]
    for k, v in req.json.items():
        if k in e and k not in ("variants", "attempts", "id"):
            e[k] = v
    e["variants"] = []
    return ok(exam=exam_staff(e))


@route("PATCH", r"/api/edu/exams/(\d+)")
def edu_update_exam(req, eid):
    e = EXAMS[int(eid)]
    for k, v in req.json.items():
        if k in e and k not in ("variants", "attempts", "id"):
            e[k] = v
    return ok(exam=exam_staff(e))


@route("DELETE", r"/api/edu/exams/(\d+)")
def edu_delete_exam(req, eid):
    EXAMS.pop(int(eid), None)
    return ok()


@route("POST", r"/api/edu/exams/(\d+)/variants")
def edu_set_variant(req, eid):
    e = EXAMS[int(eid)]
    code = req.field("code", "101")
    e["variants"] = [v for v in e["variants"] if v["code"] != code] + [
        {"code": code, "paper": [{"name": fn, "size": len(d)} for _, fn, d in req.files if _ == "files"], "questions": 20, "total": 10}]
    return ok(exam=exam_staff(e))


@route("DELETE", r"/api/edu/exams/(\d+)/variants/([^/]+)")
def edu_del_variant(req, eid, code):
    e = EXAMS[int(eid)]
    e["variants"] = [v for v in e["variants"] if v["code"] != code]
    return ok(exam=exam_staff(e))


@route("POST", r"/api/edu/exams/(\d+)/start")
def edu_start_exam(req, eid):
    e = EXAMS[int(eid)]
    o = req.acct["owner_id"]
    if o not in e["attempts"]:
        e["attempts"][o] = {"checkin_at": iso(now()), "checkin_by": "mock", "checkin_note": "", "started_at": iso(now()),
                            "variant": e["variants"][0]["code"] if e["variants"] else "101", "start_ip": "10.10.5.23", "attempt": 0,
                            "submitted_at": None, "late": False, "submit_ip": None, "files": [], "text": "", "answers": {},
                            "quiz_score": None, "ai_status": None, "score": None, "feedback": "", "checked_in": True, "graded": False}
    return ok()


@route("POST", r"/api/edu/exams/(\d+)/submit")
def edu_submit_exam(req, eid):
    e = EXAMS[int(eid)]
    o = req.acct["owner_id"]
    edu_start_exam(req, eid)
    at = e["attempts"][o]
    try:
        answers = json.loads(req.field("answers", "{}") or "{}")
    except ValueError:
        answers = {}
    files = [{"name": fn, "size": len(d)} for _, fn, d in req.files]
    if req.field("keep_files") == "true":
        files = at["files"] + files
    at.update(attempt=at["attempt"] + 1, submitted_at=iso(now()), submit_ip="10.10.5.23", answers=answers, files=files,
              text=req.field("text", ""), late=exam_phase(e) == "grace")
    return ok(message="Đã nộp bài thi.", attempt=at)


@route("GET", r"/api/edu/exams/(\d+)/attendance")
def edu_attendance(req, eid):
    e = EXAMS.get(int(eid))
    if not e:
        return err(404, "Không tìm thấy ca thi.")
    owners = []
    for cc in e["class_codes"]:
        c = get_class(cc)
        owners += [s for s in (c["students"] if c else []) if s not in owners]
    manage = req.acct["role"] == "admin" or any(class_role(req.acct, get_class(cc)) in ("teacher", "coteacher") for cc in e["class_codes"] if get_class(cc))
    rows = [{"owner_id": o, "outside": False, "attempt": e["attempts"].get(o)} for o in owners]
    rows.append({"owner_id": "2374802010008", "outside": True, "attempt": None})
    return {"status": "SUCCESS", "manage": manage, "exam": exam_staff(e), "rows": rows, "names": names_for(owners + ["2374802010008"])}


@route("POST", r"/api/edu/exams/(\d+)/checkin")
def edu_checkin(req, eid):
    e = EXAMS[int(eid)]
    n = 0
    for o in req.field("owner_ids", []):
        at = e["attempts"].setdefault(o, {"started_at": None, "variant": None, "attempt": 0, "files": [], "text": "", "answers": {},
                                          "score": None, "feedback": "", "graded": False, "ai_status": None})
        if req.field("undo"):
            at.update(checkin_at=None, checkin_by=None, checked_in=False)
        else:
            at.update(checkin_at=iso(now()), checkin_by=req.acct["owner_id"], checkin_note=req.field("note", ""), checked_in=True)
        n += 1
    return ok(updated=n)


@route("PUT", r"/api/edu/exams/(\d+)/grades")
def edu_exam_grades(req, eid):
    e = EXAMS[int(eid)]
    n = 0
    for g in req.field("grades", []):
        at = e["attempts"].get(g["owner_id"])
        if at:
            at.update(score=g.get("score"), feedback=g.get("feedback", ""), graded=g.get("score") is not None)
            n += 1
    return ok(updated=n)


@route("POST", r"/api/edu/exams/(\d+)/accept")
def edu_exam_accept(req, eid):
    e = EXAMS[int(eid)]
    n = 0
    for o, at in e["attempts"].items():
        if at.get("quiz_score") is not None and (req.field("owner_ids") is None or o in req.field("owner_ids")):
            at.update(score=at["quiz_score"], graded=True)
            n += 1
    return ok(updated=n)


@route("POST", r"/api/edu/exams/(\d+)/ai-grade")
def edu_exam_ai(req, eid):
    return ok(queued=[o for o, at in EXAMS[int(eid)]["attempts"].items() if at.get("attempt")], model="gemma4:latest")


# ---------------------------------------------------------------- gradebook

COMPONENTS = [{"id": "th", "label": "Thực hành", "weight": 30}, {"id": "gk", "label": "Giữa kỳ", "weight": 20},
              {"id": "bc", "label": "Báo cáo đồ án", "weight": 20}, {"id": "ex", "label": "Thi cuối kỳ", "weight": 30}]
COMPONENT_OVERRIDES = {}


@route("GET", r"/api/edu/classes/([^/]+)/gradebook")
def edu_gradebook(req, code):
    c = get_class(code)
    if not c:
        return err(404, "Không tìm thấy Lớp Học phần.")
    manage = class_staff(req.acct, c)
    lect = code if c["kind"] != "lab" else f"{c['term_id']}_{c['course_id']}_{c['parent_section']}"
    lc = get_class(lect) or c
    cols = [{"id": x["id"], "kind": "assignment", "title": x["title"], "component": x["component"], "max_score": x["max_score"],
             "class_code": x["class_code"]} for x in ASSIGNMENTS.values() if x["class_code"] == lect and x["status"] != "draft"]
    cols += [{"id": f"e{e['id']}", "kind": "exam", "title": e["title"], "component": e["component"], "max_score": e["max_score"],
              "classes": e["class_codes"]} for e in exams_for_class(lect) if e["status"] != "draft"]
    owners = lc["students"] if manage else [req.acct["owner_id"]]
    rows = []
    for o in owners:
        cells, comp_scores = {}, {}
        for col in cols:
            if col["kind"] == "exam":
                at = EXAMS[int(col["id"][1:])]["attempts"].get(o)
                score = at.get("score") if at else None
                state = "graded" if at and at.get("graded") else ("submitted" if at and at.get("attempt") else "open")
                if not manage and not EXAMS[int(col["id"][1:])]["scores_published"]:
                    score = None
            else:
                x = ASSIGNMENTS[col["id"]]
                s = x["subs"].get(o)
                score = s["score"] if s and s["graded"] else None
                state = "graded" if s and s["graded"] else ("submitted" if s else "missing")
                if not manage and not x["scores_published"]:
                    score = None
            cells[str(col["id"])] = {"score": score, "state": state}
            if score is not None:
                comp_scores.setdefault(col["component"], []).append(score / col["max_score"] * 10)
        comps = {}
        for comp in COMPONENTS:
            ov = COMPONENT_OVERRIDES.get((code, o, comp["id"]))
            vals = comp_scores.get(comp["id"])
            if ov is not None:
                comps[comp["id"]] = {"score": ov, "source": "manual", "note": "Nhập tay"}
            else:
                comps[comp["id"]] = {"score": round(sum(vals) / len(vals), 2) if vals else None, "source": "auto", "note": ""}
        proc = [comps[k]["score"] for k in ("th", "gk", "bc") if comps[k]["score"] is not None]
        lab = next((k["class_code"] for k in CLASSES.values() if k["kind"] == "lab" and k["parent_section"] == lc["section"]
                    and k["course_id"] == lc["course_id"] and o in k["students"]), None)
        rows.append({"owner_id": o, "lab": lab, "cells": cells, "components": comps,
                     "process": round(sum(proc) / len(proc), 2) if proc else None,
                     "total": round(sum((comps[k["id"]]["score"] or 0) * k["weight"] / 100 for k in COMPONENTS), 2)
                     if all(comps[k["id"]]["score"] is not None for k in COMPONENTS) else None})
    return {"status": "SUCCESS", "manage": manage, "class_code": code, "term_id": c["term_id"], "course_id": c["course_id"],
            "weights": {k["id"]: k["weight"] for k in COMPONENTS}, "components": COMPONENTS, "assignments": cols, "rows": rows,
            "names": names_for(owners)}


@route("PUT", "/api/edu/grades")
def edu_set_component(req):
    for c in CLASSES.values():
        if c["term_id"] == req.field("term_id") and c["course_id"] == req.field("course_id"):
            COMPONENT_OVERRIDES[(c["class_code"], req.field("owner_id"), req.field("component"))] = req.field("score")
    return ok()


# ---------------------------------------------------------------- graduation, internships

GRAD_SETTINGS = {"grad_course_ids": ["CS499"], "intern_course_ids": ["CS498"],
                 "specs": [{"code": "CNPM", "name": "Công nghệ Phần mềm"}, {"code": "KHMT", "name": "Khoa học Máy tính"},
                           {"code": "HTTT", "name": "Hệ thống Thông tin"}],
                 "criteria": [{"key": "content", "label": "Nội dung", "weight": 50}, {"key": "present", "label": "Trình bày", "weight": 25},
                              {"key": "qa", "label": "Trả lời câu hỏi", "weight": 25}],
                 "council_weight": 70, "mentor_weight": 30,
                 "midterm_slots": [{"id": "001", "start_at": ahead(days=20), "end_at": ahead(days=20, hours=3), "room": "A.05.01", "capacity": 10},
                                   {"id": "002", "start_at": ahead(days=21), "end_at": ahead(days=21, hours=3), "room": "A.05.02", "capacity": 8}],
                 "reg_start": ago(days=30), "reg_end": ahead(days=20), "results_published": False}
COUNCIL = {"id": 2, "code": "CNPM01", "name": "Hội đồng CNPM 01", "spec": "CNPM", "start_at": ahead(days=60),
           "end_at": ahead(days=60, hours=4), "room": "B.02.01",
           "members": [{"owner_id": "GV0002", "role": "chair", "title": "ThS."}, {"owner_id": "GV0001", "role": "secretary", "title": "TS."},
                       {"owner_id": "GV0005", "role": "member", "title": "PGS.TS."}]}


def thesis(tid, owner, title, mentor, status, council=True, slot_id="001"):
    return {"id": tid, "owner_id": owner, "class_code": "20261_CS499_01", "spec": "CNPM", "title": title,
            "summary": "Xây dựng hệ thống " + title.lower() + " ứng dụng AI.", "mentor_id": mentor, "co_mentor_id": "",
            "mentor_status": status, "mentor_note": "", "council": {k: COUNCIL[k] for k in ("id", "code", "name", "start_at", "room", "members")} if council else None,
            "council_id": COUNCIL["id"] if council else None, "midterm_slot": slot_id, "files": [{"name": "de_cuong.pdf", "size": 230_000}],
            "mentor_score": 8.5 if status == "accepted" else None, "mentor_comment": "Sinh viên chăm chỉ." if status == "accepted" else "",
            "marks": {"GV0002": {"criteria": {"content": 8, "present": 8.5, "qa": 7.5}, "score": 8.0, "note": ""}} if council else {},
            "council_score": None, "final_score": None, "published": False, "eligibility": {"gpa": 3.21}, "updated_at": ago(days=2)}


THESES = [thesis(5, "2274802010001", "Trợ lý ảo tư vấn học vụ", "GV0001", "accepted"),
          thesis(6, "2274802010002", "Nhận dạng chữ viết tay tiếng Việt", "GV0001", "proposed", council=False, slot_id=""),
          thesis(7, "2274802010003", "Hệ thống điểm danh bằng khuôn mặt", "GV0005", "accepted"),
          thesis(8, "2274802010004", "Phân tích log máy chủ với LLM", "GV0002", "rejected", council=False, slot_id="")]


@route("GET", r"/api/edu/graduation/([^/]+)")
def edu_graduation(req, term):
    a = req.acct
    o = a["owner_id"]
    is_student = a["role"] in ("shared", "intern")
    manage = a["role"] in ("admin", "manager")
    student = None
    if is_student:
        t = next((t for t in THESES if t["owner_id"] == o), None)
        student = {"classes": [c["class_code"] for c in CLASSES.values() if c["course_id"] == "CS499" and o in c["students"]], "thesis": t}
    mentoring = [t for t in THESES if o in (t["mentor_id"], t["co_mentor_id"])]
    councils_member = []
    if any(m["owner_id"] == o for m in COUNCIL["members"]):
        councils_member.append(dict(COUNCIL, theses=[t for t in THESES if t["council_id"] == COUNCIL["id"]]))
    managed = None
    if manage:
        managed = {"classes": None, "theses": THESES,
                   "candidates": [{"owner_id": s, "class_code": "20261_CS499_01"} for s in get_class("20261_CS499_01")["students"]]
                   + [{"owner_id": "2274802010005", "class_code": "20261_CS499_01"}],
                   "councils": [dict(COUNCIL, theses=sum(1 for t in THESES if t["council_id"] == COUNCIL["id"]))]}
    ids = [t["owner_id"] for t in THESES] + [t["mentor_id"] for t in THESES] + [m["owner_id"] for m in COUNCIL["members"]] + STUDENTS_K27
    return {"status": "SUCCESS", "settings": GRAD_SETTINGS, "manage": manage, "reg_open": True, "student": student,
            "mentoring": mentoring, "councils_member": councils_member, "managed": managed, "names": names_for(ids)}


def find_thesis(tid):
    return next((t for t in THESES if t["id"] == int(tid)), None)


@route("POST", r"/api/edu/graduation/([^/]+)/thesis")
def edu_propose(req, term):
    o = req.acct["owner_id"]
    t = next((t for t in THESES if t["owner_id"] == o), None)
    if not t:
        t = thesis(max(x["id"] for x in THESES) + 1, o, req.field("title", ""), req.field("mentor_id", ""), "proposed", council=False, slot_id="")
        THESES.append(t)
    for k in ("spec", "title", "summary", "mentor_id", "co_mentor_id"):
        if k in req.json:
            t[k] = req.json[k]
    t["mentor_status"], t["updated_at"] = "proposed", iso(now())
    return ok(thesis=t)


@route("PUT", r"/api/edu/theses/(\d+)/marks")
def edu_council_mark(req, tid):
    t = find_thesis(tid)
    crit = req.field("criteria", {}) or {}
    w = {c["key"]: c["weight"] for c in GRAD_SETTINGS["criteria"]}
    vals = [(v, w.get(k, 0)) for k, v in crit.items() if v is not None]
    score = round(sum(v * ww for v, ww in vals) / (sum(ww for _, ww in vals) or 1), 2) if vals else None
    t["marks"][req.field("member_id") or req.acct["owner_id"]] = {"criteria": crit, "score": score, "note": req.field("note", "")}
    return ok(thesis=t)


@route("POST", r"/api/edu/theses/(\d+)/decision")
def edu_mentor_decision(req, tid):
    t = find_thesis(tid)
    t["mentor_status"] = "accepted" if req.field("accept") else "rejected"
    t["mentor_note"] = req.field("note", "")
    return ok(thesis=t)


@route("PUT", r"/api/edu/theses/(\d+)/mentor-score")
def edu_mentor_score(req, tid):
    t = find_thesis(tid)
    t["mentor_score"], t["mentor_comment"] = req.field("score"), req.field("comment", "")
    return ok(thesis=t)


@route("POST", r"/api/edu/theses/(\d+)/midterm")
def edu_midterm(req, tid):
    find_thesis(tid)["midterm_slot"] = req.field("slot") or ""
    return ok()


@route("PUT", r"/api/edu/graduation/([^/]+)/settings")
def edu_grad_settings(req, term):
    for k, v in req.json.items():
        if k in GRAD_SETTINGS:
            GRAD_SETTINGS[k] = v
    return ok()


@route("POST", r"/api/edu/graduation/([^/]+)/theses")
def edu_create_thesis(req, term):
    t = thesis(max(x["id"] for x in THESES) + 1, req.field("owner_id", ""), req.field("title", ""),
               req.field("mentor_id", ""), "accepted", council=False, slot_id="")
    for k in ("summary", "spec", "co_mentor_id", "midterm_slot", "mentor_note"):
        if k in req.json:
            t[k] = req.json[k] if req.json[k] is not None else ""
    THESES.append(t)
    return ok()


@route("PATCH", r"/api/edu/theses/(\d+)")
def edu_update_thesis(req, tid):
    t = find_thesis(tid)
    for k, v in req.json.items():
        if k in t and k != "council":
            t[k] = v if v is not None or k == "council_id" else ""
    t["updated_at"] = iso(now())
    return ok()


@route("DELETE", r"/api/edu/theses/(\d+)")
def edu_delete_thesis(req, tid):
    THESES[:] = [t for t in THESES if t["id"] != int(tid)]
    return ok()


def files_add(obj, req):
    obj["files"] = obj.get("files", []) + [{"name": fn, "size": len(d)} for _, fn, d in req.files]
    return ok()


def files_remove(obj, name):
    obj["files"] = [f for f in obj.get("files", []) if f["name"] != name]
    return ok()


@route("POST", r"/api/edu/theses/(\d+)/files")
def edu_thesis_files(req, tid):
    return files_add(find_thesis(tid), req)


@route("DELETE", r"/api/edu/theses/(\d+)/files/([^/]+)")
def edu_thesis_file_del(req, tid, name):
    return files_remove(find_thesis(tid), name)


@route("POST", r"/api/edu/graduation/([^/]+)/councils")
def edu_create_council(req, term):
    return ok(message="Mock: đã ghi nhận Hội đồng (danh sách Hội đồng mẫu không đổi).")


@route("PATCH", r"/api/edu/councils/(\d+)")
def edu_update_council(req, cid):
    for k in ("name", "spec", "room", "start_at", "end_at", "members"):
        if k in req.json and int(cid) == COUNCIL["id"]:
            COUNCIL[k] = req.json[k]
    return ok()


@route("DELETE", r"/api/edu/councils/(\d+)")
def edu_delete_council(req, cid):
    return ok(message="Mock: Hội đồng mẫu được giữ lại.")


PROGRAMS = [
    {"id": 3, "code": "AITECH", "name": "Xưởng AI ứng dụng", "host": "Công ty AITech", "description": "Xây dựng chatbot RAG cho doanh nghiệp.",
     "duration": "08 tuần", "cost": "Miễn phí", "url": "https://aitech.example", "mentors": ["NV0004"], "capacity": 10, "status": "open"},
    {"id": 4, "code": "DATAOPS", "name": "Xưởng Kỹ thuật dữ liệu", "host": "Phòng AI-TECH", "description": "Pipeline dữ liệu, Airflow, dbt.",
     "duration": "10 tuần", "cost": "", "url": "", "mentors": ["NV0002", "GV0001"], "capacity": 6, "status": "open"},
    {"id": 5, "code": "MOBILE", "name": "Xưởng Ứng dụng di động", "host": "Công ty MobiDev", "description": "Phát triển ứng dụng iOS/Android.",
     "duration": "08 tuần", "cost": "500.000đ", "url": "https://mobidev.example", "mentors": [], "capacity": None, "status": "closed"},
]
INTERNSHIPS = [
    {"id": 11, "owner_id": "2274802010001", "class_code": "20261_CS498_01", "program_id": 3, "program_code": "AITECH",
     "program_name": "Xưởng AI ứng dụng", "topic": "Chatbot RAG tư vấn tuyển sinh", "status": "accepted", "decision_note": "",
     "company_note": "Chăm chỉ, chủ động.", "company_confirmed": True, "files": [{"name": "bao_cao_tuan_4.pdf", "size": 300_000}],
     "score": 9.0, "feedback": "Hoàn thành tốt.", "published": True, "updated_at": ago(days=3)},
    {"id": 12, "owner_id": "2274802010002", "class_code": "20261_CS498_01", "program_id": 4, "program_code": "DATAOPS",
     "program_name": "Xưởng Kỹ thuật dữ liệu", "topic": "Pipeline dữ liệu điểm danh", "status": "applied", "decision_note": "",
     "company_note": "", "company_confirmed": False, "files": [], "score": None, "feedback": "", "published": False, "updated_at": ago(days=1)},
    {"id": 13, "owner_id": "2274802010003", "class_code": "20261_CS498_01", "program_id": 3, "program_code": "AITECH",
     "program_name": "Xưởng AI ứng dụng", "topic": "Tóm tắt văn bản pháp quy", "status": "rejected", "decision_note": "Đủ chỉ tiêu.",
     "company_note": "", "company_confirmed": False, "files": [], "score": None, "feedback": "", "published": False, "updated_at": ago(days=5)},
]


@route("GET", r"/api/edu/internships/([^/]+)")
def edu_internships(req, term):
    a = req.acct
    o = a["owner_id"]
    progs = [dict(p, accepted=sum(1 for i in INTERNSHIPS if i["program_id"] == p["id"] and i["status"] == "accepted"),
                  applied=sum(1 for i in INTERNSHIPS if i["program_id"] == p["id"] and i["status"] == "applied")) for p in PROGRAMS]
    student = None
    if a["role"] in ("shared", "intern"):
        student = {"classes": [c["class_code"] for c in CLASSES.values() if c["course_id"] == "CS498" and o in c["students"]],
                   "internships": [i for i in INTERNSHIPS if i["owner_id"] == o]}
    mentor_progs = {p["id"] for p in PROGRAMS if o in p["mentors"]}
    mentoring = [{k: v for k, v in i.items() if k not in ("score", "feedback")} for i in INTERNSHIPS if i["program_id"] in mentor_progs]
    manage = a["role"] in ("admin", "manager")
    teaches = a["key"] == "lecturer"
    managed = {"classes": None if manage else ["20261_CS498_01"], "internships": INTERNSHIPS} if (manage or teaches) else None
    ids = [i["owner_id"] for i in INTERNSHIPS] + [m for p in PROGRAMS for m in p["mentors"]]
    return {"status": "SUCCESS", "intern_course_ids": ["CS498"], "manage": manage or teaches, "programs": progs, "student": student,
            "mentoring": mentoring, "managed": managed, "names": names_for(ids)}


def find_intern(iid):
    return next((i for i in INTERNSHIPS if i["id"] == int(iid)), None)


@route("POST", r"/api/edu/internships/([^/]+)/apply")
def edu_apply(req, term):
    p = next((p for p in PROGRAMS if p["id"] == int(req.field("program_id") or 0)), PROGRAMS[0])
    INTERNSHIPS.append({"id": max(i["id"] for i in INTERNSHIPS) + 1, "owner_id": req.acct["owner_id"], "class_code": req.field("class_code"),
                        "program_id": p["id"], "program_code": p["code"], "program_name": p["name"], "topic": req.field("topic", ""),
                        "status": "applied", "decision_note": "", "company_note": "", "company_confirmed": False, "files": [],
                        "score": None, "feedback": "", "published": False, "updated_at": iso(now())})
    return ok()


@route("POST", r"/api/edu/internships/(\d+)/withdraw")
def edu_intern_withdraw(req, iid):
    find_intern(iid)["status"] = "withdrawn"
    return ok()


@route("POST", r"/api/edu/internships/(\d+)/decision")
def edu_intern_decision(req, iid):
    i = find_intern(iid)
    i["status"], i["decision_note"] = ("accepted" if req.field("accept") else "rejected"), req.field("note", "")
    return ok()


@route("PUT", r"/api/edu/internships/(\d+)/grade")
def edu_intern_grade(req, iid):
    i = find_intern(iid)
    i["score"], i["feedback"] = req.field("score"), req.field("feedback", "")
    return ok()


@route("POST", r"/api/edu/internships/(\d+)/company")
def edu_intern_company(req, iid):
    i = find_intern(iid)
    i["company_confirmed"], i["company_note"] = bool(req.field("confirmed")), req.field("note", "")
    return ok()


@route("POST", r"/api/edu/internships/(\d+)/files")
def edu_intern_files(req, iid):
    return files_add(find_intern(iid), req)


@route("DELETE", r"/api/edu/internships/(\d+)/files/([^/]+)")
def edu_intern_file_del(req, iid, name):
    return files_remove(find_intern(iid), name)


@route("POST", r"/api/edu/internships/([^/]+)/programs")
def edu_create_program(req, term):
    p = {k: req.field(k, "") for k in ("code", "name", "host", "description", "duration", "cost", "url")}
    p.update(id=max(x["id"] for x in PROGRAMS) + 1, mentors=list(req.field("mentors", []) or []),
             capacity=req.field("capacity"), status="open")
    PROGRAMS.append(p)
    return ok()


@route("PATCH", r"/api/edu/intern-programs/(\d+)")
def edu_update_program(req, pid):
    p = next((p for p in PROGRAMS if p["id"] == int(pid)), None)
    for k, v in req.json.items():
        if p and k in p:
            p[k] = v
    return ok()


@route("DELETE", r"/api/edu/intern-programs/(\d+)")
def edu_delete_program(req, pid):
    PROGRAMS[:] = [p for p in PROGRAMS if p["id"] != int(pid)]
    return ok()


@route("POST", r"/api/edu/internships/([^/]+)/publish")
def edu_intern_publish(req, term):
    n = 0
    for i in INTERNSHIPS:
        if i["class_code"] == req.field("class_code"):
            i["published"] = bool(req.field("published"))
            n += 1
    return ok(updated=n)


# ---------------------------------------------------------------- devops, archive

DEVOPS_SERVERS = [
    {"server_id": "FITLAB-02", "name": "FITLAB-02", "host": "10.10.2.12", "port": 22, "ssh_user": "lab", "gpu": True, "enabled": True,
     "capacity": 20, "active": 7, "checked_at": ago(minutes=12), "check_info": "Docker 27.1, 1× Quadro RTX 6000",
     "coder_url": "https://coder-{owner}.fitlab-02.demo.local", "jupyter_url": "https://jupyter-{owner}.fitlab-02.demo.local", "note": ""},
    {"server_id": "FITLAB-03", "name": "FITLAB-03", "host": "10.10.2.13", "port": 22, "ssh_user": "lab", "gpu": True, "enabled": True,
     "capacity": 20, "active": 3, "checked_at": ago(minutes=12), "check_info": "Docker 27.1, 1× Quadro RTX 6000",
     "coder_url": "", "jupyter_url": "", "note": "Bảo trì Chủ nhật"},
    {"server_id": "CPU-01", "name": "CPU-01", "host": "10.10.2.20", "port": 22, "ssh_user": "lab", "gpu": False, "enabled": False,
     "capacity": 40, "active": 0, "checked_at": ago(days=3), "check_info": "Không kết nối được", "coder_url": "", "jupyter_url": "", "note": ""},
]
CONTAINERS = [{"id": "c1", "owner_id": "2274802010001", "server_id": "FITLAB-02", "term_id": TERM, "course_id": "AI301", "status": "running",
               "coder_url": "https://coder-2274802010001.fitlab-02.demo.local", "jupyter_url": "https://jupyter-2274802010001.fitlab-02.demo.local",
               "ip": "10.10.2.101", "mounted": True, "created": ago(days=40), "checked_at": ago(minutes=5), "message": ""}]


@route("GET", "/api/edu/devops")
def edu_devops(req):
    a = req.acct
    o = a["owner_id"]
    mine = [c for c in CONTAINERS if c["owner_id"] == o]
    srv = [{k: s[k] for k in ("server_id", "name", "gpu", "capacity", "active")} for s in DEVOPS_SERVERS if s["enabled"]]
    options = []
    for c in CLASSES.values():
        if c["course_id"] in ("AI301", "CS101") and o in c["students"] and c["kind"] != "lab":
            options.append({"course_id": c["course_id"], "course_name": c["course_name"], "servers": ["FITLAB-02", "FITLAB-03"]})
    managed = [{"course_id": c["course_id"], "course_name": c["course_name"]} for c in CLASSES.values()
               if class_role(a, c) in ("teacher", "coteacher") and c["course_id"] in ("AI301", "CS101") and c["kind"] != "lab"]
    if a["role"] == "admin":
        managed = [{"course_id": "AI301", "course_name": COURSES["AI301"]["name"]}]
    return {"status": "SUCCESS", "admin": a["role"] == "admin", "ended": False,
            "passcode_hint": "Mật khẩu đăng nhập Coder / Jupyter là PassCode của bạn.", "servers": srv, "options": options,
            "containers": mine, "managed": managed}


@route("POST", "/api/edu/devops/build")
def edu_devops_build(req):
    c = {"id": "c" + uuid.uuid4().hex[:5], "owner_id": req.acct["owner_id"], "server_id": req.field("server_id"), "term_id": req.field("term_id"),
         "course_id": req.field("course_id"), "status": "building", "coder_url": "", "jupyter_url": "", "ip": "", "mounted": False,
         "created": iso(now()), "checked_at": iso(now()), "message": "Đang xây môi trường (mock)…"}
    CONTAINERS.append(c)

    async def done():
        await asyncio.sleep(6)
        c.update(status="running", ip="10.10.2.150", mounted=True, message="", coder_url=f"https://coder-{c['owner_id']}.demo.local",
                 jupyter_url=f"https://jupyter-{c['owner_id']}.demo.local")
    asyncio.ensure_future(done())
    return ok()


@route("POST", r"/api/edu/devops/containers/([^/]+)/refresh")
def edu_devops_refresh(req, cid):
    return ok()


@route("DELETE", r"/api/edu/devops/containers/([^/]+)")
def edu_devops_remove(req, cid):
    CONTAINERS[:] = [c for c in CONTAINERS if c["id"] != cid]
    return ok()


@route("GET", r"/api/edu/devops/course/([^/]+)/([^/]+)")
def edu_devops_course(req, term, course):
    lect = next((c for c in CLASSES.values() if c["term_id"] == term and c["course_id"] == course and c["kind"] != "lab"), None)
    studs = lect["students"] if lect else []
    return {"status": "SUCCESS", "servers": ["FITLAB-02", "FITLAB-03"], "ended": False, "warnings": [],
            "all_servers": [{k: s[k] for k in ("server_id", "gpu", "capacity", "active", "enabled")} for s in DEVOPS_SERVERS],
            "students": [{"owner_id": s, "class_code": lect["class_code"],
                          "containers": [{k: c[k] for k in ("server_id", "status", "ip", "mounted", "created", "checked_at", "message")}
                                         for c in CONTAINERS if c["owner_id"] == s and c["course_id"] == course]} for s in studs],
            "names": names_for(studs)}


@route("PUT", r"/api/edu/devops/course/([^/]+)/([^/]+)/servers")
def edu_devops_assign(req, term, course):
    return ok(servers=req.field("server_ids", []))


@route("POST", r"/api/edu/devops/course/([^/]+)/([^/]+)/build")
def edu_devops_bulk_build(req, term, course):
    return ok(started=req.field("owner_ids", []), errors=[])


@route("POST", r"/api/edu/devops/course/([^/]+)/([^/]+)/remove")
def edu_devops_bulk_remove(req, term, course):
    return ok(removed=req.field("owner_ids", []), errors=[])


@route("GET", "/api/edu/devops/servers")
def edu_devops_servers(req):
    return {"status": "SUCCESS", "script": "/opt/edu/devops/build.sh", "runner": "fake", "ssh_key_ready": True, "servers": DEVOPS_SERVERS}


@route("POST", r"/api/edu/devops/servers/([^/]+)")
def edu_devops_server_create(req, sid):
    s = {"server_id": sid, "active": 0, "checked_at": None, "check_info": ""}
    s.update({k: req.json.get(k, "") for k in ("name", "host", "port", "ssh_user", "gpu", "capacity", "coder_url",
                                               "jupyter_url", "enabled", "note")})
    DEVOPS_SERVERS.append(s)
    return ok()


@route("PATCH", r"/api/edu/devops/servers/([^/]+)")
def edu_devops_server_update(req, sid):
    for s in DEVOPS_SERVERS:
        if s["server_id"] == sid:
            s.update({k: v for k, v in req.json.items() if k != "server_id"})
    return ok()


@route("DELETE", r"/api/edu/devops/servers/([^/]+)")
def edu_devops_server_delete(req, sid):
    DEVOPS_SERVERS[:] = [s for s in DEVOPS_SERVERS if s["server_id"] != sid]
    return ok()


@route("POST", r"/api/edu/devops/servers/([^/]+)/check")
def edu_devops_check(req, sid):
    return ok(ok=True, info="SSH OK, Docker 27.1 (mock)")


@route("POST", r"/api/edu/devops/servers/([^/]+)/refresh")
def edu_devops_srv_refresh(req, sid):
    return ok(changed=0)


@route("GET", "/api/edu/devops/stale")
def edu_devops_stale(req):
    st = [{"id": "old1", "owner_id": "2174802010009", "server_id": "FITLAB-03", "term_id": "20252", "course_id": "AI301", "status": "stopped"}]
    return {"status": "SUCCESS", "containers": st, "names": names_for(["2174802010009"])}


@route("POST", "/api/edu/devops/stale/remove")
def edu_devops_stale_remove(req):
    return ok(removed=req.field("ids", []), errors=[])


@route("GET", "/api/edu/archive")
def edu_archive(req):
    return {"status": "SUCCESS", "roots": [
        {"area": "students", "path": "CS101", "course_id": "CS101", "course_name": COURSES["CS101"]["name"], "label": "Bài làm sinh viên"},
        {"area": "exams", "path": "CS101", "course_id": "CS101", "course_name": COURSES["CS101"]["name"], "label": "Đề và bài thi"},
        {"area": "students", "path": "AI301", "course_id": "AI301", "course_name": COURSES["AI301"]["name"], "label": "Bài làm sinh viên"},
        {"area": "graduation", "path": "", "course_id": "", "course_name": "", "label": "Tốt nghiệp"}]}


@route("GET", "/api/edu/archive/list")
def edu_archive_list(req):
    path = req.query.get("path", "")
    depth = path.count("/")
    if depth == 0:
        entries = [{"name": s, "dir": True, "size": 0, "mtime": ago(days=30)} for s in STUDENTS_K27[:4]]
    else:
        entries = [{"name": "bai_1.ipynb", "dir": False, "size": 45_210, "mtime": ago(days=20)},
                   {"name": "bao_cao.pdf", "dir": False, "size": 204_800, "mtime": ago(days=18)}]
    return {"status": "SUCCESS", "entries": entries}


EDU_FILE_RX = (r"/api/edu/(?:assignments/\d+/files/.+|assignments/\d+/submissions/[^/]+/files/.+|classes/[^/]+/gradebook\.csv"
               r"|exams/\d+/variants/[^/]+/files/.+|exams/\d+/attempts/[^/]+/files/.+|theses/\d+/files/.+"
               r"|graduation/[^/]+/results\.csv|internships/\d+/files/.+|archive/file)")


@route("GET", EDU_FILE_RX)
def edu_download(req):
    name = req.path.rsplit("/", 1)[-1] if not req.path.endswith("archive/file") else req.query.get("path", "file").rsplit("/", 1)[-1]
    if name.endswith(".pdf"):
        return file_resp(make_pdf("Mock AI-LMS", [name]), name, "application/pdf")
    return file_resp(f"Mock file: {name}\n".encode(), name)


# ======================================================================================================================
# Mock diagnostics
# ======================================================================================================================

@route("GET", "/__mock/unhandled", public=True)
def mock_unhandled(req):
    return {"status": "SUCCESS", "unhandled": UNHANDLED}


@route("GET", "/__mock/accounts", public=True)
def mock_accounts(req):
    return {"status": "SUCCESS", "accounts": [{"key": k, "passcode": a["passcode"], "name": a["name"], "role": a["role"]}
                                              for k, a in ACCOUNTS.items()]}


# ======================================================================================================================
# Main
# ======================================================================================================================

def banner():
    lines = ["", f"Mock AI Gateway for {ORG_NAME} ({ORG_ID}) listening on http://0.0.0.0:{PORT}",
             f"In the app, enter the AI Gateway address:  http://localhost:{PORT}", "", "  PassCode  Account   Role       Name"]
    for k, a in ACCOUNTS.items():
        lines.append(f"  {a['passcode']}    {k:<9} {a['role']:<10} {a['name']}")
    lines.append(f"  {JOIN_PASSCODE}    (join)    -          returns JOIN_REQUIRED")
    lines.append(f"  Step-up (HTTP 428) on sensitive writes: {'on (enter your own PassCode)' if STEP_UP_ENABLED else 'off'}")
    lines.append("")
    sys.stderr.write("\n".join(lines) + "\n")


async def main_async(host):
    server = await asyncio.start_server(handle_conn, host, PORT)
    asyncio.ensure_future(presence_flapper())
    banner()
    async with server:
        await server.serve_forever()


def main():
    global PORT, QUIET, STEP_UP_ENABLED
    ap = argparse.ArgumentParser(description="Mock AI Gateway for the AI Workspace client.")
    ap.add_argument("--port", type=int, default=8787)
    ap.add_argument("--host", default="0.0.0.0")
    ap.add_argument("--quiet", action="store_true", help="do not log every request")
    ap.add_argument("--no-step-up", action="store_true", help="never answer HTTP 428 (step-up PassCode)")
    args = ap.parse_args()
    PORT, QUIET, STEP_UP_ENABLED = args.port, args.quiet, not args.no_step_up
    seed_comm()
    try:
        asyncio.run(main_async(args.host))
    except KeyboardInterrupt:
        pass
    finally:
        if UNHANDLED:
            log("unhandled endpoints seen:")
            for k, n in sorted(UNHANDLED.items()):
                log(f"  {n:4}  {k}")


if __name__ == "__main__":
    main()
