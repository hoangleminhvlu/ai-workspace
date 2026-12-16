// Chẩn đoán WebKit của vỏ ứng dụng Apple (CHỈ chèn vào bản chạy thử trên CI, không có trong bản phát hành).
// Kiểm tra những gì AI Workspace cần: secure context, WebCrypto ECDSA + IndexedDB (khóa thiết bị FaceID), camera API,
// gọi AI Gateway On-Clouds (https) và On-Premise (http IP nội bộ, http loopback). Kết quả hiện ở góc màn hình và gửi về
// máy CI qua REPORT_URL (nếu http bị chặn thì chỉ còn trên ảnh chụp).
(function () {
  var LAN = '__LAN_URL__', LOOP = '__LOOP_URL__', CLOUD = 'https://aigate.is-tech.vn/api/org/info';
  var out = { ua: navigator.userAgent, origin: location.origin, protocol: location.protocol };
  function to(p, ms) { return Promise.race([p, new Promise(function (_, r) { setTimeout(function () { r(new Error('timeout')); }, ms); })]); }
  function tryFetch(url, opts) {
    return to(fetch(url, opts || {}), 15000).then(function (r) { return 'OK ' + (r.type === 'opaque' ? 'opaque' : r.status); },
      function (e) { return 'FAIL ' + (e && e.message || e); });
  }
  function idbKey() {
    return new Promise(function (res) {
      if (!window.indexedDB || !(window.crypto && crypto.subtle)) return res('n/a');
      crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']).then(function (pair) {
        var req = indexedDB.open('apple-diag', 1);
        req.onupgradeneeded = function () { req.result.createObjectStore('k'); };
        req.onerror = function () { res('FAIL idb open'); };
        req.onsuccess = function () {
          try {
            var tx = req.result.transaction('k', 'readwrite');
            tx.objectStore('k').put(pair, 'p');
            tx.oncomplete = function () {
              crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, new Uint8Array([1, 2, 3]))
                .then(function (s) { res('OK sig ' + s.byteLength + 'B'); }, function (e) { res('FAIL sign ' + e); });
            };
            tx.onerror = function () { res('FAIL idb put ' + (tx.error && tx.error.name)); };
          } catch (e) { res('FAIL ' + e); }
        };
      }, function (e) { res('FAIL gen ' + e); });
    });
  }
  setTimeout(function () {
    out.secureContext = String(window.isSecureContext);
    out.subtle = String(!!(window.crypto && crypto.subtle));
    out.getUserMedia = String(!!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia));
    out.capacitor = String(!!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()));
    out.tauri = String(!!window.__TAURI_INTERNALS__);
    Promise.all([idbKey(), tryFetch(CLOUD), tryFetch(LAN + '/ping'), tryFetch(LOOP + '/ping')]).then(function (r) {
      out.deviceKey = r[0]; out.cloudHttps = r[1]; out.lanHttp = r[2]; out.loopbackHttp = r[3];
      var box = document.createElement('pre');
      box.id = 'apple-diag';
      box.style.cssText = 'position:fixed;left:4px;right:4px;bottom:4px;z-index:2147483647;margin:0;padding:6px;font:10px/1.3 Menlo,monospace;' +
        'background:rgba(0,0,0,.78);color:#7CFC9A;white-space:pre-wrap;word-break:break-all;border-radius:6px;pointer-events:none';
      box.textContent = Object.keys(out).map(function (k) { return k + ': ' + out[k]; }).join('\n');
      document.body.appendChild(box);
      var body = JSON.stringify(out);
      [LOOP, LAN].forEach(function (u) { try { fetch(u + '/report', { method: 'POST', body: body, mode: 'no-cors' }).catch(function () { /* máy chủ chẩn đoán không chạy: bỏ qua */ }); } catch { /* fetch không có: bỏ qua */ } });
    });
  }, 8000);
})();
