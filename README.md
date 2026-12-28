# waive: Tourmaline prototype

## How to open it
Go to https://jakefeehan.github.io/waive on any phone or computer. It pulls live forecast data each time you open or refresh it.

## What's in it
- A 0 to 10 rating for Tourmaline, for right now or any hour you tap.
- Board picker (shortboard, fish, longboard, foamie) plus sliders to tune size, wind and tide for your board. Saved in your browser.
- Best time to go for each day (daylight only).
- 72-hour chart: rating bars, surf height, sets, tide with highs and lows, wind arrows.
- Animated side view of the waves to scale next to a 5'10" surfer, with set timing.
- Swell window compass showing which swell directions reach Tourmaline.
- A clickable map of the Pacific Beach breaks (Tourmaline, Law Street, Diamond Street, Crystal Pier, Pacific Beach Drive) with each break's rating and surf size for the selected hour.
- A table showing which data sources loaded.

## The 3D wave
The Today tab has a 3D wave for Tourmaline, drawn at the size in the forecast. The code is in `wave3d/` and downloads when that part of the page is on screen or close to it. On a computer that can be right after the forecast loads, and on a phone it's after you scroll.
- `wave3d.js` has the buttons and movie controls. `engine.js` puts the scene together. `sea.js`, `water.js`, `sky.js`, `shore.js` and `spray.js` draw the ocean, and `rig.js`, `surfer.js` and `movie.js` do the surfer and the ride.
- `light.js` traces bounced light and the light in haze and spray. `body.js` is the simple version of the surfer that the light rays see.
- `wave.bin` is the shape and speed of a breaking wave from our own water simulation (`scripts/wave3d/wavesim.cpp`, turned into the table by `scripts/wave3d/make-wave.mjs`; the commands are at the top of each file). It takes about ten minutes to rerun and isn't needed to run the site.
- To compare with a feature off, add `?w3doff=` and any of `rays,poly,pbr,gi,procedural,clouds,fluid,air` to the address.
- `surfer.bin` is our own model, made by `scripts/wave3d/make-surfer.mjs`. The only outside code is three.js (MIT license, in `wave3d/vendor/`).
- It needs a web server to run (opening `index.html` as a file won't load it).

## Free data sources
| Source | Used for | Notes |
|---|---|---|
| Open-Meteo Marine | Hourly swell height, period, direction | Free, no key. Free for non-commercial use; a paid plan is needed once waive makes money. |
| NWS api.weather.gov | Wind forecast (main), backup swell | Free, public domain. |
| Open-Meteo forecast | Wind gusts, backup wind | Same terms as above. |
| NOAA Tides and Currents (La Jolla 9410230) | Tide heights, high/low times | Free, public domain. |
| NDBC buoy 46225 Torrey Pines Outer | Measured waves right now, water temp; corrects the forecast | NDBC blocks direct browser requests, so a GitHub Action (`.github/workflows/buoy.yml`) copies the latest reading into `data/buoy.json` every hour. |

## Known limits
- Wave height at the beach is an estimate from offshore swell. The next accuracy step is comparing our estimates with real observations and tuning.
- The Claude preview link can't reach outside websites, so it shows sample conditions. The live site shows real data.
