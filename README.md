# Dumperton

Recommends one nearby restroom, public places first, with a backup at a bar, café or fast-food place where you may need to buy something.

Static files, no build step and no keys. Serve the folder over HTTPS (browsers only share location with HTTPS pages or localhost). To try it on a computer: `python3 -m http.server` in this folder, then open http://localhost:8000.

- `places.js`: map lookups, opening hours, and what is known about each place
- `app.js`, `style.css`, `index.html`: the page
- `mapstyle.js`: the look of the basemap, light and dark
- `cities.js`: cities for search suggestions, as name, state, country, latitude and longitude, biggest first. From [GeoNames](https://www.geonames.org) (CC BY 4.0) through the `all-the-cities` package
- `vendor/`: MapLibre GL JS 5.24.1 and @photostructure/tz-lookup 11.8.0 (public domain, CC0)

How the one answer is chosen: `pick` in `places.js` adds distance for anything the map doesn't confirm (hours, who may use it), so a sure thing a little farther on beats a gamble next door.

What it looks for: restrooms and libraries, then bars, cafés, fast food, restaurants, gas stations, supermarkets, department stores and malls, plus anything else the map says has a restroom. A quick first look finds an answer; a second, wider one fills in the rest. **Search this area** does the same wherever the map is moved to. If a place is missing, check whether it is on [OpenStreetMap](https://www.openstreetmap.org): anyone can add it there.

Open or closed: always one of Open, Closes soon, Closed, or Hours not listed. Hours the code can't read count as not listed, never as a guess. Holiday hours are not checked. Named places link to Google Maps, where the person can check the hours; nothing is read from Google. For a search far from the device, `vendor/tz-lookup.js` gives the local time.

Color rules: blue is public, gold means you buy something, pink is for after a visit. Jokes come before or after a search, never during one.

Tapping Go shows a full-screen arrow when the person shared their location on a phone, and opens their maps app otherwise. The arrow uses the phone's compass, points in a straight line, and asks "Did you get in?" on arrival.

Place lookups use ovp.dresel.systems, a free volunteer-run server with no uptime guarantee, with overpass.private.coffee as backup. Address search and street names use Nominatim, for light use only. Nominatim forbids searching as people type, so suggestions come from places already found and `cities.js`, a built-in list. Searching looks for a business of that name within 25 km, then an address or landmark within about 50 km, then anywhere. The basemap uses OpenFreeMap, which is free with no key and no request limit, but has no uptime guarantee. Move to paid or self-hosted services before promoting the app widely.

## Before every commit

1. Run `node stamp.js`. Browsers keep the site's files for hours, so each link in `index.html` and `app.js` carries a code made from the file's content. Without a new code, returning visitors get the new page with old styles and scripts, and it looks broken.
2. Run the checks: `node tests/stamp.test.js && node tests/places.test.js`.
