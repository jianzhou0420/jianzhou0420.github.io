# sitestats

One private page with the visitor numbers of a static site, read from Google
Analytics 4. It goes with the post
[Visitor Analytics for a Static Personal Site](https://jianzhou0420.github.io/blog/static-site-analytics/).

The page shows: visitors right now, visitors and page views over time, a world
map, countries and cities, pages, sources, outbound clicks, devices.

Free to copy and adapt.

## What is in here

| Path | What it is |
|---|---|
| `loader/analytics.js` | Goes on your site. Loads GA4, sends nothing from a local preview or from a browser that opened `/?notrack=1`, and sends an `outbound_click` event for every click on a link that leaves the site. |
| `server.py` | Serves the page on this machine and answers its two data requests. |
| `reports.py` | Which GA4 reports are asked for, and how they are shaped for the page. |
| `ga.py` | A small read-only client of the GA4 Data API. |
| `config.py` | Your settings. |
| `static/` | The page: plain HTML, CSS and SVG, no chart library. |
| `build_map.py` | Rebuilds `static/world.json` from Natural Earth's country shapes. Only needed if you want to change the map. |

## Setup

1. **Loader.** Put `loader/analytics.js` on your site as `/assets/analytics.js`,
   with your measurement id and host at the top, and include it from every page:

   ```html
   <script src="/assets/analytics.js"></script>
   ```

2. **Read access.**
   - Enable the *Google Analytics Data API* in a Google Cloud project.
   - Create a service account and a JSON key. Save the key as
     `~/.config/sitestats/ga-reader.json` and run `chmod 600` on it.
   - In GA, *Admin → Property access management*: add the service account's
     email address with the role *Viewer*.

3. **Settings.** Fill in `config.py`: the property id (digits), your site's
   host, the property's time zone, the month your tag went live, and the first
   full day the loader was live.

4. **Run.**

   ```bash
   pip install google-auth requests
   python server.py
   ```

   Open <http://127.0.0.1:8137/>. Python 3.9 or newer.

## Things to know

- The server listens on `127.0.0.1` only and has no login. Do not bind it to a
  public address.
- Every report counts only hits on `SITE_HOST`. A local preview of your pages
  reports to the same GA property unless the loader stops it; on the author's
  site two thirds of the recorded page views were local previews.
- Visitor totals are asked from GA for the whole range. Adding up days would
  count a returning visitor once per day.
- An outbound click is recorded twice when GA's Enhanced measurement is on:
  once by GA as `click`, once by the loader as `outbound_click`. The page reads
  `click` before `OUTBOUND_CUTOVER` and `outbound_click` from that day on.
- A new event takes a day or two to reach the standard reports. The "Right
  now" block uses the realtime API and shows it at once.
- Answers are kept in memory for 10 minutes (30 seconds for "Right now").

## Map data

`static/world.json` is built from Natural Earth's 110m countries
(`ne_110m_admin_0_countries.geojson`, public domain, from
<https://github.com/nvkelso/natural-earth-vector>). To rebuild it, save that
file as `data/natural_earth/ne_110m_admin_0_countries.geojson` and run
`python build_map.py`.
