(function () {
  var THEME_KEY = 'cosmoryth.theme.v1';
  var LAMP_KEY = 'cosmoryth.lamp.v1';
  var THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
  function readStorage(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
  function writeStorage(key, value) { try { localStorage.setItem(key, value); } catch (e) {} }
  function removeStorage(key) { try { localStorage.removeItem(key); } catch (e) {} }
  function closest(e, selector) { return e.target && e.target.closest ? e.target.closest(selector) : null; }
  function storedTheme() {
    var v = readStorage(THEME_KEY);
    return (v === 'light' || v === 'dark') ? v : null;
  }
  function lampPref() {
    var raw = readStorage(LAMP_KEY);
    if (!raw) return false;
    try {
      var o = JSON.parse(raw);
      if (o && typeof o.until === 'number' && Date.now() < o.until) return true;
    } catch (e) {}
    removeStorage(LAMP_KEY);
    return false;
  }
  function systemLight() { return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches); }
  function isLit() { return document.body.classList.contains('lamp-on'); }
  function isLight() {
    if (lampPref()) return true;
    var st = storedTheme();
    if (st) return st === 'light';
    return systemLight();
  }
  function syncUI() {
    var light = isLit();
    var next = light ? 'dark' : 'light';
    document.querySelectorAll('[data-theme-toggle]').forEach(function (b) {
      b.setAttribute('aria-label', 'Switch to ' + next + ' mode');
      b.setAttribute('title', 'Switch to ' + next + ' mode');
    });
    var cord = document.querySelector('.cord-handle');
    if (cord) cord.setAttribute('aria-pressed', String(light));
    var subtitle = document.querySelector('.lamp-subtitle');
    if (subtitle) {
      subtitle.textContent = light
        ? (subtitle.getAttribute('data-on') || 'Lamp lit. Sign in to continue.')
        : (subtitle.getAttribute('data-off') || 'Pull the cord to light the portal');
    }
  }
  function syncKeepLit() {
    var cb = document.querySelector('[data-keep-lit]');
    if (cb) cb.checked = lampPref();
  }
  function setTheme(next, persist) {
    var light = next === 'light';
    document.body.classList.toggle('lamp-on', light);
    document.documentElement.dataset.theme = light ? 'light' : 'dark';
    if (persist !== false) writeStorage(THEME_KEY, light ? 'light' : 'dark');
    syncUI();
  }
  function turnOff() {
    setTheme('dark');
    removeStorage(LAMP_KEY);
    syncKeepLit();
  }
  function toggle() {
    if (isLit()) turnOff();
    else setTheme('light');
  }
  setTheme(isLight() ? 'light' : 'dark', false);
  syncKeepLit();

  document.addEventListener('click', function (e) {
    if (closest(e, '[data-theme-toggle]')) { e.preventDefault(); toggle(); return; }
    if (closest(e, '[data-turn-off-lamp]')) {
      e.preventDefault();
      turnOff();
      return;
    }
    var eye = closest(e, '[data-eye]');
    if (!eye) return;
    var wrap = eye.closest('.input-wrap');
    var input = wrap ? wrap.querySelector('input') : null;
    if (!input) return;
    if (input.type === 'password') { input.type = 'text'; eye.setAttribute('aria-label', 'Hide password'); }
    else { input.type = 'password'; eye.setAttribute('aria-label', 'Show password'); }
  });

  var cord = document.querySelector('.cord-handle');
  if (cord) {
    var startY = null, dragged = false, dragToggled = false;
    cord.addEventListener('pointerdown', function (e) {
      startY = e.clientY;
      dragged = false;
      dragToggled = false;
      try { cord.setPointerCapture(e.pointerId); } catch (ex) {}
    });
    cord.addEventListener('pointermove', function (e) {
      if (startY === null) return;
      var dy = e.clientY - startY;
      if (dy > 4) { dragged = true; cord.style.transform = 'translateY(' + Math.min(dy, 14) + 'px)'; }
    });
    cord.addEventListener('pointerup', function (e) {
      if (startY === null) return;
      var dy = e.clientY - startY;
      cord.style.transform = '';
      if (dragged && dy > 8) { toggle(); dragToggled = true; }
      startY = null;
    });
    function reducedMotion() { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }
    cord.addEventListener('click', function (e) {
      if (dragToggled) { dragToggled = false; return; }
      if (dragged) { dragged = false; return; }
      if (reducedMotion()) { toggle(); return; }
      cord.classList.add('pulling');
      setTimeout(function () { cord.classList.remove('pulling'); toggle(); }, 140);
    });
  }

  document.addEventListener('focusin', function (e) {
    var t = e.target;
    if (!t || (t.tagName !== 'INPUT' && t.tagName !== 'TEXTAREA' && t.tagName !== 'SELECT')) return;
    if (t.tagName === 'INPUT' && (t.type === 'checkbox' || t.type === 'radio')) return;
    if (!isLit()) setTheme('light');
  });

  document.addEventListener('change', function (e) {
    var t = e.target;
    if (t && t.getAttribute && t.getAttribute('data-keep-lit') !== null) {
      if (t.checked) {
        writeStorage(LAMP_KEY, JSON.stringify({ until: Date.now() + THIRTY_DAYS_MS }));
        setTheme('light', false);
      } else {
        removeStorage(LAMP_KEY);
      }
      syncKeepLit();
    }
  });

  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form || !form.querySelector) return;
    var btn = form.querySelector('[data-submit]');
    if (!btn) return;
    btn.disabled = true;
    btn.setAttribute('aria-busy', 'true');
    var sp = btn.querySelector('.spinner');
    if (sp) sp.hidden = false;
  });
})();