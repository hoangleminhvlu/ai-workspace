// Tour chụp màn hình sau đăng nhập (CHỈ chèn vào bản chạy thử trên CI, không có trong bản phát hành).
// Khi kịch bản CI "arm" AI Gateway giả lập (mock_gateway.py), tour ghi một phiên MẪU (người dùng mẫu, mã truy cập giả) vào
// localStorage, tải lại, rồi lần lượt mở các trang: điện thoại (< 768px) xem giao diện gọn; iPad / macOS xem giao diện đầy
// đủ rồi bật "Giao diện gọn". Mỗi trang chờ kịch bản chụp xong (/tour/go) mới sang trang sau.
(function () {
  var GW = '__GATEWAY__';
  var SEEDED = 'ci_tour_seeded';
  function get(path) {
    return fetch(GW + path, { cache: 'no-store' }).then(function (r) { return r.json(); });
  }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function waitFor(test, ms) {
    var until = Date.now() + (ms || 120000);
    function loop() {
      return get('/tour/state').then(test, function () { return false; }).then(function (ok) {
        if (ok) return ok;
        if (Date.now() > until) throw new Error('tour timeout');
        return sleep(1000).then(loop);
      });
    }
    return loop();
  }
  function go(path) {
    window.history.pushState({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate', { state: {} }));
  }
  function setCompact(on) {
    try { if (on) localStorage.setItem('tara_compact_ui', 'on'); else localStorage.removeItem('tara_compact_ui'); } catch (e) { /* bỏ qua */ }
    window.dispatchEvent(new Event('tara:compact'));
  }
  function seed() {
    localStorage.setItem('tara_gateway', GW);
    localStorage.setItem('tara_token', 'ci-demo');
    localStorage.setItem('tara_user', JSON.stringify({ userId: '1001', ownerId: 'NV001', userName: 'Nguyễn Văn An', userRole: 'admin', userOrg: 'Tổ chức mẫu' }));
    localStorage.setItem('tara_theme', 'light');
    localStorage.setItem(SEEDED, '1');
  }

  waitFor(function (s) { return s && s.armed; }, 30 * 60 * 1000).then(function () {
    if (localStorage.getItem(SEEDED) !== '1') { seed(); window.location.replace('/'); return; }
    var narrow = window.matchMedia('(max-width: 767.98px)').matches;
    return get('/api/edu/info').then(function (e) { return Boolean(e && e.enabled); }, function () { return false; }).then(function (edu) {
      var steps = narrow ? [
        ['ai', '/'], ['lookup-history', '/history'], ['lookup-data', '/data'], edu && ['edu', '/edu'],
        ['me', '/identity?tab=me'], ['comm', '/comm'], ['admin-page', '/knowledge'],
      ] : [
        ['full-ai', '/', false], ['full-identity', '/identity?tab=users', false], edu && ['full-edu', '/edu', false],
        ['compact-ai', '/', true], ['compact-me', '/identity?tab=me', true],
      ];
      steps = steps.filter(Boolean);
      var i = 0;
      function next() {
        if (i >= steps.length) {   // chờ kịch bản chụp xong trang cuối rồi mới báo xong
          return waitFor(function (s) { return s.go >= i; }).then(function () { setCompact(false); return get('/tour/done'); });
        }
        var step = steps[i];
        return waitFor(function (s) { return s.go >= i; }).then(function () {
          if (step.length > 2) setCompact(step[2]);
          go(step[1]);
          return sleep(6000);
        }).then(function () {
          var diag = document.getElementById('apple-diag');
          if (diag) diag.remove();
          return get('/tour/ready?i=' + i + '&name=' + encodeURIComponent(step[0]));
        }).then(function () { i += 1; return next(); });
      }
      return sleep(9000).then(next);   // chờ diag.js (8 giây) để gỡ khung chẩn đoán trước khi chụp
    });
  }).catch(function (e) { try { console.log('[tour]', e); } catch (x) { /* bỏ qua */ } });
})();
