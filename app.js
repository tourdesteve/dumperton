{
  const $ = id => document.getElementById(id);
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const svg = d => `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${d}</svg>`;
  const ICON = {
    toilet: '<svg viewBox="0 0 88 88" aria-hidden="true"><use href="#mark"/></svg>',
    library: svg('<path d="M2 5c4-1 7 0 9 2v13c-2-2-5-3-9-2zM22 5c-4-1-7 0-9 2v13c2-2 5-3 9-2z"/>'),
    bar: svg('<path d="M4 7a3 3 0 0 1 4-3 4 4 0 0 1 7 0 3 3 0 0 1 2 4h2a3 3 0 0 1 3 3v4a3 3 0 0 1-3 3h-2v3H5V9a2 2 0 0 1-1-2zm13 4v4h2v-4z"/>'),
    cafe: svg('<path d="M3 8h14v2h2a3 3 0 0 1 0 7h-3a6 6 0 0 1-3 2H7a5 5 0 0 1-4-5zm14 4v3h2a1.5 1.5 0 0 0 0-3zM6 2h2v4H6zM11 2h2v4h-2z"/>'),
    fast_food: svg('<path d="M3 10a9 7 0 0 1 18 0zM2 12h20v3H2zM3 17h18a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4z"/>')
  };
  const metric = !/-(US|LR|MM|GB)$/i.test(navigator.language);
  const far = m => metric ? (m < 950 ? Math.max(10, Math.round(m / 10) * 10) + ' m' : (m / 1000).toFixed(1) + ' km')
    : (m < 160 ? Math.max(10, Math.round(m * 3.281 / 10) * 10) + ' ft' : (m / 1609).toFixed(1) + ' mi');
  const walk = m => Math.max(1, Math.round(m * 1.3 / 80)) + ' min'; // streets run about 1.3x the straight line
  const tooFar = p => p.metres > 6000; // no longer a walk, so show distance alone
  const accessible = p => /^(yes|designated)$/.test(p.wheelchair);
  const ios = /iPhone|iPad|Mac/.test(navigator.userAgent);
  const demo = window.demoSource;

  const load = (key, or) => { try { return JSON.parse(localStorage.getItem(key)) ?? or; } catch { return or; } };
  const save = (key, v) => { try { v == null ? localStorage.removeItem(key) : localStorage.setItem(key, JSON.stringify(v)); } catch {} };
  const notes = load('restroom-notes', {});
  let here, places = [], kind = 'all', shown, selected, map, layer, busy = false;
  const FEW = { free: 5, buy: 8 };

  const say = t => { $('status').textContent = t; };
  const pressed = id => $(id).getAttribute('aria-pressed') === 'true';

  function note(id, v) { if (notes[id] === v) delete notes[id]; else notes[id] = v; save('restroom-notes', notes); }

  function directions(p, text, cls = '') {
    const a = el('a', cls, text), to = p.lat + ',' + p.lon;
    a.href = ios ? 'https://maps.apple.com/?dirflg=w&daddr=' + to : 'https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=' + to;
    a.target = '_blank'; a.rel = 'noopener';
    a.addEventListener('click', () => { save('restroom-visit', { id: p.id, name: p.name, at: Date.now() }); });
    return a;
  }

  // After someone sets off, ask how it went the next time they look at the app.
  function askVisit() {
    const v = load('restroom-visit'), box = $('visit'), age = v ? Date.now() - v.at : 0;
    if (age > 12 * 36e5) save('restroom-visit', null);
    if (!v || age < (demo ? 0 : 12e4) || age > 12 * 36e5) return;
    const button = (text, cls, act) => { const b = el('button', cls, text); b.addEventListener('click', act); return b; };
    const done = (answer, text) => () => {
      save('restroom-visit', null);
      if (answer) { notes[v.id] = answer; save('restroom-notes', notes); if (map) render(); }
      if (!text) { box.hidden = true; return; }
      box.replaceChildren(el('p', '', text), button('Close', 'later', () => { box.hidden = true; }));
    };
    box.replaceChildren(el('p', '', `Did you get in at ${v.name === 'Public restroom' ? 'the public restroom' : v.name}?`),
      button('I got in', '', done('yes', 'Welcome to Dumperton. Population: you.')),
      button('Turned away', '', done('no', 'The council apologizes. We’ll put that one last from now on.')), button('Skip', 'later', done()));
    box.hidden = false;
  }

  const hoursText = p => p.open === true ? 'Open now' : p.open === false ? 'Closed now' : p.hours ? 'Hours ' + p.hours : 'Hours not listed';
  const visible = () => Places.rank(places, notes).filter(p => (kind === 'all' || p.kind === kind) && !(pressed('open') && p.open === false) && (!pressed('wheel') || accessible(p)));
  const minutes = p => { const d = el('span', 'min', tooFar(p) ? far(p.metres) : walk(p.metres)); if (!tooFar(p)) d.append(el('small', '', far(p.metres))); return d; };

  function rowParts(p, sub) {
    const pin = el('span', 'pin ' + p.kind); pin.innerHTML = ICON[p.icon];
    const mid = el('span'); mid.append(el('b', '', p.name), el('small', '', sub));
    return [pin, mid, minutes(p)];
  }

  function select(p, scroll) {
    selected = p.id;
    const group = visible().filter(x => x.kind === p.kind);
    shown[p.kind] = Math.max(shown[p.kind], group.indexOf(p) + 1);
    render();
    const li = document.querySelector('#list li.on') || (scroll && $('answer'));
    if (scroll && li) li.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
    if (!scroll) document.querySelector('#list li.on .row')?.focus({ preventScroll: true });
  }

  function item(p) {
    const on = p.id === selected, li = el('li', on ? 'on' : ''), row = el('button', 'row');
    row.setAttribute('aria-expanded', on);
    const what = p.name !== p.type && p.type;
    row.append(...rowParts(p, [what, p.open === true ? 'open now' : p.open === false ? 'closed now' : p.address].filter(Boolean).join(', ') || p.note || 'Hours not listed'));
    row.addEventListener('click', () => { if (on) { selected = null; render(); } else select(p); });
    li.append(row);
    if (on) {
      const more = el('div', 'more'), acts = el('div', 'acts');
      more.append(el('p', 'info', [p.note, [hoursText(p), p.address, p.fee, accessible(p) && 'Wheelchair accessible', p.wheelchair === 'no' && 'Not wheelchair accessible', p.baby && 'Changing table'].filter(Boolean).join(', ') + '.'].filter(Boolean).join(' ')));
      acts.append(directions(p, 'Directions', 'btn ' + p.kind));
      for (const [v, label] of [['yes', 'I got in'], ['no', 'Turned away']]) {
        const b = el('button', '', label); b.setAttribute('aria-pressed', notes[p.id] === v);
        b.addEventListener('click', () => { note(p.id, v); render(); });
        acts.append(b);
      }
      more.append(acts); li.append(more);
    }
    return li;
  }

  // Most public restrooms have no name, so the recommended one borrows its street's.
  async function nameStreet(p, h) {
    if (demo || p.name !== p.type || p.address) return;
    if (p.street == null) {
      p.street = '';
      try {
        const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=17&lat=${p.lat}&lon=${p.lon}`, { signal: AbortSignal.timeout(8000) });
        p.street = (await r.json()).address?.road || '';
      } catch {}
    }
    if (p.street && h.isConnected) h.textContent = p.name + ', ' + p.street;
  }

  function answer(best) {
    const box = $('answer'), [p, second] = best;
    if (!p) {
      box.replaceChildren(el('p', 'empty', places.length ? 'Nothing matches these filters. Try turning one off.' : 'No facilities within about 18 miles (30 km). The council apologizes. Try searching for the nearest town.'));
      return;
    }
    const lead = el('div', 'lead'), t = el('p', 't', tooFar(p) ? far(p.metres) : walk(p.metres)), h = el('h2', '', p.name === p.type && (p.address || p.street) ? p.name + ', ' + (p.address || p.street) : p.name), facts = el('div', 'facts');
    if (!tooFar(p)) t.append(el('small', '', 'walk, ' + far(p.metres)));
    const fact = (text, cls) => text && facts.append(el('span', cls, text));
    fact(p.icon === 'toilet' ? (p.kind === 'buy' ? 'For customers' : p.sure && 'Public') : p.type);
    fact(p.fee); fact(accessible(p) && 'Wheelchair accessible'); fact(p.baby && 'Changing table');
    fact(p.open === true ? 'Open now' : p.open === false ? 'Closed now' : p.hours ? p.hours : 'Hours not listed', p.open === true ? '' : 'q');
    lead.append(t, h, facts);
    if (p.note && !(p.icon === 'toilet' && p.sure)) lead.append(el('p', 'note', p.note));
    const go = directions(p, 'Take me there', 'btn ' + p.kind); go.setAttribute('aria-label', 'Take me there: directions to ' + p.name);
    lead.append(go); box.replaceChildren(lead);
    if (second) {
      const a = directions(second, null, 'row backup');
      const why = second.kind === 'free' ? 'Or without buying anything' : { cafe: 'Or buy a coffee', fast_food: 'Or buy a bite', bar: 'Or buy a drink' }[second.icon] || 'Or buy something';
      a.append(...rowParts(second, [why, second.open === true && 'open now', second.open === false && 'closed now'].filter(Boolean).join(', ')));
      a.setAttribute('aria-label', `${why}: directions to ${second.name}, ${walk(second.metres)} walk`);
      box.append(a);
    }
    nameStreet(p, h);
  }

  function render() {
    const all = visible(), best = Places.pick(all, notes), list = $('list'), onMap = [...best];
    answer(best); list.replaceChildren();
    for (const [k, title] of [['free', 'More public places'], ['buy', 'More places to buy something']]) {
      const group = all.filter(p => p.kind === k && !best.includes(p)), some = group.slice(0, shown[k]);
      if (!some.length) continue;
      const ul = el('ul'); ul.append(...some.map(item)); onMap.push(...some);
      list.append(el('h3', '', title), ul);
      if (group.length > some.length) { const b = el('button', 'show', `Show more (${group.length - some.length})`); b.addEventListener('click', () => { shown[k] += 15; render(); }); list.append(b); }
    }
    layer.clearLayers();
    onMap.forEach(p => {
      const size = p === best[0] ? 48 : p === best[1] ? 36 : 28;
      L.marker([p.lat, p.lon], { title: p.name, alt: p.name, zIndexOffset: p === best[0] ? 900 : p.id === selected ? 800 : p === best[1] ? 500 : p.kind === 'free' ? 200 : 0,
        icon: L.divIcon({ className: '', iconSize: [size, size], html: `<span class="pin ${p.kind}${p.id === selected ? ' sel' : ''}">${ICON[p.icon]}</span>` }) })
        .on('click', () => select(p, true)).addTo(layer);
    });
    return best;
  }

  function fit(best) {
    // the panel's rounded top overlaps the map a little, so leave more room at the bottom
    map.fitBounds(L.latLngBounds([[here.lat, here.lon], ...best.map(p => [p.lat, p.lon])]), { paddingTopLeft: [44, 40], paddingBottomRight: [44, 62], maxZoom: 17, animate: false });
  }

  function showMap() {
    if (!map) {
      map = L.map('map', { scrollWheelZoom: false, zoomControl: false }).setView([here.lat, here.lon], 15);
      if (matchMedia('(min-width:900px)').matches) L.control.zoom({ position: 'topright' }).addTo(map);
      map.attributionControl.setPosition('topleft').setPrefix(false);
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
      const at = await getHere();
      say('Looking for restrooms nearby…');
      const found = await (demo ? demo.find(at) : Places.findPlaces(at));
      here = at; places = found; shown = { ...FEW }; selected = null;
      $('start').hidden = true; $('results').hidden = false; document.body.classList.remove('home');
      showMap(); fit(render());
      say(demo ? demo.label : here.accuracy > 300 ? `Your location is only accurate to about ${far(here.accuracy)}, so distances may be off.` : '');
      scrollTo(0, 0);
    } catch (e) {
      if (!e.friendly) console.error(e);
      say(e.friendly || 'Couldn’t reach the map service. Check your connection and try again in a minute.');
    } finally { busy = false; }
  }

  const friendly = t => Object.assign(new Error(t), { friendly: t });
  const locate = () => demo ? demo.locate() : new Promise((ok, no) => {
    say('Getting your location…');
    if (!navigator.geolocation) return no(friendly('This browser can’t share your location. Search for a place instead.'));
    navigator.geolocation.getCurrentPosition(p => ok({ lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy }),
      e => no(friendly(e.code === 1 ? 'Location is turned off for this page. Allow it in your browser settings, or search for a place above.' : 'Couldn’t get your location. Try again, or search for a place above.')),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
  });
  async function lookUp(text) {
    if (demo) return demo.lookUp(text, friendly);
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
  $('again').addEventListener('click', () => { $('place').value = ''; run(locate); });
  $('search').addEventListener('submit', e => { e.preventDefault(); const t = $('place').value.trim(); if (t) { $('place').blur(); run(() => lookUp(t)); } });
  document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => {
    kind = b.dataset.kind; shown = { ...FEW };
    document.querySelectorAll('.tabs button').forEach(x => x.setAttribute('aria-pressed', x === b));
    fit(render());
  }));
  for (const id of ['open', 'wheel']) $(id).addEventListener('click', () => { $(id).setAttribute('aria-pressed', !pressed(id)); fit(render()); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) askVisit(); });
  askVisit();
  if (!demo) navigator.permissions?.query({ name: 'geolocation' }).then(p => { if (p.state === 'granted') run(locate); }).catch(() => {});
}
