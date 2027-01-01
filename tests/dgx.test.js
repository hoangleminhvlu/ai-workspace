// Bản DGX Spark: AI Gateway luôn là chính máy này; bản thường không bị ảnh hưởng. Chạy: npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'vite';
import { accessMode, pendingIssues } from '../src/dgx/accessMode.js';
import { machineLoad } from '../src/dgx/machineLoad.js';

async function loadApi(mode, answers) {
  const calls = [];
  globalThis.window = { location: new URL('tauri://localhost/'), TARA_CONFIG: { API_GATEWAY_URL: '' }, addEventListener() {}, dispatchEvent() {} };
  globalThis.localStorage = { getItem: (k) => (k === 'tara_gateway' ? 'https://khac.example.vn' : null), setItem() {}, removeItem() {} };
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    const base = String(url).replace('/api/org/info', '');
    if (!answers[base]) throw new TypeError('Failed to fetch');
    return new Response(JSON.stringify(answers[base]), { status: 200 });
  };
  const server = await createServer({ mode, configFile: false, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, ws: false, hmr: false }, optimizeDeps: { noDiscovery: true } });
  try { return { api: await server.ssrLoadModule('/src/services/api.js'), calls }; } finally { await server.close(); }
}
const ORG = { status: 'SUCCESS', org_id: 'MAU' };

test('DGX: bỏ qua AI Gateway đã ghi nhớ, không phải chọn, ưu tiên cổng 80', async () => {
  const { api } = await loadApi('dgx', { 'http://localhost': ORG, 'http://localhost:8088': ORG });
  assert.equal(api.isClientApp(), false);
  assert.equal((await api.resolveLocalGateway()).org_id, 'MAU');
  assert.deepEqual(api.getGatewayConfig(), { gateway: 'http://localhost', httpUrl: 'http://localhost', wsUrl: 'ws://localhost' });
});

test('DGX: không có AI Gateway ở cổng 80 thì nối thẳng AI Platform', async () => {
  const { api } = await loadApi('dgx', { 'http://localhost:8088': ORG });
  await api.resolveLocalGateway();
  assert.equal(api.getGatewayConfig().wsUrl, 'ws://localhost:8088');
});

test('DGX: cả hai chưa phản hồi thì báo lỗi và chỉ gọi máy này', async () => {
  const { api, calls } = await loadApi('dgx', {});
  assert.equal((await api.resolveLocalGateway()).status, 'FAIL');
  assert.deepEqual(calls.filter(u => u.endsWith('/api/org/info')), ['http://localhost/api/org/info', 'http://localhost:8088/api/org/info']);
  assert.ok(calls.every(u => new URL(u).hostname === 'localhost'), calls.join(' '));
});

test('Bản thường: vẫn dùng AI Gateway người dùng đã chọn', async () => {
  const { api } = await loadApi('production', {});
  assert.equal(api.isClientApp(), true);
  assert.equal(api.getGatewayConfig().gateway, 'https://khac.example.vn');
});

test('Tải của máy: bộ nhớ hợp nhất; thiếu số đo thì không hiện', () => {
  const load = machineLoad({ runtimes: [{}, { host: { gpus: [{ load_percent: 41.6 }], memory: { used_gb: 64, total_gb: 128, unified: true } } }] });
  assert.deepEqual([load.gpu, load.memory], [42, 50]);
  assert.match(load.memoryLabel, /hợp nhất/);
  assert.equal(load.memoryText, '64 / 128 GB');
  assert.equal(machineLoad({ runtimes: [{}] }), null);
  assert.equal(machineLoad({ runtimes: [{ host: { memory: { used_gb: 1, total_gb: 2 } } }] }).gpu, null);
});

test('Mọi bản: mạng nội bộ dùng http://, Internet bắt buộc https://', async () => {
  const { api } = await loadApi('production', {});
  const url = (text) => api.normalizeGatewayUrl(text).url;
  assert.equal(url('192.168.1.20'), 'http://192.168.1.20');          // LAN
  assert.equal(url('10.20.0.5:8080'), 'http://10.20.0.5:8080');      // WAN nội bộ
  assert.equal(url('dgx-spark'), 'http://dgx-spark');
  assert.equal(url('ai.example.vn'), 'https://ai.example.vn');
  assert.match(api.normalizeGatewayUrl('http://ai.example.vn').error, /https/);
  assert.match(api.normalizeGatewayUrl('http://203.0.113.9').error, /https/);
});

test('Trang Quản trị: chế độ truy cập và việc cần xử lý', () => {
  assert.equal(accessMode({ mode: 'closed' }).outside, 'Chỉ Secure Contact Points');
  assert.equal(accessMode(null).label, 'Song song');
  const issues = pendingIssues({
    services: [{ name: 'SMTP', state: 'warning', detail: 'a' }, { name: 'Redis', state: 'error', detail: 'b' }, { name: 'LDAP', state: 'ok' }, { name: 'MCP', state: 'disabled' }],
    warnings: [{ level: 'info', message: 'c' }, { level: 'danger', message: 'd' }],
  });
  assert.deepEqual(issues.map(i => i.text), ['b', 'd', 'a']);
  assert.deepEqual(pendingIssues(null), []);
});
