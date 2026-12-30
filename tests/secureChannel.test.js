// Phần giao diện của kết nối bảo mật (services/channelState.js, auth/secureChannel.js) với bộ kết nối và AI Gateway giả. npm test
import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const GW = 'https://ai.example.vn', URL1 = 'http://127.0.0.1:5000/abc';
const store = new Map(), listeners = new Map(), calls = [];
let connector, server, seq, emit, revoked, times;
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
let state, api, channel;

beforeEach(async () => {
  vite.moduleGraph.invalidateAll();
  globalThis.window = Object.assign(new EventTarget(), { location: window.location, __TAURI_INTERNALS__: window.__TAURI_INTERNALS__ });
  times = [];
  globalThis.setInterval = (fn, ms) => (ms === 600000 ? times.push(fn) : realInterval(fn, ms));
  store.clear(); calls.length = 0; seq = 0; revoked = false;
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
  assert.deepEqual(calls.map(c => c[1]), [`${URL1}/api/x?a=1`, `${GW}/api/x?a=1`]);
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
