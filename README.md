# Dumperton

Recommends one nearby restroom, public places first, with a backup at a bar, café or fast-food place where you may need to buy something.

Static files, no build step and no keys. Serve the folder over HTTPS (browsers only share location with HTTPS pages or localhost). To try it on a computer: `python3 -m http.server` in this folder, then open http://localhost:8000.

- `places.js`: map lookups, opening hours, and what is known about each place
- `app.js`, `style.css`, `index.html`: the page
- `vendor/`: Leaflet 1.9.4

How the one answer is chosen: `pick` in `places.js` adds distance for anything the map doesn't confirm (hours, who may use it), so a sure thing a little farther on beats a gamble next door.

Color rules: blue is public, gold means you buy something, pink is for after a visit. Jokes come before or after a search, never during one.

Place lookups use ovp.dresel.systems, a free volunteer-run server with no uptime guarantee, with overpass.private.coffee as backup. Address search uses Nominatim and map images use OpenStreetMap; both are for light use. Move to paid or self-hosted services before promoting the app widely.

Run the checks with `node tests/places.test.js`.
