// The Latitude panel: the rings and the longitude lines (each on or off, and how many), their stroke width, the gradient (when it shows, and its four colours top to bottom), and the
// rotation (turn round the vertical, tilt toward you, and spin). It works through window.latitude (sketch.js) and
// keeps the address in step, so a setting can be shared: ?rings= ?latitude=off ?lon= ?longitude=off ?stroke= ?sun= ?ramp= ?turn= ?tilt= ?spin=
// (note: sketch.js has its own top-level `history`, so the browser's is window.history here)
(function () {
  const L = window.latitude, panel = document.querySelector('.panel');
  if (!panel) return;
  if (!L || document.documentElement.classList.contains('embedded')) { panel.remove(); return; }

  const DEFAULT = { rings: 16, lon: 12, latOn: true, lonOn: true, stroke: 1, sun: 'moving', ramp: ['#FF1F8F', '#FF4F6A', '#FF8E3C', '#FFD447'], turn: 0, tilt: 17, spin: 0 };
  const field = (n) => panel.querySelector('#' + n);
  const show = (n, text) => { panel.querySelector(`output[for="${n}"]`).textContent = text; };
  const deg = (v) => String(Math.round(v)).padStart(2, '0') + '°';
  const swatches = [...panel.querySelectorAll('[data-stop]')];
  const sunButtons = [...panel.querySelectorAll('[data-sun]')];
  const showButtons = [...panel.querySelectorAll('[data-show]')];
  const isOn = (part) => (part === 'lat' ? L.LINE.latOn : L.LINE.lonOn);
  const NOTE = { moving: 'WHILE IT MOVES', always: 'ALWAYS ON', off: 'WHITE' };
  // the stroke slider is even in ratio, not in size: 0.25x at the left, 1x in the middle, 4x at the right
  const strokeOf = (v) => 0.25 * Math.pow(16, v / 100);
  const sliderOf = (x) => Math.round(100 * Math.log(x / 0.25) / Math.log(16));
  const tidy = (x) => Math.round(x * 100) / 100;

  // ---- the panel shows what the sphere is doing
  function sync() {
    field('rings').max = L.MAX_RINGS;   // (48, or fewer if the graphics chip hasn't room)
    field('rings').value = L.rings;
    show('rings', String(L.rings).padStart(2, '0'));
    field('lon').value = L.LINE.lon;
    show('lon', String(L.LINE.lon).padStart(2, '0'));
    showButtons.forEach((b) => b.setAttribute('aria-pressed', String(isOn(b.dataset.show) === (b.dataset.on === '1'))));
    panel.querySelectorAll('[data-part]').forEach((r) => r.classList.toggle('dim', !isOn(r.dataset.part)));
    field('stroke').value = sliderOf(L.LINE.stroke);
    show('stroke', L.LINE.stroke.toFixed(2) + 'X');
    field('turn').value = Math.round(L.VIEW.turn);
    show('turn', deg(L.VIEW.turn));
    field('tilt').value = Math.round(L.VIEW.tilt);
    show('tilt', deg(L.VIEW.tilt));
    field('spin').value = L.VIEW.spin;
    show('spin', L.VIEW.spin ? deg(L.VIEW.spin) + '/S' : 'OFF');
    sunButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.sun === L.SUNSET.mode)));
    panel.querySelector('#sun-note').textContent = NOTE[L.SUNSET.mode];
    swatches.forEach((s, i) => { s.value = L.SUNSET.ramp[i].toLowerCase(); });
    panel.querySelector('.strip').style.background = `linear-gradient(90deg, ${L.SUNSET.ramp.join(', ')})`;
  }

  // ---- and the address keeps the setting (only what's been changed from the default)
  function share() {
    const p = new URLSearchParams(location.search);
    const put = (k, v, d) => (v === d ? p.delete(k) : p.set(k, v));
    put('rings', String(L.rings), String(DEFAULT.rings));
    put('latitude', L.LINE.latOn ? 'on' : 'off', 'on');
    put('lon', String(L.LINE.lon), String(DEFAULT.lon));
    put('longitude', L.LINE.lonOn ? 'on' : 'off', 'on');
    put('stroke', String(L.LINE.stroke), String(DEFAULT.stroke));
    put('sun', L.SUNSET.mode, DEFAULT.sun);
    put('ramp', L.SUNSET.ramp.map((h) => h.slice(1).toLowerCase()).join(','), DEFAULT.ramp.map((h) => h.slice(1).toLowerCase()).join(','));
    put('turn', String(Math.round(L.VIEW.turn)), String(DEFAULT.turn));
    put('tilt', String(Math.round(L.VIEW.tilt)), String(DEFAULT.tilt));
    put('spin', String(L.VIEW.spin), String(DEFAULT.spin));
    const q = p.toString();
    window.history.replaceState(null, '', location.pathname + (q ? '?' + q : '') + location.hash);
  }
  let shareSoon = 0;
  const shareLater = () => { clearTimeout(shareSoon); shareSoon = setTimeout(share, 200); };
  const changed = () => { sync(); shareLater(); };

  // moving a count switches its lines back on
  field('rings').addEventListener('input', (e) => { L.setRings(+e.target.value); L.setShow({ lat: true }); changed(); });
  field('lon').addEventListener('input', (e) => { L.setLongitude(+e.target.value); L.setShow({ lon: true }); changed(); });
  showButtons.forEach((b) => b.addEventListener('click', () => { L.setShow({ [b.dataset.show]: b.dataset.on === '1' }); changed(); }));
  field('stroke').addEventListener('input', (e) => {
    const v = +e.target.value;
    L.setStroke(Math.abs(v - 50) <= 1 ? 1 : tidy(strokeOf(v)));   // it clicks onto 1x in the middle
    changed();
  });
  field('turn').addEventListener('input', (e) => { L.setView({ turn: +e.target.value }); changed(); });
  field('tilt').addEventListener('input', (e) => { L.setView({ tilt: +e.target.value }); changed(); });
  field('spin').addEventListener('input', (e) => { L.setView({ spin: +e.target.value }); changed(); });
  sunButtons.forEach((b) => b.addEventListener('click', () => { L.setSun(b.dataset.sun); changed(); }));
  swatches.forEach((s, i) => s.addEventListener('input', () => {
    const ramp = L.SUNSET.ramp.slice();
    ramp[i] = s.value.toUpperCase();
    L.setRamp(ramp);
    changed();
  }));
  panel.querySelector('.reset').addEventListener('click', () => {
    L.setRings(DEFAULT.rings);
    L.setLongitude(DEFAULT.lon);
    L.setShow({ lat: DEFAULT.latOn, lon: DEFAULT.lonOn });
    L.setStroke(DEFAULT.stroke);
    L.setView({ turn: DEFAULT.turn, tilt: DEFAULT.tilt, spin: DEFAULT.spin });
    L.setRamp(DEFAULT.ramp);
    L.setSun(DEFAULT.sun);
    changed();
  });

  // open and shut (shut to start with on a phone, where it would cover the sphere)
  const head = panel.querySelector('.panel-head');
  const setOpen = (open) => { panel.classList.toggle('closed', !open); head.setAttribute('aria-expanded', String(open)); };
  head.addEventListener('click', () => setOpen(panel.classList.contains('closed')));
  if (matchMedia('(max-width: 720px)').matches) setOpen(false);

  // while it spins, the rotation slider turns with it
  (function follow() {
    if (L.VIEW.spin && !panel.classList.contains('closed')) {
      field('turn').value = Math.round(L.VIEW.turn);
      show('turn', deg(L.VIEW.turn));
    }
    requestAnimationFrame(follow);
  })();

  sync();
  addEventListener('load', () => setTimeout(sync, 0));   // once the sketch has checked the chip
})();
