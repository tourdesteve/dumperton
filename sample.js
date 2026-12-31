// Made-up ratings and code reports, so a test version (*.pages.dev) can be tried before its database is connected.
// Loaded only there, only while the server says sharing isn't set up. What you tap stays on your device.
window.SAMPLE = (path, body, mine) => {
  const about = id => {
    const n = [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7), keys = Object.keys(Places.RATINGS), my = mine[id] || {};
    const said = { ratings: { [keys[n % 5]]: 1 + n % 9, [keys[(n >> 4) % 5]]: 1 } };
    if (n % 4 === 0) said.code = { yes: 3, no: 0, last: 'yes' };
    if (my.rating) said.ratings = { [my.rating]: 10 }; // yours wins, so you can see the change
    if (my.code) said.code = { yes: 0, no: 0, [my.code]: 1, last: my.code };
    return [id, said];
  };
  return { places: Object.fromEntries((path === 'notes' ? body.ids : [body.place]).map(about)) };
};
