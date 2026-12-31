{
  const $ = id => document.getElementById(id);
  const el = (tag, cls, ...kids) => { const n = document.createElement(tag); if (cls) n.className = cls; n.append(...kids.filter(k => k != null)); return n; };
  const button = (cls, act, ...kids) => { const b = el('button', cls, ...kids); b.type = 'button'; b.addEventListener('click', act); return b; };
  const pic = html => { const t = document.createElement('template'); t.innerHTML = html; return t.content.firstChild; };
  const use = id => pic(`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><use href="#${id}"/></svg>`);
  const logo = () => pic('<svg viewBox="0 0 88 88" aria-hidden="true"><use href="#logo"/></svg>');
  const icon = p => use(p.icon);

  const metric = !/-(US|LR|MM|GB)$/i.test(navigator.language);
  const far = m => { // [number, unit]
    if (metric) return m < 950 ? [String(Math.max(10, Math.round(m / 10) * 10)), 'm'] : [(m / 1000).toFixed(1), 'km'];
    return m < 300 ? [String(Math.max(10, Math.round(m * 3.281 / 10) * 10)), 'ft'] : [(m / 1609).toFixed(1), 'mi'];
  };
  const mins = m => Math.max(1, Math.round(m * 1.3 / 80)); // streets run about 1.3x the straight line
  const tooFar = p => p.metres > 6000; // no longer a walk, so show distance alone
  const time = p => tooFar(p) ? far(p.metres).join(' ') : mins(p.metres) + ' min';
  const accessible = p => /^(yes|designated)$/.test(p.wheelchair);
  const ios = /iPhone|iPad|Mac/.test(navigator.userAgent);
  const wide = matchMedia('(min-width:900px)'), dark = matchMedia('(prefers-color-scheme:dark)'), touch = matchMedia('(pointer:coarse)');

  const load = (key, or) => { try { return JSON.parse(localStorage.getItem(key)) ?? or; } catch { return or; } };
  const save = (key, v) => { try { v == null ? localStorage.removeItem(key) : localStorage.setItem(key, JSON.stringify(v)); } catch {} };
  const notes = load('restroom-notes', {});
  const FEW = { free: 5, buy: 10 };
  let here, places = [], chosen, picked = [], shown = { ...FEW }, map, me, pill, styled = false, looked = [], busy = false, quit;
  let show = 'all', wheel = false, openNow = false;

  const say = (t, brief) => { $('status').textContent = t; clearTimeout(say.t); if (brief) say.t = setTimeout(() => { $('status').textContent = ''; }, 6000); };

  // ---- words about a place
  const clock = d => d.toLocaleTimeString([], { hour: 'numeric', minute: d.getMinutes() ? '2-digit' : undefined });
  // The time on the wall at a place: this device's, unless the search was for somewhere far away.
  const wall = zone => zone ? new Date(new Date().toLocaleString('en-US', { timeZone: zone })) : new Date();
  function hours(p) { // [look, label, the rest]
    const now = wall(p.zone);
    if (p.open == null) return ['unsure', 'Hours not listed', p.hours && p.hours.length < 28 ? `Map says ${p.hours}` : ''];
    if (!p.open) {
      const at = Places.opensAt(p.hours, now), days = at && Math.round((new Date(at).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 864e5);
      return ['shut', 'Closed', at ? `Opens ${days > 1 ? at.toLocaleDateString([], { weekday: 'long' }) + ' ' : days ? 'tomorrow ' : ''}${clock(at)}` : ''];
    }
    const until = Places.openUntil(p.hours, now);
    if (until === Infinity) return ['open', 'Open', '24 hours'];
    return until - now < Math.max(45, mins(p.metres) + 10) * 6e4 ? ['soon', 'Closes soon', `at ${clock(until)}`] : ['open', 'Open', `until ${clock(until)}`];
  }
  // Opens the business in Google Maps. With a full address that is Google's documented link; without one, a search
  // for the name centered on the spot. A restroom with no name of its own can't be looked up.
  function google(p, text) {
    if (p.name === p.type) return null;
    const q = encodeURIComponent, a = el('a', 'google', text); a.target = '_blank'; a.rel = 'noopener';
    a.href = p.address && p.town ? `https://www.google.com/maps/search/?api=1&query=${q([p.name, p.address, p.town].join(', '))}` : `https://www.google.com/maps/search/${q(p.name)}/@${p.lat},${p.lon},18z`;
    a.setAttribute('aria-label', `Check hours for ${p.name} on Google Maps`);
    return a;
  }
  const status = p => { const [look, label, rest] = hours(p); return el('span', 'st ' + look, el('b', '', label), rest ? ' ' + rest : ''); };
  const deal = p => p.code ? 'Code with purchase' : p.kind === 'free' ? (p.fee && p.fee !== 'Free' ? p.fee : p.icon === 'toilet' ? (p.fee || (p.sure ? 'Public' : 'Access not listed')) : p.icon === 'library' ? 'Library' : p.sure ? 'No purchase needed' : 'Has a restroom')
    : { cafe: 'Buy a coffee', fast_food: 'Buy a bite', bar: 'Buy a drink', restaurant: 'Restaurant', fuel: 'Gas station' }[p.icon] || (plain(p) ? 'For customers' : p.type);
  const plain = p => p.name === p.type; // the map gives it no name of its own
  const street = p => p.address || p.street || '';
  const rated = p => p.rating && `${Places.RATINGS[p.rating.key][0]} ${Places.RATINGS[p.rating.key][1]}`;
  const title = p => plain(p) && street(p) ? `${street(p)} restroom` : p.name;

  // ---- which places
  const GROUPS = { food: ['fast_food', 'restaurant'], shops: ['fuel', 'shop'] };
  const matches = p => (show === 'all' || (show === 'free' ? p.kind === 'free' : (GROUPS[show] || [show]).includes(p.icon))) && (!openNow || p.open) && (!wheel || accessible(p));
  const visible = () => Places.rank(places, notes).filter(matches);

  function choose(p, keepOpen) {
    chosen = p; draw();
    if (!keepOpen) open(false);
    fit();
  }

  function draw() {
    const all = visible();
    picked = Places.pick(all, notes);
    if (!all.includes(chosen)) chosen = picked[0];
    drawTop(); drawChips(); drawList(all); drawPins();
  }

  // The lowered sheet shows exactly the chosen place, however many lines its name takes.
  const peek = () => { if (!wide.matches) document.body.style.setProperty('--peek', $('top').offsetHeight + 44 + 'px'); else document.body.style.removeProperty('--peek'); };
  new ResizeObserver(peek).observe($('top'));
  wide.addEventListener('change', peek);

  function drawTop() {
    const p = chosen, top = $('top');
    if (!p) {
      top.replaceChildren(el('div', '', el('h2', '', places.length ? 'Nothing matches' : 'No facilities nearby'), el('p', '', places.length ? 'Try fewer filters.' : 'The council apologizes. Search for a town.')));
      $('details').textContent = ''; $('town').replaceChildren(); return;
    }
    const h = el('h2', '', title(p));
    const line = [!tooFar(p) && far(p.metres).join(' '), deal(p), !plain(p) && street(p)].filter(Boolean).join(', ');
    const go = button('go ' + (p.open === false ? 'shut' : p.kind), () => setOff(p), use('go'), time(p)); go.setAttribute('aria-label', `Go to ${title(p)}, ${time(p)}${tooFar(p) ? '' : ' walk'}`);
    top.replaceChildren(el('div', '', h, el('p', '', line), el('p', '', status(p), p.open == null ? google(p, 'Check Google') : null)), go);
    $('details').textContent = [p.code ? 'Visitors say you need a code, and you get it by buying something.' : p.code === false ? 'Visitors say no code is needed.' : '', p.code && p.mapKind === 'free' ? '' : p.note, accessible(p) && 'Wheelchair accessible.', p.wheelchair === 'no' && 'Not wheelchair accessible.', p.baby && 'Has a changing table.', notes[p.id] === 'yes' && 'You got in here before.', notes[p.id] === 'no' && 'You were turned away here before.'].filter(Boolean).join(' ');
    const g = p.open != null && google(p, 'Check hours on Google'); if (g) $('details').append(el('span', '', g));
    drawTown(p);
    nameStreet(p);
  }

  // Ratings and photos from other visitors, and the way to add your own
  function drawTown(p) {
    if (!sharing) return $('town').replaceChildren();
    const kids = [];
    if (p.rating) kids.push(el('p', 'rated', el('b', '', rated(p)), ` ${p.rating.count === 1 ? '1 rating' : p.rating.count + ' ratings'}`));
    if (p.photos?.length) kids.push(el('div', 'pics', ...p.photos.map((id, i) => {
      const img = el('img'); img.src = '/api/photo/' + id; img.alt = ''; img.loading = 'lazy';
      const b = button('', () => showPhoto(p, id), img); b.setAttribute('aria-label', `Photo ${i + 1} of ${title(p)}`); return b;
    })));
    kids.push(button('show', () => review({ id: p.id, name: title(p) }, 'How was it?', title(p)), sharing.photos ? 'Rate it, report a code or add a photo' : 'Rate it or report a code'));
    // Redrawn every minute, so leave it alone when nothing changed: photos would flicker and lose their place
    const now = JSON.stringify([p.id, title(p), p.rating, p.photos, sharing]);
    if (now !== drawTown.last || !$('town').childElementCount) { drawTown.last = now; $('town').replaceChildren(...kids); }
  }

  // Most public restrooms have no name, so the chosen one borrows its street's.
  async function nameStreet(p) {
    if (!plain(p) || street(p) || p.street != null) return;
    p.street = '';
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=17&lat=${p.lat}&lon=${p.lon}`, { signal: AbortSignal.timeout(8000) });
      p.street = (await r.json()).address?.road || '';
    } catch {}
    if (p.street && p === chosen) { drawTop(); drawList(visible()); }
  }

  function drawChips() {
    const kinds = [['all', 'All'], ['free', 'Free'], ['cafe', 'Coffee'], ['food', 'Food'], ['bar', 'Drinks'], ['shops', 'Gas and stores']], at = $('chips').scrollLeft;
    const chip = (text, on, act) => { const b = button('', () => { act(); shown = { ...FEW }; chosen = null; draw(); fit(); }, text); b.setAttribute('aria-pressed', on); return b; };
    $('chips').replaceChildren(chip('Open now', openNow, () => { openNow = !openNow; }), ...kinds.map(([k, t]) => chip(t, show === k, () => { show = k; })), chip('Wheelchair', wheel, () => { wheel = !wheel; }));
    $('chips').scrollLeft = at;
  }

  function drawList(all) {
    const list = $('list'); list.replaceChildren();
    for (const [k, head] of [['free', 'No purchase needed'], ['buy', 'Buy something']]) {
      const lead = picked.find(p => p.kind === k), group = all.filter(p => p.kind === k);
      if (lead) { group.splice(group.indexOf(lead), 1); group.unshift(lead); }
      if (!group.length) continue;
      list.append(el('h3', '', head), ...group.slice(0, shown[k]).map(p => {
        const row = button('row ' + p.kind, () => choose(p), el('em', '', icon(p)), el('span', '', el('b', '', title(p)), el('small', '', deal(p)), p.rating ? el('small', '', rated(p)) : null, status(p)), el('strong', '', time(p)));
        if (p === chosen) row.setAttribute('aria-current', 'true');
        return row;
      }));
      if (group.length > shown[k]) list.append(button('show', () => { shown[k] += 15; drawList(visible()); }, `Show more (${group.length - shown[k]})`));
    }
    const fine = el('p', 'fine', 'Most places haven’t recorded a restroom policy, so ask before you order. Hours come from the map and may differ on holidays. Walking times are estimates. Your location is sent to OpenStreetMap services to find places nearby, and recent searches and where you got in stay on this device. Ratings, code reports and photos you send are shared with everyone, without your name. City names from GeoNames. Place data © ');
    const a = el('a', '', 'OpenStreetMap contributors'); a.href = 'https://www.openstreetmap.org/copyright'; fine.append(a, '.');
    list.append(fine);
  }

  // ---- map
  function startMap() {
    if (map || !window.maplibregl) return;
    try {
      map = new maplibregl.Map({ container: 'map', style: mapStyle(dark.matches), center: [here.lon, here.lat], zoom: 15, attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false });
    } catch (e) { console.error(e); return; } // no WebGL: the sheet still works without a map
    map.touchZoomRotate.disableRotation();
    map.addControl(new maplibregl.AttributionControl({ compact: false }), 'bottom-left');
    dark.addEventListener('change', () => { styled = false; map.setStyle(mapStyle(dark.matches)); });
    me = new maplibregl.Marker({ element: el('div', 'me') });
    map.on('style.load', () => { styled = true; drawDots(); }); // also after a switch between light and dark
    map.on('click', e => {
      if (!map.getLayer('places')) return;
      const { x, y } = e.point, off = f => { const q = map.project(f.geometry.coordinates); return Math.hypot(q.x - x, q.y - y); };
      const hit = map.queryRenderedFeatures([[x - 20, y - 20], [x + 20, y + 20]], { layers: ['places'] }).sort((a, b) => off(a) - off(b))[0];
      const p = hit && places.find(p => p.id === hit.properties.id);
      if (p) choose(p);
    });
    map.on('moveend', e => { if (e.originalEvent) offerArea(); });
  }

  // Every place is a dot drawn by the map itself, so there can be thousands. Filled is open, a ring is hours
  // not listed, small and gray is closed. Only the chosen place is an element of its own.
  function drawDots() {
    if (!styled) return;
    const data = { type: 'FeatureCollection', features: visible().filter(p => p !== chosen).map(p => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lon, p.lat] }, properties: { id: p.id, kind: p.kind, open: p.open === true ? 'yes' : p.open === false ? 'no' : '?' } })) };
    if (map.getSource('places')) return map.getSource('places').setData(data);
    map.addSource('places', { type: 'geojson', data });
    const by = (no, unsure, yes) => ['match', ['get', 'open'], 'no', no, '?', unsure, yes], color = ['match', ['get', 'kind'], 'free', dark.matches ? '#4d94ee' : '#0a4a9c', dark.matches ? '#ffc53d' : '#e5a000'];
    const paper = dark.matches ? '#141c28' : '#fff', gray = dark.matches ? '#66758a' : '#9aa4b2', size = k => by(4 * k, 5.5 * k, 7.5 * k);
    map.addLayer({ id: 'places', type: 'circle', source: 'places',
      layout: { 'circle-sort-key': ['+', by(0, 1, 2), ['match', ['get', 'kind'], 'free', 3, 0]] },
      paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, size(0.45), 16, size(1)], 'circle-color': by(gray, paper, color), 'circle-stroke-color': by(paper, color, paper), 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 12, 1, 16, by(1.5, 3, 2.5)] } });
  }

  function drawPins() {
    if (!map) return;
    drawDots(); pill?.remove(); pill = null;
    if (chosen) {
      const p = chosen, shut = p.open === false, dot = el('div', `dot sel ${shut ? 'shut' : p.kind}`, el('i', '', icon(p), shut ? 'Closed' : time(p)));
      dot.addEventListener('click', e => { e.stopPropagation(); choose(p); });
      pill = new maplibregl.Marker({ element: dot, anchor: 'bottom' }).setLngLat([p.lon, p.lat]).addTo(map);
      dot.style.zIndex = 3;
    }
    me.setLngLat([here.lon, here.lat]).addTo(map);
  }

  function fit() {
    if (!map) return;
    const b = new maplibregl.LngLatBounds([here.lon, here.lat], [here.lon, here.lat]);
    if (chosen) b.extend([chosen.lon, chosen.lat]);
    map.fitBounds(b, { padding: wide.matches ? { top: 120, bottom: 90, left: 500, right: 90 } : { top: 135, bottom: $('top').offsetHeight + 100, left: 60, right: 60 }, maxZoom: 16.6, duration: matchMedia('(prefers-reduced-motion:reduce)').matches ? 0 : 500 });
  }

  // ---- pull-up sheet
  const sheet = $('sheet');
  function open(on) {
    sheet.classList.toggle('open', on); sheet.style.transform = '';
    $('grab').setAttribute('aria-expanded', on); $('grab').setAttribute('aria-label', on ? 'Show the map' : 'Show all places');
    if (!on) $('more').scrollTop = 0;
  }
  let from = null, dragged = false;
  sheet.addEventListener('pointerdown', e => { if (!wide.matches && !e.target.closest('#more')) { from = { y: e.clientY, base: new DOMMatrix(getComputedStyle(sheet).transform).m42, at: Date.now() }; dragged = false; } });
  addEventListener('pointermove', e => {
    if (!from) return;
    const d = e.clientY - from.y;
    if (!dragged && Math.abs(d) < 7) return;
    dragged = true; sheet.classList.add('drag'); sheet.style.transform = `translateY(${Math.max(0, from.base + d)}px)`;
  });
  for (const t of ['pointerup', 'pointercancel']) addEventListener(t, e => {
    if (!from) return;
    const d = e.clientY - from.y; sheet.classList.remove('drag'); from = null;
    if (dragged) { open(Math.abs(d) > 40 ? d < 0 : sheet.classList.contains('open')); setTimeout(() => { dragged = false; }, 0); }
  });
  sheet.addEventListener('click', e => { if (dragged) { e.stopPropagation(); e.preventDefault(); } }, true);
  $('grab').addEventListener('click', () => open(!sheet.classList.contains('open')));

  // ---- setting off: the arrow when we know where the person is, otherwise their maps app
  const mapsLink = p => ios ? `https://maps.apple.com/?dirflg=w&daddr=${p.lat},${p.lon}` : `https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=${p.lat},${p.lon}`;
  function openMaps(p) { save('restroom-visit', { id: p.id, name: title(p), at: Date.now() }); window.open(mapsLink(p), '_blank', 'noopener'); }
  function setOff(p) { if (here.live && touch.matches && !tooFar(p)) walk(p); else openMaps(p); }

  function screen(cls, ...kids) { const w = $('walk'); w.className = cls; w.setAttribute('aria-label', { viewer: 'Photo', free: 'Walking to a restroom', buy: 'Walking to a restroom' }[cls] || 'How it went'); w.replaceChildren(...kids); w.hidden = false; w.querySelector('.cta')?.focus({ preventScroll: true }); }
  function leave() { quit?.(); quit = null; $('walk').hidden = true; }

  const POINTS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
  function walk(p) {
    quit?.();
    const ticks = Array.from({ length: 36 }, (_, i) => `<path d="M100 6v${i % 9 ? 5 : 11}" transform="rotate(${i * 10} 100 100)"/>`).join('');
    const dial = pic(`<div class="dial" aria-hidden="true"><div><svg viewBox="0 0 200 200" fill="none" stroke="currentColor" stroke-width="2" opacity=".45">${ticks}</svg><div class="needle"><svg viewBox="0 0 200 200"><path d="M100 32l46 118c2 6-4 11-10 8l-36-18-36 18c-6 3-12-2-10-8z" fill="currentColor"/></svg></div></div></div>`);
    const needle = dial.querySelector('.needle'), num = el('span'), unit = el('small'), hint = el('p', 'fx');
    let at = here, heading = null, turn = 0, near = 0, lock;

    const update = () => {
      const m = Places.distance(at, p), to = Places.bearing(at, p), [n, u] = far(m);
      num.textContent = n; unit.textContent = u;
      const want = to - (heading ?? 0); turn += ((want - turn) % 360 + 540) % 360 - 180; needle.style.transform = `rotate(${turn}deg)`;
      const say = at.accuracy > 60 ? 'Finding you more precisely…' : heading == null ? `Head ${POINTS[Math.round(to / 45) % 8]}. The arrow is drawn with north at the top.` : 'The arrow points straight there, so follow the streets around.';
      if (hint.textContent !== say) hint.textContent = say;
      near = m < 25 && at.accuracy <= 40 ? near + 1 : 0;
    };
    const moved = g => { at = { lat: g.coords.latitude, lon: g.coords.longitude, accuracy: g.coords.accuracy }; update(); if (near >= 2) arrive(p); }; // two fixes in a row, as one can be a stray
    const turned = e => {
      const h = e.webkitCompassHeading ?? (e.absolute && e.alpha != null ? 360 - e.alpha : null);
      if (h == null || Number.isNaN(h) || h < 0) return;
      heading = h + (window.screen.orientation?.angle ?? 0); update();
    };
    const watch = navigator.geolocation.watchPosition(moved, () => {}, { enableHighAccuracy: true, maximumAge: 2000 });
    // iPhones only share the compass after asking, and only from a tap, which is what got us here
    const ask = window.DeviceOrientationEvent?.requestPermission;
    const listen = () => { if (lock !== 'gone') for (const t of ['deviceorientation', 'deviceorientationabsolute']) addEventListener(t, turned); };
    if (ask) ask.call(DeviceOrientationEvent).then(r => { if (r === 'granted') listen(); }).catch(() => {}); else listen();
    navigator.wakeLock?.request('screen').then(l => { if (lock === 'gone') l.release(); else lock = l; }).catch(() => {});
    quit = () => { navigator.geolocation.clearWatch(watch); for (const t of ['deviceorientation', 'deviceorientationabsolute']) removeEventListener(t, turned); lock?.release?.(); lock = 'gone'; };

    const x = button('', leave, use('close')); x.setAttribute('aria-label', 'Stop and go back to the map');
    screen(p.kind, el('header', '', logo(), x), dial, el('div', 'ft', num, unit), el('h2', 'nm', title(p)), el('p', '', status(p)), hint,
      el('div', 'pair', button('cta', () => arrive(p), 'I’m here'), button('cta', () => { leave(); openMaps(p); }, 'Open in Maps')));
    update();
  }

  function arrive(p) { quit?.(); quit = null; askHow({ id: p.id, name: title(p) }, 'You made it.'); }

  function askHow(v, head) {
    save('restroom-visit', null);
    const done = (answer, a, b) => () => {
      notes[v.id] = answer; save('restroom-notes', notes);
      if (here) { if (answer === 'no') chosen = null; draw(); fit(); }
      if (sharing) return review(v, a, b);
      screen('pink', el('header'), el('div', 'done', logo(), el('h2', '', a), el('p', '', b)), el('div', '', button('cta', leave, 'Done')));
    };
    screen('pink', el('header', '', logo()), el('div', 'done', el('h2', '', head), el('p', '', `Did you get in at ${v.name === 'Public restroom' ? 'the public restroom' : v.name}?`)),
      el('div', 'pair', button('cta', done('yes', 'Welcome to Dumperton.', 'Population: you.'), 'I got in'), button('cta', done('no', 'The council apologizes.', 'We’ll put that one last from now on.'), 'Turned away')), button('skip', leave, 'Skip'));
  }

  // ---- what visitors share. Null until the server answers, so a copy of the app without one simply leaves this out.
  let sharing = null;
  const mine = load('restroom-mine', {}); // what this device sent, to show it as chosen
  const device = () => { let d = load('restroom-device'); if (!d) save('restroom-device', d = crypto.randomUUID()); return d; };
  async function send(path, body) {
    const photo = body instanceof Blob;
    const r = await fetch('/api/' + path, { method: 'POST', headers: { 'Content-Type': photo ? 'image/jpeg' : 'application/json' }, body: photo ? body : JSON.stringify(body), signal: AbortSignal.timeout(photo ? 60000 : 10000) });
    const j = await r.json();
    if (!r.ok) throw friendly(j.error);
    return j;
  }

  // Asks what people said about these places. Never fails: the app works the same without it.
  async function listen(list) {
    try {
      const j = await send('notes', { ids: list.slice(0, 5000).map(p => p.id) });
      sharing = { photos: j.photos };
      for (const p of list) Places.hear(p, j.places[p.id]);
      return true;
    } catch { return false; }
  }
  const heard = list => listen(list).then(ok => { if (ok && list.some(p => places.includes(p))) draw(); });

  function review(v, head, sub) {
    const yours = mine[v.id] ??= {}, line = el('p', '', sub), note = el('p', 'told'); note.setAttribute('role', 'status');
    const pick = (kind, value, thanks, ...kids) => {
      const b = button('opt', async () => {
        const before = yours[kind]; yours[kind] = value; mark(); note.textContent = thanks;
        try {
          const j = await send('report', { place: v.id, device: device(), kind, value });
          save('restroom-mine', mine);
          const p = places.find(p => p.id === v.id); if (p) { Places.hear(p, j.places[v.id]); draw(); }
        } catch (e) { yours[kind] = before; mark(); note.textContent = e.friendly || 'That didn’t send. Check your connection and try again.'; }
      }, ...kids);
      b.is = () => yours[kind] === value; return b;
    };
    const rates = Object.entries(Places.RATINGS).map(([k, [face, name, thanks]]) => { const i = el('i', '', face); i.setAttribute('aria-hidden', 'true'); return pick('rating', k, thanks, i, name); });
    const codes = [pick('code', 'yes', 'Noted. The town has been warned.', 'Yes, had to buy something'), pick('code', 'no', 'Noted. Freedom.', 'No code')];
    const mark = () => { for (const b of [...rates, ...codes]) b.setAttribute('aria-pressed', b.is()); };
    mark();
    const group = (label, cls, ...kids) => { const g = el('div', cls, ...kids); g.setAttribute('role', 'group'); g.setAttribute('aria-label', label); return g; };
    const x = button('', leave, use('close')); x.setAttribute('aria-label', 'Close');
    screen('pink review', el('header', '', logo(), x), el('h2', 'big', head), line,
      group('Rating', 'rates', ...rates), el('h3', '', 'Did it need a code?'), group('Did it need a code?', 'pair', ...codes),
      sharing.photos ? addPhoto(v, note) : null, el('div', 'foot', note, button('cta', leave, 'Done')));
    $('walk').scrollTop = 0;
  }

  function addPhoto(v, note) {
    const input = el('input'), label = el('label', 'opt photo', 'Add a photo', input); input.type = 'file'; input.accept = 'image/*';
    input.addEventListener('change', async () => {
      const file = input.files[0]; if (!file) return;
      input.disabled = true; note.textContent = 'Sending your photo…';
      try {
        await send(`photo?${new URLSearchParams({ place: v.id, name: v.name })}`, await shrink(file));
        note.textContent = 'Thanks. It shows up once it’s been checked.';
      } catch (e) { note.textContent = e.friendly || 'That photo didn’t send. Check your connection and try again.'; }
      input.disabled = false; input.value = '';
    });
    return el('div', '', label, el('p', 'hush', 'Empty rooms only: no people, please. Photos are checked before anyone sees them.'));
  }

  // Redrawing the photo makes it small and leaves out the hidden details phones add, such as where it was taken.
  async function shrink(file) {
    const url = URL.createObjectURL(file), img = new Image();
    try { img.src = url; await img.decode(); } catch { throw friendly('That photo can’t be read. Try another one.'); } finally { URL.revokeObjectURL(url); }
    for (const [side, quality] of [[1280, 0.75], [1000, 0.6], [800, 0.5]]) {
      const k = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight)), c = el('canvas');
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      const blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', quality));
      if (blob && blob.size < 600000) return blob;
    }
    throw friendly('That photo is too big. Try another one.');
  }

  function showPhoto(p, id) {
    const img = el('img'); img.src = '/api/photo/' + id; img.alt = `Visitor photo of ${title(p)}`;
    const x = button('', leave, use('close')); x.setAttribute('aria-label', 'Close');
    const flag = button('skip', async () => {
      flag.disabled = true;
      try { await send('flag', { id }); p.photos = p.photos.filter(i => i !== id); drawTop(); flag.textContent = 'Thanks. We’ll take another look.'; }
      catch (e) { flag.disabled = false; flag.textContent = e.friendly || 'That didn’t send. Tap to try again.'; }
    }, 'Report this photo');
    screen('viewer', el('header', '', el('b', '', title(p)), x), img, flag);
  }

  // After someone sets off in their maps app, ask how it went the next time they look at this one.
  function askVisit() {
    const v = load('restroom-visit'), age = v ? Date.now() - v.at : 0;
    if (!v || age < 12e4 || !$('walk').hidden) return;
    if (age > 12 * 36e5) save('restroom-visit', null); else askHow(v, 'Welcome back.');
  }

  // ---- finding places
  // Somewhere far from this device may be in another time zone, which decides what is open there.
  async function zoneAt(at) {
    if (at.live || (here?.live && Places.distance(at, here) < 3e4)) return null;
    await (zoneAt.ready ??= new Promise((ok, no) => { const s = el('script'); s.src = 'vendor/tz-lookup.js?v=a08388e1ee'; s.onload = ok; s.onerror = no; document.head.append(s); }).catch(() => { zoneAt.ready = null; }));
    try { return tzlookup(at.lat, at.lon); } catch { return null; }
  }

  // Adds places around `at` to those on screen without moving anything.
  async function lookAround(at, step) {
    const from = here, zone = await zoneAt(at), found = await Places.findAround(at, from, step, wall(zone));
    if (here !== from) return 0; // a new search started meanwhile
    looked.push({ lat: at.lat, lon: at.lon });
    const have = new Set(places.map(p => p.id)), fresh = found.filter(p => !have.has(p.id));
    fresh.forEach(p => { p.zone = zone; }); places.push(...fresh);
    if (fresh.length) heard(fresh);
    if (fresh.length) { drawList(visible()); drawPins(); if (!chosen) draw(); }
    return fresh.length;
  }

  function offerArea() {
    const c = map.getCenter();
    $('area').hidden = map.getZoom() < 12 || looked.some(at => Places.distance(at, { lat: c.lat, lon: c.lng }) < 900);
  }
  $('area').addEventListener('click', async () => {
    const c = map.getCenter(); $('area').hidden = true; say('Looking around here…');
    try { const n = await lookAround({ lat: c.lat, lon: c.lng }, Places.WIDE); say(n ? `Added ${n} place${n === 1 ? '' : 's'}.` : 'Nothing new on the map here.', true); }
    catch (e) { console.error(e); say('Couldn’t reach the map service. Try again in a minute.', true); $('area').hidden = false; }
  });

  // Places open and close while the page sits there, or in a pocket.
  function tick() {
    if (!chosen || document.hidden) return;
    const times = {}; let changed = false;
    for (const p of places) { const o = Places.isOpen(p.hours, times[p.zone] ??= wall(p.zone)); if (o !== p.open) { p.open = o; changed = true; } }
    if (changed) { drawList(visible()); drawPins(); }
    drawTop();
  }
  setInterval(tick, 6e4); document.addEventListener('visibilitychange', tick);

  async function run(getHere) {
    if (busy) return;
    busy = true;
    try {
      const at = await getHere();
      say('Looking nearby…');
      const zone = await zoneAt(at), found = await Places.findPlaces(at, wall(zone));
      found.forEach(p => { p.zone = zone; });
      const asked = listen(found); // a code changes which place is best, so wait for that, but only briefly
      await Promise.race([asked, new Promise(ok => setTimeout(ok, 1500))]);
      asked.then(ok => { if (ok && places === found) draw(); });
      here = at; places = found; looked = []; $('area').hidden = true; shown = { ...FEW }; chosen = null;
      document.body.classList.remove('home'); $('start').hidden = true; sheet.hidden = false;
      document.querySelector('meta[name=theme-color]')?.remove();
      startMap(); open(false); draw(); fit();
      here.accuracy > 300 ? say(`Your location is only accurate to about ${far(here.accuracy).join(' ')}.`, true) : say('');
      lookAround(at, found.length < 15 ? Places.SPARSE : Places.WIDE).catch(e => console.error(e)); // the rest, quietly
    } catch (e) {
      if (!e.friendly) console.error(e);
      say(e.friendly || 'Couldn’t reach the map service. Check your connection and try again in a minute.');
    } finally { busy = false; }
  }

  const friendly = t => Object.assign(new Error(t), { friendly: t });
  const locate = () => new Promise((ok, no) => {
    say('Getting your location…');
    if (!navigator.geolocation) return no(friendly('This browser can’t share your location. Search for a place instead.'));
    navigator.geolocation.getCurrentPosition(p => ok({ lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy, live: true }),
      e => no(friendly(e.code === 1 ? 'Location is turned off for this page. Allow it in your browser settings, or search for a place above.' : 'Couldn’t get your location. Try again, or search for a place above.')),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
  });
  // An address or landmark: within about 50 km first when we know where the person is, then anywhere.
  async function lookUp(text, unsure) {
    say('Looking up that place…');
    const search = async area => {
      const r = await fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=' + encodeURIComponent(text) + area, { signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw 0;
      return r.json();
    };
    let hits = [];
    try {
      if (here && !text.includes(',')) { // "5th Ave, New York" already says where
        const h = 0.45, w = h / Math.max(0.2, Math.cos(here.lat * Math.PI / 180));
        hits = await search(`&bounded=1&viewbox=${[here.lon - w, here.lat + h, here.lon + w, here.lat - h].map(n => n.toFixed(4))}`);
        if (!hits.length) await new Promise(ok => setTimeout(ok, 1000)); // Nominatim allows one request a second
      }
      if (!hits.length && !unsure) hits = await search('');
    } catch { throw friendly('Couldn’t look up that place. Try again in a minute.'); }
    if (!hits.length && unsure) throw friendly('Couldn’t check nearby just now. Try again, or add the city.');
    if (!hits.length) throw friendly('Couldn’t find that place. Try adding the city.');
    return { lat: +hits[0].lat, lon: +hits[0].lon, accuracy: 0 };
  }

  // Goes to the nearest place with this name and says whether there was one, or null if the server didn't answer,
  // in which case a namesake across the world shouldn't be offered instead. Addresses are left to lookUp.
  async function goNamed(text) {
    if (!here || busy || /,|^\d+\s+\S+\s+\S/.test(text)) return false;
    busy = true; say(`Looking for “${text}” nearby…`);
    try {
      const from = here, zone = places[0]?.zone, found = await Places.findNamed(text, from, wall(zone));
      if (!found.length || here !== from) return false;
      const old = new Map(places.map(p => [p.id, p])), fresh = found.filter(p => !old.has(p.id));
      fresh.forEach(p => { p.zone = zone; }); places.push(...fresh); heard(fresh);
      show = 'all'; wheel = openNow = false; box.value = ''; say('');
      choose(old.get(found[0].id) || found[0]);
      return true;
    } catch (e) { console.error(e); return null; }
    finally { busy = false; }
  }

  // ---- suggestions as you type: places already found, recent searches and a built-in list of cities, so no server is asked on each
  // key (Nominatim forbids that). The last row searches for the exact words, for addresses and landmarks.
  const box = $('place'), list = $('hints');
  const STATES = 'AL Alabama,AK Alaska,AZ Arizona,AR Arkansas,CA California,CO Colorado,CT Connecticut,DE Delaware,DC District of Columbia,FL Florida,GA Georgia,HI Hawaii,ID Idaho,IL Illinois,IN Indiana,IA Iowa,KS Kansas,KY Kentucky,LA Louisiana,ME Maine,MD Maryland,MA Massachusetts,MI Michigan,MN Minnesota,MS Mississippi,MO Missouri,MT Montana,NE Nebraska,NV Nevada,NH New Hampshire,NJ New Jersey,NM New Mexico,NY New York,NC North Carolina,ND North Dakota,OH Ohio,OK Oklahoma,OR Oregon,PA Pennsylvania,RI Rhode Island,SC South Carolina,SD South Dakota,TN Tennessee,TX Texas,UT Utah,VT Vermont,VA Virginia,WA Washington,WV West Virginia,WI Wisconsin,WY Wyoming';
  let hints = [], lit = -1, cities, loading;
  const fold = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[.,'’]/g, '').replace(/\s+/g, ' ').trim();

  function loadCities() { // cities.js is sorted by population, biggest first
    return loading ??= new Promise((ok, no) => { const s = el('script'); s.src = 'cities.js?v=145e6d0c7c'; s.onload = ok; s.onerror = no; document.head.append(s); }).then(() => {
      const states = Object.fromEntries(STATES.split(',').map(s => [s.slice(0, 2), s.slice(3)]));
      let countries; try { countries = new Intl.DisplayNames('en', { type: 'region' }); } catch {}
      cities = window.CITIES.split('\n').map(line => {
        const [name, st, cc, lat, lon] = line.split('|'), sub = st ? states[st] || st : countries?.of(cc) || cc;
        return { name, sub, lat: +lat, lon: +lon, keys: [fold(`${name} ${sub}`), st && fold(`${name} ${st}`)].filter(Boolean) };
      });
    }).catch(() => { loading = null; });
  }

  function findCities(text) {
    const q = fold(text), out = [];
    if (!cities || q.length < 2) return out;
    for (let i = 0; i < cities.length && out.length < 60; i++) if (cities[i].keys.some(k => k.startsWith(q))) out.push([i, cities[i]]);
    const near = c => here && Places.distance(here, c) < 150000; // a small town nearby is likelier than a big city far off
    return out.sort((a, b) => a[0] * (near(a[1]) ? 0.02 : 1) - b[0] * (near(b[1]) ? 0.02 : 1)).slice(0, 4).map(x => x[1]);
  }

  function showHints(items) {
    hints = items; lit = -1; list.hidden = !items.length;
    list.replaceChildren(...items.map((h, i) => {
      const li = el('li', '', use(h.icon || 'spot'), el('span', '', el('b', '', h.text ? `Search for “${h.text}”` : h.name), h.sub ? el('small', '', h.sub) : null));
      li.id = 'hint' + i; li.setAttribute('role', 'option'); li.setAttribute('aria-selected', false);
      li.addEventListener('click', () => take(h));
      return li;
    }));
    box.setAttribute('aria-expanded', !list.hidden); box.removeAttribute('aria-activedescendant');
  }
  const closeHints = () => showHints([]);

  const past = () => load('restroom-searches', []);
  function remember(h) { save('restroom-searches', [h, ...past().filter(x => x.name !== h.name || x.sub !== h.sub)].slice(0, 3)); }

  async function take(h) {
    closeHints(); box.blur();
    if (h.place) { box.value = ''; show = 'all'; wheel = openNow = false; return choose(h.place); }
    const named = h.text && await goNamed(h.text);
    if (named) return;
    if (h.text) return run(async () => { const at = await lookUp(h.text, named === null); remember({ name: h.text, sub: '', lat: at.lat, lon: at.lon }); return at; });
    const { name, sub, lat, lon } = h;
    box.value = name; remember({ name, sub, lat, lon });
    run(async () => ({ lat, lon, accuracy: 0 }));
  }

  function suggest() {
    const text = box.value.trim(), q = fold(text);
    const recent = past().filter(h => fold(h.name).startsWith(q)).map(h => ({ ...h, icon: 'past' }));
    if (!text) return showHints(recent);
    const nearby = q.length < 2 ? [] : Places.rank(places.filter(p => (' ' + fold(p.name)).includes(' ' + q)), notes).slice(0, 3).map(p => ({ place: p, name: title(p), icon: p.icon, sub: `${time(p)}, ${hours(p).slice(1).join(' ').trim()}` }));
    const found = findCities(text).filter(c => !recent.some(h => h.name === c.name && h.sub === c.sub));
    showHints([...nearby, ...recent, ...found.slice(0, nearby.length ? 2 : 4), { text, icon: 'look' }]);
  }

  // On a slow connection the list can arrive after the first letters, so add its cities then.
  const ready = () => { if (!cities) loadCities().then(() => { if (cities && document.activeElement === box && box.value.trim() && !list.hidden) suggest(); }); };
  box.addEventListener('input', () => { suggest(); ready(); });
  box.addEventListener('focus', () => { box.select(); if (!box.value.trim()) suggest(); ready(); });
  box.addEventListener('blur', closeHints);
  list.addEventListener('pointerdown', e => e.preventDefault()); // keep focus in the box until the tap lands
  list.addEventListener('mousedown', e => e.preventDefault());
  box.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !list.hidden) { e.preventDefault(); e.stopPropagation(); closeHints(); return; }
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step || !hints.length) return;
    e.preventDefault();
    lit = (lit + step + hints.length + (lit < 0 && step < 0 ? 1 : 0)) % hints.length;
    [...list.children].forEach((li, i) => { li.setAttribute('aria-selected', i === lit); if (i === lit) li.scrollIntoView({ block: 'nearest' }); });
    box.setAttribute('aria-activedescendant', 'hint' + lit);
  });

  $('find').addEventListener('click', () => run(locate));
  $('again').addEventListener('click', () => { $('place').value = ''; run(locate); });
  $('search').addEventListener('submit', e => { e.preventDefault(); 
    const t = box.value.trim(), q = fold(t); // Search means the highlighted row, a place typed in full, or the exact words
    const h = hints[lit] || hints.find(x => x.name && [fold(x.name), fold(x.name + ' ' + (x.sub || '')), ...(x.keys || [])].includes(q)) || (t && { text: t });
    if (h) take(h);
   });
  addEventListener('keydown', e => { if (e.key === 'Escape' && !$('walk').hidden) leave(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) askVisit(); });
  askVisit();
  listen([]); // is sharing on? Known early, for someone coming straight back from a visit
  navigator.permissions?.query({ name: 'geolocation' }).then(p => { if (p.state === 'granted') run(locate); }).catch(() => {});
}
