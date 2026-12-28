# Dumpertown

Finds the nearest public restroom, and the nearest bar that may let you in if you buy a drink.

Static files, no build step and no keys. Serve the folder over HTTPS (browsers only share location with HTTPS pages or localhost). To try it on a computer: `python3 -m http.server` in this folder, then open http://localhost:8000.

- `places.js`: map lookups, opening hours, and what is known about each place
- `app.js`, `style.css`, `index.html`: the page
- `vendor/`: Leaflet 1.9.4

Place lookups use ovp.dresel.systems, a free volunteer-run server with no uptime guarantee, with overpass.private.coffee as backup. Address search uses Nominatim and map images use OpenStreetMap; both are for light use. Move to paid or self-hosted services before promoting the app widely.

Run the checks with `node tests/places.test.js`.
