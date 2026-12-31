# Dumperton

Recommends one nearby restroom, public places first, with a backup at a bar, café or fast-food place where you may need to buy something.

Static files, no build step and no keys, plus one small server function for what visitors share. Serve the folder over HTTPS (browsers only share location with HTTPS pages or localhost). To try it on a computer: `python3 -m http.server` in this folder, then open http://localhost:8000.

- `places.js`: map lookups, opening hours, and what is known about each place
- `app.js`, `style.css`, `index.html`: the page
- `functions/api/[[path]].js`: stores and serves code reports, ratings and photos
- `review.html`: the private page for approving photos, at `/review`
- `mapstyle.js`: the look of the basemap, light and dark
- `cities.js`: cities for search suggestions, as name, state, country, latitude and longitude, biggest first. From [GeoNames](https://www.geonames.org) (CC BY 4.0) through the `all-the-cities` package
- `vendor/`: MapLibre GL JS 5.24.1 and @photostructure/tz-lookup 11.8.0 (public domain, CC0)

How the one answer is chosen: `pick` in `places.js` adds distance for anything the map doesn't confirm (hours, who may use it), so a sure thing a little farther on beats a gamble next door.

What it looks for: restrooms and libraries, then bars, cafés, fast food, restaurants, gas stations, supermarkets, department stores and malls, plus anything else the map says has a restroom. A quick first look finds an answer; a second, wider one fills in the rest. **Search this area** does the same wherever the map is moved to. If a place is missing, check whether it is on [OpenStreetMap](https://www.openstreetmap.org): anyone can add it there.

Open or closed: always one of Open, Closes soon, Closed, or Hours not listed. Hours the code can't read count as not listed, never as a guess. Holiday hours are not checked. Named places link to Google Maps, where the person can check the hours; nothing is read from Google. For a search far from the device, `vendor/tz-lookup.js` gives the local time.

Color rules: blue is public, gold means you buy something, pink is for after a visit. Jokes come before or after a search, never during one.

Tapping Go shows a full-screen arrow when the person shared their location on a phone, and opens their maps app otherwise. The arrow uses the phone's compass, points in a straight line, and asks "Did you get in?" on arrival.

Place lookups use ovp.dresel.systems, a free volunteer-run server with no uptime guarantee, with overpass.private.coffee as backup. Address search and street names use Nominatim, for light use only. Nominatim forbids searching as people type, so suggestions come from places already found and `cities.js`, a built-in list. Searching looks for a business of that name within 25 km, then an address or landmark within about 50 km, then anywhere. The basemap uses OpenFreeMap, which is free with no key and no request limit, but has no uptime guarantee. Move to paid or self-hosted services before promoting the app widely.

## What visitors share

After a visit, or from a place's details, anyone can rate the restroom, say whether it needed a code that comes with a purchase, and add a photo. No accounts: each device gets a random code of its own, counts once per place, and can change its answer. Most code reports from the last year win, and a place that needs one stops counting as free. Photos are shrunk on the phone, which also removes the location phones hide in them, and nobody sees one until it is approved at `/review`. A reported photo is hidden until it is checked again.

It runs on Cloudflare's free plan, which stops accepting more when a limit is reached and never charges. Without the setup below, the app leaves these features out and otherwise works the same. In the Cloudflare dashboard:

1. **Storage & databases > D1**: create a database, any name.
2. **Workers & Pages > dumperton > Settings > Bindings**: add a D1 database binding named `DB`.
3. **Variables and Secrets**, same page: add a secret named `ADMIN_KEY`, a long password of your choice for `/review`. Photos stay off without it.
4. Redeploy. Do 2 and 3 for both Production and Preview; test versions use the same database but keep their entries apart.

The tables are made on first use. To try it on a computer, run this in the folder: `npx wrangler pages dev . --d1 DB=test --binding ADMIN_KEY=test`.

## Before every commit

1. Run `node stamp.js`. Browsers keep the site's files for hours, so each link in `index.html` and `app.js` carries a code made from the file's content. Without a new code, returning visitors get the new page with old styles and scripts, and it looks broken.
2. Run the checks: `node tests/stamp.test.js && node tests/places.test.js && node tests/api.test.mjs`.
