/* Correm installable app: registers /sw.js and shows "New version available — Reload" (Common UI). No dependencies. */
(function () {
  if (!('serviceWorker' in navigator) || window.top !== window.self) return;
  if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') { if (!/[?&]pwa=1/.test(location.search)) return; }
  var reloading = false, applied = false;
  function banner(reg) {
    if (document.getElementById('correm-update-banner')) return;
    var b = document.createElement('div'); b.id = 'correm-update-banner'; b.setAttribute('role', 'status');
    b.style.cssText = 'position:fixed;left:50%;bottom:20px;transform:translateX(-50%);z-index:2147483000;display:flex;align-items:center;gap:14px;padding:10px 12px 10px 16px;border-radius:12px;background:#283568;color:#fff;font:500 14px/1.3 Inter,Segoe UI,system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.25);max-width:calc(100vw - 32px)';
    var t = document.createElement('span'); t.textContent = 'A new version of LOS is available.';
    var r = document.createElement('button'); r.type = 'button'; r.textContent = 'Reload';
    r.style.cssText = 'border:0;border-radius:8px;padding:7px 14px;background:#F7B235;color:#1b1c1e;font:600 13px Inter,Segoe UI,system-ui,sans-serif;cursor:pointer';
    var x = document.createElement('button'); x.type = 'button'; x.setAttribute('aria-label', 'Later'); x.textContent = '\u00d7';
    x.style.cssText = 'border:0;background:transparent;color:#fff;opacity:.7;font-size:18px;cursor:pointer;padding:0 4px';
    r.onclick = function () { applied = true; if (reg.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' }); else location.reload(); };
    x.onclick = function () { b.remove(); };
    b.appendChild(t); b.appendChild(r); b.appendChild(x); document.body.appendChild(b);
  }
  function watch(reg) {
    if (reg.waiting && navigator.serviceWorker.controller) banner(reg);
    reg.addEventListener('updatefound', function () {
      var w = reg.installing; if (!w) return;
      w.addEventListener('statechange', function () { if (w.state === 'installed' && navigator.serviceWorker.controller) banner(reg); });
    });
    setInterval(function () { reg.update().catch(function () {}); }, 30 * 60 * 1000);
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') reg.update().catch(function () {}); });
  }
  navigator.serviceWorker.addEventListener('controllerchange', function () { if (applied && !reloading) { reloading = true; location.reload(); } });
  window.addEventListener('load', function () { navigator.serviceWorker.register('/sw.js', { scope: '/' }).then(watch).catch(function () {}); });
})();
