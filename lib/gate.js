// Password gate for the whole Playground. Every page loads this first, in <head>.
// It is a deterrent, not real security: the site is static, so a determined
// visitor can read this file or open a demo's URL directly. Only a salted hash
// is stored here, never the password. To change the password, put the output of
//   node -e "console.log(require('crypto').createHash('sha256').update('ramp-playground:NEWPASSWORD').digest('hex'))"
// in HASH below. Changing it signs everyone out.
(function () {
  var HASH = 'f56265aaa460d4b5b0f3f89c88b20d6633a144b0d53dd5d9b28bff9922c16a8b';
  var KEY = 'playground-unlocked';
  var doc = document.documentElement;

  if (localStorage.getItem(KEY) === HASH) return;

  // The portfolio's Shaders slide (/work/shaders/) shows these demos without the password.
  try {
    if (window.parent !== window && /^\/work\/shaders\//.test(window.parent.location.pathname) &&
        /^\/playground\/(glass|rock|latitude|dollar|cursors|cells|bills|urchin)\//.test(location.pathname)) return;
  } catch (e) {}   // framed by another site: stays locked

  // Demos shown inside the front page or the Arcade stay quiet until the top page is unlocked.
  var embedded = window.top !== window;
  var style = document.createElement('style');
  style.textContent = 'html.pg-locked body{visibility:hidden!important}' +
    '#pg-gate{position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;background:#F9F8F5;color:#0C0A08;font:400 16px/1.3 "Helvetica Neue",Arial,sans-serif}' +
    '#pg-gate form{display:flex;gap:8px;width:min(340px,86vw)}' +
    '#pg-gate input[type=password]{flex:1;min-width:0;height:44px;padding:0 14px;border:2px solid #0C0A08;border-radius:0;background:#fff;font:inherit;outline:none}' +
    '#pg-gate input:focus-visible{outline:2px solid #E4F222;outline-offset:2px}' +
    '#pg-gate button{height:44px;padding:0 18px;border:0;background:#1A1919;color:#fff;font:inherit;cursor:pointer}' +
    '#pg-gate button:hover{background:#0C0A08}' +
    '#pg-gate.bad input{border-color:#c0392b;animation:pg-shake .3s}' +
    '@keyframes pg-shake{25%{transform:translateX(-6px)}75%{transform:translateX(6px)}}';
  document.head.appendChild(style);
  doc.classList.add('pg-locked');
  if (embedded) return;

  function sha256(text) {
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)).then(function (buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (b) { return b.toString(16).padStart(2, '0'); }).join('');
    });
  }

  function build() {
    var gate = document.createElement('div');
    gate.id = 'pg-gate';
    gate.innerHTML = '<form method="post" action="#" name="playground-login"><input type="text" name="username" value="playground" autocomplete="username" tabindex="-1" aria-hidden="true" style="position:absolute;left:-9999px;opacity:0"><input type="password" name="password" aria-label="Password" placeholder="Password" autocomplete="current-password" autofocus><button type="submit">Enter</button></form>';
    // The gate lives on <html>, outside <body>, so hiding the body does not hide it.
    doc.appendChild(gate);
    var input = gate.querySelector('input[type=password]');
    input.focus();
    gate.querySelector('form').addEventListener('submit', function (e) {
      e.preventDefault();
      sha256('ramp-playground:' + input.value).then(function (h) {
        if (h === HASH) {
          localStorage.setItem(KEY, HASH);
          location.reload();
        } else {
          gate.classList.remove('bad'); void gate.offsetWidth; gate.classList.add('bad');
          input.select();
        }
      });
    });
  }
  if (document.body) build(); else document.addEventListener('DOMContentLoaded', build);
})();
