// The basemap: OpenFreeMap vector tiles (OpenMapTiles schema), pared back to blocks, streets, parks and water
// so that the pins are the loudest thing on it.
function mapStyle(dark) {
  const c = dark
    ? { land: '#141c28', block: '#1b2533', road: '#2e3a4b', edge: '#101722', park: '#1c3429', water: '#0e2a44', text: '#93a1b5', halo: '#141c28', parkText: '#7fb58d' }
    : { land: '#eef0f3', block: '#e3e6eb', road: '#ffffff', edge: '#dde1e7', park: '#cfe8cf', water: '#bcdcf5', text: '#6f7a8b', halo: '#ffffff', parkText: '#4f8a57' };
  const width = extra => ['interpolate', ['exponential', 1.5], ['zoom'],
    11, ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], 1.6, 0.4],
    17, ['+', extra, ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], 17, 'secondary', 15, 'tertiary', 12, 'minor', 10, ['path', 'track'], 2, 6]]];
  const roads = ['match', ['get', 'class'], ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service', 'pedestrian'], true, false];
  const line = (id, color, extra, filter, minzoom) => ({ id, type: 'line', source: 'map', 'source-layer': 'transportation', filter, minzoom, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': width(extra) } });
  const name = ['coalesce', ['get', 'name:latin'], ['get', 'name']];
  const text = (color, size) => ({ paint: { 'text-color': color, 'text-halo-color': c.halo, 'text-halo-width': 1.6 }, size });
  return {
    version: 8, glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: { map: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } },
    layers: [
      { id: 'land', type: 'background', paint: { 'background-color': c.land } },
      { id: 'green', type: 'fill', source: 'map', 'source-layer': 'landcover', filter: ['match', ['get', 'class'], ['grass', 'wood'], true, false], paint: { 'fill-color': c.park } },
      { id: 'park', type: 'fill', source: 'map', 'source-layer': 'park', paint: { 'fill-color': c.park, 'fill-opacity': 0.6 } },
      { id: 'water', type: 'fill', source: 'map', 'source-layer': 'water', paint: { 'fill-color': c.water } },
      { id: 'building', type: 'fill', source: 'map', 'source-layer': 'building', minzoom: 14, paint: { 'fill-color': c.block } },
      line('path', c.road, 0, ['match', ['get', 'class'], ['path', 'track'], true, false], 15),
      line('road-edge', c.edge, 2.5, roads, 12), line('road', c.road, 0, roads, 6),
      { id: 'street-name', type: 'symbol', source: 'map', 'source-layer': 'transportation_name', minzoom: 14, layout: { 'symbol-placement': 'line', 'text-field': name, 'text-font': ['Noto Sans Regular'], 'text-size': 11.5, 'symbol-spacing': 320 }, paint: text(c.text).paint },
      { id: 'park-name', type: 'symbol', source: 'map', 'source-layer': 'poi', minzoom: 14, filter: ['==', ['get', 'class'], 'park'], layout: { 'text-field': name, 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-max-width': 8 }, paint: text(c.parkText).paint },
      { id: 'place-name', type: 'symbol', source: 'map', 'source-layer': 'place', maxzoom: 15, layout: { 'text-field': name, 'text-font': ['Noto Sans Bold'], 'text-size': 13, 'text-max-width': 8 }, paint: text(c.text).paint }
    ]
  };
}
