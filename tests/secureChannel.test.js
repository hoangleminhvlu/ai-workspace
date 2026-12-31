// Phần giao diện của kết nối bảo mật (services/channelState.js, auth/secureChannel.js) với bộ kết nối và AI Gateway giả. npm test
import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const GW = 'https://ai.example.vn', URL1 = 'http://127.0.0.1:5000/abc';
const store = new Map(), listeners = new Map(), calls = [];
let connector, server, seq, emit, revoked, times, policy;
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers });

Object.assign(globalThis, {
  localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
  sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  CustomEvent: class extends Event { constructor(type, o) { super(type); this.detail = o?.detail; } },
});
Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Windows NT 10.0' }, configurable: true });
globalThis.window = Object.assign(new EventTarget(), {
  location: { protocol: 'http:', hostname: 'tauri.localhost', port: '', origin: 'http://tauri.localhost', pathname: '/' },
  __TAURI_INTERNALS__: {
    transformCallback: (fn) => { const id = listeners.size + 1; listeners.set(id, fn); return id; },
    invoke: async (cmd, args) => {
      if (cmd === 'plugin:event|listen') { emit = payload => listeners.get(args.handler)({ payload }); return 1; }
      calls.push([cmd, args]);
      return connector(cmd, args);
    },
  },
});
globalThis.document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
globalThis.fetch = async (url, init) => { calls.push(['fetch', String(url)]); return server(String(url), init); };
// IndexedDB tối thiểu cho khóa thiết bị
const keys = new Map();
const later = (r, name) => { queueMicrotask(() => r[name]?.()); return r; };
globalThis.indexedDB = { open: () => later({ result: { close() {}, transaction: () => {
  const tx = { objectStore: () => ({ get: id => later({ result: keys.get(id) }, 'onsuccess'), add: (v, id) => keys.set(id, v) }) };
  return later(tx, 'oncomplete');
} } }, 'onsuccess') };

const realInterval = globalThis.setInterval;
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
after(() => vite.close());
const wait = (ms = 30) => new Promise(r => setTimeout(r, ms));
// Máy bận thì nạp mã chậm: chờ tới khi đúng, không chờ một khoảng cố định
const until = async (ok) => { for (let i = 0; i < 500 && !ok(); i++) await wait(20); assert.ok(ok(), ok.toString()); };
const status = (o = {}) => ({ seq: ++seq, gateway: GW, url: URL1, up: true, stage: 'work', contact_point: 'cp1', user: '1', renew: false, error: '', ...o });
const login = (id) => { store.set('tara_token', `t${id}`); store.set('tara_user', JSON.stringify({ userId: String(id) })); window.dispatchEvent(new Event('tara:auth')); };
const count = (cmd) => calls.filter(c => c[0] === cmd).length;
const sent = (part) => calls.filter(c => c[0] === 'fetch' && c[1].includes(part)).map(c => c[1]);
let state, api, channel;

beforeEach(async () => {
  vite.moduleGraph.invalidateAll();
  globalThis.window = Object.assign(new EventTarget(), { location: window.location, __TAURI_INTERNALS__: window.__TAURI_INTERNALS__ });
  times = [];
  globalThis.setInterval = (fn, ms) => (ms === 600000 ? times.push(fn) : realInterval(fn, ms));
  store.clear(); calls.length = 0; seq = 0; revoked = false; policy = null;
  store.set('tara_gateway', GW);
  let saved = '1';
  connector = (cmd, args) => {
    if (cmd === 'channel_start') return status({ user: saved });
    if (cmd === 'channel_key') return { channel_key: 'k', channel_id: 'c' };
    if (cmd === 'channel_sign') return 's';
    if (cmd === 'channel_save') { saved = args.user; emit(status({ user: saved })); }
    return null;
  };
  server = (url) => {
    if (revoked && url.startsWith(URL1)) return json({ code: 'CHANNEL_REVOKED', message: 'thu hồi' }, 403);
    if (url.endsWith('/api/org/info')) return json({ status: 'SUCCESS', org_id: 'A', features: { secure_channel: true } });
    if (url.endsWith('/api/gateway/policy')) return policy ? json(policy) : json({ detail: 'Not Found' }, 404);
    if (url.endsWith('/challenge')) return json({ nonce: 'n', org_id: 'A', user_id: JSON.parse(store.get('tara_user')).userId });
    if (url.endsWith('/certificate')) return json({ status: 'SUCCESS' });
    return json({});
  };
  state = await vite.ssrLoadModule('/src/services/channelState.js');
  api = await vite.ssrLoadModule('/src/services/api.js');
  channel = await vite.ssrLoadModule('/src/auth/secureChannel.js');
});

test('kết quả lệnh tới sau sự kiện mới hơn: không ghi đè', async () => {
  connector = (cmd) => { if (cmd !== 'channel_start') return null; const old = status({ up: false, stage: null }); emit(status()); return old; };
  await state.startChannel(GW);
  await until(() => api.getGatewayConfig().httpUrl === URL1);
  assert.equal(state.channelStatus().up, true);
  assert.equal(api.getGatewayConfig().httpUrl, URL1);
});

test('chứng thư sắp hết hạn mà không có sự kiện: lượt kiểm định kỳ vẫn gia hạn', async () => {
  store.set('tara_token', 't1'); store.set('tara_user', '{"userId":"1"}');
  let old = false;
  const base = connector;
  connector = (cmd, args) => { if (cmd === 'channel_save') old = false; return cmd === 'channel_start' ? status({ renew: old }) : base(cmd, args); };
  await channel.initSecureChannel(); await wait();
  assert.equal(count('channel_save'), 0);
  old = true;
  times[0](); await until(() => count('channel_save') > 0); await wait();
  assert.equal(count('channel_save'), 1);
});

test('người khác đăng nhập trên cùng máy: đi HTTPS thẳng tới khi có chứng thư của chính mình', async () => {
  store.set('tara_token', 't1'); store.set('tara_user', '{"userId":"1"}');
  await channel.initSecureChannel(); await until(() => api.getGatewayConfig().httpUrl === URL1);
  login(2);
  assert.equal(api.getGatewayConfig().httpUrl, GW);
  await until(() => count('channel_save') && api.getGatewayConfig().httpUrl === URL1);
  assert.equal(calls.find(c => c[0] === 'channel_save')[1].user, '2');
  assert.equal(api.getGatewayConfig().httpUrl, URL1);
});

test('đăng nhập khi lượt kiểm của người trước chưa xong: vẫn xin chứng thư cho người mới', async () => {
  store.set('tara_token', 't1'); store.set('tara_user', '{"userId":"1"}');
  const base = server;
  let release;
  const gate = new Promise(r => { release = r; });
  server = async (url) => { if (url === `${GW}/api/org/info`) await gate; return base(url); };
  connector = ((prev) => (cmd, args) => (cmd === 'channel_start' && !count('channel_save') ? status({ up: false, stage: null, error: 'x' }) : prev(cmd, args)))(connector);
  await channel.initSecureChannel(); await wait();
  login(2); await wait();
  release();
  await until(() => calls.some(c => c[0] === 'channel_save' && c[1].user === '2'));
});

test('Contact Point từ chối: không chờ hết 4 giây, xin chứng thư mới ngay', async () => {
  store.set('tara_token', 't1'); store.set('tara_user', '{"userId":"1"}');
  let fixed = false;
  const base = connector;
  connector = (cmd, args) => {
    if (cmd === 'channel_save') { fixed = true; emit(status()); return null; }
    return cmd === 'channel_start' ? status(fixed ? {} : { up: false, stage: null, renew: true, error: 'từ chối' }) : base(cmd, args);
  };
  const begin = Date.now();
  await channel.initSecureChannel();
  assert.ok(Date.now() - begin < 3000);
  await until(() => api.getGatewayConfig().httpUrl === URL1);
  assert.equal(count('channel_save'), 1);
  assert.equal(api.getGatewayConfig().httpUrl, URL1);
});

test('đang dùng mà kênh cần chứng thư mới: xin ngay, không xin dồn dập', async () => {
  store.set('tara_token', 't1'); store.set('tara_user', '{"userId":"1"}');
  let renew = false;
  const base = connector;
  connector = (cmd, args) => (cmd === 'channel_start' ? status({ renew }) : cmd === 'channel_save' ? null : base(cmd, args));
  await channel.initSecureChannel(); await wait();
  renew = true;
  for (let i = 0; i < 3; i++) { emit(status({ stage: 'login', renew: true })); await wait(); emit(status({ renew: false })); await wait(); }
  await until(() => count('channel_save') > 0); await wait();
  assert.equal(count('channel_save'), 1);
});

test('khóa bị thu hồi lúc ứng dụng tắt: lần gọi thử đầu tiên bỏ khóa cũ', async () => {
  revoked = true;
  await state.startChannel(GW, 4000); await until(() => count('channel_forget') > 0);
  assert.equal(count('channel_forget'), 1);
  assert.equal(api.getGatewayConfig().httpUrl, GW);
});

test('kênh đứt: gửi lại qua HTTPS đúng một lần', async () => {
  await state.startChannel(GW, 4000);
  const base = server;
  server = (url) => (url.startsWith(URL1) ? json({}, 502, { 'X-Sgw-Local': 'down' }) : base(url));
  calls.length = 0;
  const r = await api.gatewayFetch(`${URL1}/api/x?a=1`, { method: 'POST', body: '{}' });
  assert.equal(r.status, 200);
  assert.deepEqual(sent('/api/x'), [`${URL1}/api/x?a=1`, `${GW}/api/x?a=1`]);
  assert.equal(api.getGatewayConfig().wsUrl, 'wss://ai.example.vn');   // /ws/auth mở ngay sau đó không có đường lùi: phải đi HTTPS
  await state.stopChannel();
});

test('chỉ mở bộ kết nối trong ứng dụng Windows, Linux, Android', () => {
  const agent = navigator.userAgent, tauri = window.__TAURI_INTERNALS__;
  const supported = (userAgent) => { Object.defineProperty(globalThis, 'navigator', { value: { userAgent }, configurable: true }); return state.channelSupported(); };
  assert.equal(supported('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15'), true);
  assert.equal(supported('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'), false);
  delete window.__TAURI_INTERNALS__;
  const android = 'Mozilla/5.0 (Linux; Android 16; Pixel 9)';
  assert.equal(supported(android), false);              // trình duyệt trên điện thoại
  window.Capacitor = { getPlatform: () => 'android', isPluginAvailable: () => false };
  assert.equal(supported(android), false);              // ứng dụng bản cũ chưa có plugin
  window.Capacitor.isPluginAvailable = (name) => name === 'SecureChannel';
  assert.equal(supported(android), true);
  window.Capacitor.getPlatform = () => 'ios';
  assert.equal(supported('iPhone'), false);
  delete window.Capacitor;
  window.__TAURI_INTERNALS__ = tauri;
  supported(agent);
});

test('kho khóa đang chờ mật khẩu: màn hình mở ứng dụng không bị giữ', async () => {
  let open;
  connector = (cmd) => (cmd === 'channel_start' ? new Promise(resolve => { open = () => resolve(status()); }) : null);
  const began = Date.now();
  await state.startChannel(GW, 100);
  assert.ok(Date.now() - began < 2000);
  assert.equal(state.channelAddress(GW), '');
  open();
  await until(() => state.channelAddress(GW) === URL1);
});

// ── Chế độ Tăng cường ──
const enhanced = (admin = false) => ({
  status: 'SUCCESS', mode: 'enhanced', door_order: ['login', 'integration', 'admin'], access: { admin },
  doors: {
    login: [{ methods: ['*'], path: '^/api/auth/(login|me)$' }], integration: [{ methods: ['*'], path: '^/api/mcp$' }],
    admin: [{ methods: ['POST', 'PUT', 'PATCH', 'DELETE'], path: '^/api/identity/(?!step-up$|me/)' }, { methods: ['GET'], path: '^/api/identity/users/export\\.csv$' }],
  },
});
const POST = { method: 'POST', body: '{"key":"x"}' };
const down = (url) => url.startsWith(URL1);
const cut = () => { const base = server; server = (url) => (down(url) ? json({}, 502, { 'X-Sgw-Local': 'down' }) : base(url)); };

test('Tăng cường, kênh đứt: thao tác quản trị dừng, việc khác vẫn đi HTTPS', async () => {
  policy = enhanced();
  await state.startChannel(GW, 4000);
  assert.equal((await api.gatewayFetch(`${api.getGatewayConfig().httpUrl}/api/identity/users`, POST)).status, 200);     // còn kênh
  assert.deepEqual(sent('/api/identity/users'), [`${URL1}/api/identity/users`]);
  cut(); calls.length = 0;
  const r = await api.gatewayFetch(`${URL1}/api/identity/users`, POST);
  assert.equal(r.status, 403);
  assert.equal((await r.json()).detail.code, 'CHANNEL_REQUIRED');
  assert.equal(api.getGatewayConfig().httpUrl, GW);                         // từ đây giao diện gọi thẳng địa chỉ HTTPS
  assert.equal((await api.gatewayFetch(`${GW}/api/identity/users`, POST)).status, 403);
  assert.equal((await api.gatewayFetch(`${GW}/api/identity/users/export.csv?a=1`)).status, 403);
  assert.equal((await api.gatewayFetch(`${GW}/api/x/../identity/%75sers`, POST)).status, 403);
  assert.deepEqual(sent('/api/identity/').filter(u => !down(u)), []);       // chưa có gì đi qua HTTPS
  for (const [path, init] of [['/api/chat/x', POST], ['/api/identity/users', undefined], ['/api/identity/step-up', POST], ['/api/auth/login', POST]]) {
    assert.equal((await api.gatewayFetch(`${GW}${path}`, init)).status, 200, path);
  }
  await state.stopChannel();
});

test('Tăng cường: lỗi hiện đúng lời giải thích trên giao diện', async () => {
  policy = enhanced();
  const r = await api.identityAPI.changeRoles('2', ['admin']);
  assert.equal(r.status, 'FAIL');
  assert.equal(r.httpStatus, 403);
  assert.match(r.detail, /^Chưa gửi thao tác/);
  assert.deepEqual(sent('/api/identity/'), []);
});

test('Tăng cường, máy ở mạng nội bộ: quản trị qua HTTPS được; rời mạng thì dừng ngay', async () => {
  policy = enhanced(true);
  assert.equal((await api.gatewayFetch(`${GW}/api/identity/users`, POST)).status, 200);
  policy = enhanced(false);
  assert.equal((await api.gatewayFetch(`${GW}/api/identity/users`, POST)).status, 403);
  policy = { ...enhanced(), mode: 'parallel' };                             // Tổ chức trở về Song song
  assert.equal((await api.gatewayFetch(`${GW}/api/identity/users`, POST)).status, 200);
  assert.equal(store.has('tara_gateway_mode'), false);
});

test('Tăng cường: không hỏi lại được chế độ thì vẫn giữ, kể cả sau khi mở lại ứng dụng', async () => {
  policy = enhanced(true);
  await api.gatewayFetch(`${GW}/api/identity/users`, POST);
  assert.ok(!store.get('tara_gateway_mode').includes('access'));
  const base = server;
  server = (url) => { if (url.endsWith('/api/gateway/policy')) throw new TypeError('mạng'); return base(url); };
  vite.moduleGraph.invalidateAll();
  const again = await vite.ssrLoadModule('/src/services/api.js');
  calls.length = 0;
  assert.equal((await again.gatewayFetch(`${GW}/api/identity/users`, POST)).status, 403);
  assert.equal((await again.gatewayFetch(`${GW}/api/identity/users/export.csv`)).status, 403);
  assert.equal((await again.gatewayFetch(`${GW}/api/chat/x`, POST)).status, 200);
  assert.deepEqual(sent('/api/identity/'), []);
});

test('AI Platform cũ không có danh sách cửa: như trước, chỉ hỏi một lần', async () => {
  for (let i = 0; i < 3; i++) assert.equal((await api.gatewayFetch(`${GW}/api/identity/users`, POST)).status, 200);
  assert.equal(sent('/api/gateway/policy').length, 1);
  assert.equal((await api.gatewayFetch('https://khac.example.vn/api/identity/users', POST)).status, 200);
});

// ── Chế độ Đóng ──
const SHUT = { status: 'ERROR', code: 'CHANNEL_ONLY', detail: { code: 'CHANNEL_ONLY', message: 'đóng' }, message: 'đóng', org_id: 'A' };
const shut = () => { const base = server; server = (url, init) => (url.startsWith(`${GW}/`) ? json(SHUT, 403) : base(url, init)); };
const outside = () => calls.filter(c => c[0] === 'fetch' && c[1].startsWith(GW) && !c[1].endsWith('/api/gateway/policy')).map(c => c[1]);

test('Đóng, chưa có kênh: PassCode không rời máy, lý do chỉ cách dùng tệp mời', async () => {
  shut();
  const r = await api.gatewayFetch(`${GW}/api/auth/login`, { method: 'POST', body: '{"passcode":"123456"}' });
  assert.equal(r.status, 403);
  assert.equal((await r.json()).code, 'CHANNEL_ONLY');
  assert.deepEqual(outside(), []);
  const org = await api.default.getOrgInfo();
  assert.equal(org.status, 'FAIL');
  assert.match(org.detail, /chỉ nhận kết nối bảo mật|đóng/);
  assert.equal(sent('/api/gateway/policy').length, 1);        // không hỏi lại dồn dập
});

test('Đóng: vừa đăng nhập, việc đầu tiên chờ chứng thư rồi đi qua kênh', async () => {
  shut();
  let stage = 'login';
  connector = ((base) => (cmd, args) => {
    if (cmd === 'channel_start') return status({ stage, user: stage === 'work' ? '1' : '', renew: stage !== 'work' });
    if (cmd === 'channel_save') { setTimeout(() => { stage = 'work'; emit(status({ user: '1' })); }, 200); return null; }
    return base(cmd, args);
  })(connector);
  await channel.initSecureChannel();
  await until(() => api.getGatewayConfig().httpUrl === URL1);          // trang Đăng nhập đã đi qua kênh
  login(1);
  assert.equal(api.getGatewayConfig().httpUrl, GW);
  const r = await api.gatewayFetch(`${GW}/api/identity/users`, POST);
  assert.equal(r.status, 200);
  assert.deepEqual(sent('/api/identity/users'), [`${URL1}/api/identity/users`]);
  assert.equal(count('channel_save'), 1);
  assert.deepEqual(outside(), []);
});

test('Đóng: thiết bị không đủ điều kiện thì báo ngay lý do, không chờ', async () => {
  shut();
  const base = server;
  server = (url, init) => (url === `${URL1}/api/channel/certificate` ? json({ detail: { code: 'CHANNEL_INVITE_USED', message: 'x' } }, 409) : base(url, init));
  connector = ((prev) => (cmd, args) => (cmd === 'channel_start' ? status({ stage: 'login', user: '', renew: true }) : prev(cmd, args)))(connector);
  await channel.initSecureChannel(); login(1);
  const began = Date.now();
  const r = await api.gatewayFetch(`${GW}/api/identity/users`, POST);
  assert.match((await r.json()).message, /đã được dùng trên thiết bị khác/);
  assert.ok(Date.now() - began < 5000);
  assert.deepEqual(outside(), []);
});

test('Đóng, máy ở mạng nội bộ: đi HTTPS; không hỏi được chế độ sau khi mở lại thì vẫn đóng', async () => {
  policy = { status: 'SUCCESS', mode: 'closed', door_order: [], doors: {}, access: { admin: true, work: true } };
  assert.equal((await api.gatewayFetch(`${GW}/api/identity/users`, POST)).status, 200);
  assert.equal((await api.gatewayFetch(`${GW}/api/chat/x`)).status, 200);
  assert.equal(sent('/api/gateway/policy').length, 1);
  const base = server;
  server = (url) => { if (url.endsWith('/api/gateway/policy')) throw new TypeError('mạng'); return base(url); };
  vite.moduleGraph.invalidateAll();
  const again = await vite.ssrLoadModule('/src/services/api.js');
  calls.length = 0;
  assert.equal((await again.gatewayFetch(`${GW}/api/auth/login`, POST)).status, 403);
  assert.equal((await again.gatewayFetch(`${GW}/api/chat/x`)).status, 403);
  assert.deepEqual(outside(), []);
  policy = { ...enhanced(), mode: 'parallel' }; server = base;              // Tổ chức mở lại
  vite.moduleGraph.invalidateAll();
  const open = await vite.ssrLoadModule('/src/services/api.js');
  assert.equal((await open.gatewayFetch(`${GW}/api/chat/x`, POST)).status, 200);
  assert.equal(store.has('tara_gateway_mode'), false);
});

test('tệp mời: hỏi trước rồi mới lưu, sau đó nối kênh; tệp bị thu hồi thì nói rõ', async () => {
  shut();
  store.delete('tara_gateway');
  connector = (cmd) => (cmd === 'channel_invite' ? { gateway: GW, org_id: 'A', org_name: 'Tổ chức A' } : cmd === 'channel_start' ? status({ stage: 'login', user: '', renew: true }) : null);
  assert.equal((await state.openInvite('{}', false)).gateway, GW);
  await state.openInvite('{}', true);
  assert.deepEqual(calls.filter(c => c[0] === 'channel_invite').map(c => c[1].apply), [false, true]);
  api.gatewayAPI.setCandidate(GW);
  await state.startChannel(GW, 4000);
  assert.equal((await api.default.getOrgInfo()).org_id, 'A');
  assert.deepEqual(outside(), []);
  await state.stopChannel(); revoked = true;
  await state.startChannel(GW, 4000); await until(() => count('channel_forget') > 0);
  assert.equal((await api.default.getOrgInfo()).detail, 'thu hồi');
});
