{
  const $ = id => document.getElementById(id);
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const ICON = {
    public: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="7" cy="4" r="2.4"/><path d="M4 8h6v7H9v7H5v-7H4z"/><circle cx="17" cy="4" r="2.4"/><path d="M15 8h4l2.5 8H19v6h-4v-6h-2.5z"/></svg>',
    bar: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M4 7a3 3 0 0 1 4-3 4 4 0 0 1 7 0 3 3 0 0 1 2 4h2a3 3 0 0 1 3 3v4a3 3 0 0 1-3 3h-2v3H5V9a2 2 0 0 1-1-2zm13 4v4h2v-4z"/></svg>'
  };
  const metric = !/-(US|LR|MM|GB)$/i.test(navigator.language);
  const far = m => metric ? (m < 950 ? Math.max(10, Math.round(m / 10) * 10) + ' m' : (m / 1000).toFixed(1) + ' km')
    : (m < 160 ? Math.max(10, Math.round(m * 3.281 / 10) * 10) + ' ft' : (m / 1609).toFixed(1) + ' mi');
  const walk = m => Math.max(1, Math.round(m * 1.3 / 80)) + ' min'; // streets run about 1.3x the straight line
  const time = m => m > 6000 ? far(m) : walk(m) + ' walk';
  const ios = /iPhone|iPad|Mac/.test(navigator.userAgent);
  const demo = window.demoSource;

  let notes = {};
  try { notes = JSON.parse(localStorage.getItem('restroom-notes')) || {}; } catch {}
  let here, places = [], kind = 'all', shown = 15, selected, map, layer, busy = false;

  const say = t => { $('status').textContent = t; };

  function directions(p, text) {
    const a = el('a', 'btn', text);
    const to = p.lat + ',' + p.lon;
    a.href = ios ? 'https://maps.apple.com/?dirflg=w&daddr=' + to : 'https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=' + to;
    a.target = '_blank'; a.rel = 'noopener';
    if (demo) { a.removeAttribute('target'); a.addEventListener('click', e => { e.preventDefault(); say('This is a sample place. Directions open in the live version.'); scrollTo(0, 0); }); }
    return a;
  }
  const openText = p => p.open === true ? 'Open now' : p.open === false ? 'Closed now' : p.hours ? 'Hours ' + p.hours : 'Hours not listed';

  function visible() {
    return Places.rank(places, notes).filter(p => (kind === 'all' || p.kind === kind) &&
      !($('open').checked && p.open === false) && (!$('wheel').checked || /^(yes|designated)$/.test(p.wheelchair)));
  }

  function select(p, scroll) {
    selected = p.id; render();
    if (scroll) document.querySelector('#list li.on')?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
  }

  function card(p) {
    const li = el('li', p.id === selected ? 'on' : ''), head = el('div', 'head');
    const pin = el('span', 'pin ' + p.kind); pin.innerHTML = ICON[p.kind];
    const mid = el('div'); mid.append(el('h2', '', p.name));
    const sub = [p.name !== p.type && p.type, p.address].filter(Boolean).join(', ');
    if (sub) mid.append(el('span', 'sub', sub));
    const dist = el('div', 'dist', p.metres > 6000 ? far(p.metres) : walk(p.metres)); if (p.metres <= 6000) dist.append(el('br'), el('small', '', far(p.metres)));
    head.append(pin, mid, dist);
    const conf = el('p', 'conf', p.note); conf.hidden = !p.note;
    const info = el('p', 'info', [openText(p), p.fee, /^(yes|designated)$/.test(p.wheelchair) && 'Wheelchair accessible', p.wheelchair === 'no' && 'Not wheelchair accessible', p.baby && 'Changing table'].filter(Boolean).join(', '));
    const acts = el('div', 'acts'); acts.append(directions(p, 'Directions'));
    for (const [v, label] of [['yes', 'I got in'], ['no', 'Turned away']]) {
      const b = el('button', '', label); b.setAttribute('aria-pressed', notes[p.id] === v);
      b.addEventListener('click', () => {
        if (notes[p.id] === v) delete notes[p.id]; else notes[p.id] = v;
        try { localStorage.setItem('restroom-notes', JSON.stringify(notes)); } catch {}
        render();
      });
      acts.append(b);
    }
    li.append(head, conf, info, acts);
    return li;
  }

  function render() {
    const all = visible(), list = all.slice(0, shown);
    $('list').replaceChildren(...list.map(card));
    if (!all.length) $('list').append(el('li', '', places.length ? 'Nothing matches these filters. Try turning one off.' : 'The map has nothing within about 18 miles (30 km) of here.'));
    $('more').hidden = all.length <= shown;

    // One answer of each kind, so an unconfirmed bar never hides a public restroom a little farther on.
    const box = $('answer'), best = ['public', 'bar'].map(k => all.find(p => p.kind === k)).filter(Boolean);
    box.replaceChildren(...best.map(p => {
      const d = el('div', 'pick'), txt = el('div');
      txt.append(el('p', 'label', p.kind === 'public' ? 'Nearest public restroom' : p.type === 'Customer restroom' ? 'Nearest if you buy something' : 'Nearest bar'), el('p', 'big', time(p.metres)),
        el('p', 'where', [p.name === p.type ? p.address : p.name, p.metres > 6000 ? '' : far(p.metres) + ' away'].filter(Boolean).join(', ') + (p.name === p.type && !p.address && p.metres > 6000 ? '' : '. ') + p.note));
      const go = directions(p, 'Go'); go.setAttribute('aria-label', 'Directions to ' + p.name);
      if (p.kind === 'bar') go.classList.add('gold');
      d.append(txt, go); return d;
    }));
    if (!best.length) box.append(el('p', 'big', 'Nothing found nearby'));

    layer.clearLayers();
    list.forEach(p => L.marker([p.lat, p.lon], { title: p.name, alt: p.name, zIndexOffset: p.id === selected ? 900 : best.includes(p) ? 500 : 0, icon: L.divIcon({ className: '', iconSize: [32, 32], html: `<span class="pin ${p.kind}${p.id === selected ? ' sel' : ''}">${ICON[p.kind]}</span>` }) })
      .on('click', () => select(p, true)).addTo(layer));
    return list;
  }

  function fit(list) {
    map.fitBounds(L.latLngBounds([[here.lat, here.lon], ...list.slice(0, 6).map(p => [p.lat, p.lon])]), { padding: [36, 36], maxZoom: 17, animate: false });
  }

  function showMap() {
    if (!map) {
      map = L.map('map', { scrollWheelZoom: false });
      if (demo) demo.decorate(map, L);
      else L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
      layer = L.layerGroup().addTo(map);
      map.me = L.marker([here.lat, here.lon], { interactive: false, icon: L.divIcon({ className: '', iconSize: [20, 20], html: '<div class="me"></div>' }) }).addTo(map);
    }
    map.me.setLatLng([here.lat, here.lon]);
    map.invalidateSize();
  }

  async function run(getHere) {
    if (busy) return;
    busy = true;
    try {
      here = await getHere();
      say('Looking for restrooms nearby…');
      places = await (demo ? demo.find(here) : Places.findPlaces(here));
      shown = 15; selected = null;
      $('start').hidden = true; $('answer').hidden = $('results').hidden = $('again').hidden = false;
      showMap(); map.setView([here.lat, here.lon], 15, { animate: false });
      fit(render());
      say(demo ? 'Sample data: these places are made up.' : here.accuracy > 300 ? `Your location is only accurate to about ${far(here.accuracy)}, so distances may be off.` : '');
    } catch (e) {
      say(e.friendly || 'Couldn’t reach the map service. Check your connection and try again in a minute.');
    } finally { busy = false; }
  }

  const friendly = t => Object.assign(new Error(t), { friendly: t });
  const locate = () => demo ? demo.locate() : new Promise((ok, no) => {
    say('Getting your location…');
    if (!navigator.geolocation) return no(friendly('This browser can’t share your location. Type a place instead.'));
    navigator.geolocation.getCurrentPosition(p => ok({ lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy }),
      e => { $('start').hidden = false; no(friendly(e.code === 1 ? 'Location is turned off for this page. Allow it in your browser settings, or type a place.' : 'Couldn’t get your location. Try again, or type a place.')); },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
  });
  async function lookUp(text) {
    if (demo) return demo.locate();
    say('Looking up that place…');
    let hits;
    try {
      const r = await fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=' + encodeURIComponent(text), { signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw 0;
      hits = await r.json();
    } catch { throw friendly('Couldn’t look up that place. Try again in a minute.'); }
    if (!hits.length) throw friendly('Couldn’t find that place. Try adding the city.');
    return { lat: +hits[0].lat, lon: +hits[0].lon, accuracy: 0 };
  }

  $('go').addEventListener('click', () => run(locate));
  $('again').addEventListener('click', () => run(locate));
  $('search').addEventListener('submit', e => { e.preventDefault(); const t = $('place').value.trim(); if (t) run(() => lookUp(t)); });
  document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => {
    kind = b.dataset.kind; shown = 15;
    document.querySelectorAll('.tabs button').forEach(x => x.setAttribute('aria-pressed', x === b));
    fit(render());
  }));
  for (const id of ['open', 'wheel']) $(id).addEventListener('change', () => fit(render()));
  $('more').addEventListener('click', () => { shown += 15; render(); });
  if (demo) run(locate);
  else navigator.permissions?.query({ name: 'geolocation' }).then(p => { if (p.state === 'granted') run(locate); }).catch(() => {});
}
