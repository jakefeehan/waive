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
- `break.js` decides when each part of the wave breaks: which way it peels, how fast, where the fast sections are, and whether it closes out. To test it, add `?w3dq=` and a rating from 0 to 10 to the address, and `?w3dside=left` or `right`.
- The wind arrow in the corner points the way the wind is blowing across the scene (up is away from you) and turns with the view. It uses the same wind as the rest of the page: for the current hour that is the Scripps Pier gauge when it has a recent reading, otherwise the forecast.
- It needs a web server to run (opening `index.html` as a file won't load it).

### How the wave breaks, and why
The wave follows the site's own rating for Tourmaline at that hour, for an intermediate surfer on whichever board suits it best. Changing your board doesn't change the water. The link from rating to angle is our own choice, guided by this research:
- The **peel angle** is the angle between the trail of whitewater and the unbroken crest. At 0° the whole wave breaks at once (a close-out). The lowest angle a surfer can make runs from 90° for a beginner down to 27° for an expert, and below about 25 to 27° nobody makes it (Walker 1974 and Hutt, Black and Mead 2001, quoted in [this thesis](https://escholarship.org/content/qt28612336/qt28612336.pdf), [this one](https://escholarship.org/content/qt6h72j1fz/qt6h72j1fz.pdf) and [Lewis 2015](https://www.coastalconference.com/2015/papers2015/James%20Lewis.pdf)). Even, straight bottoms give close-outs.
- We use about 62° for a rating of 9, 52° for 7, 42° for 5, 31° for 3 and 12° for 1.5 or less. Ratings of 7 and up always peel one way at a speed a surfer can keep up with. From 5 to 7 there are faster sections to race. From 3 to 5 it's a short ride before the wall ahead closes out. Below 3 it closes out within a couple of seconds.
- The break moves along the crest at the wave's speed divided by the tangent of the peel angle. We cap the surfer at 1.75 times the wave's speed or 11.5 m/s, whichever is lower. Top board speed is about 12 m/s ([Walker, quoted here](https://icce-ojs-tamu.tdl.org/icce/article/download/4469/4150/18763)). On very big waves (we tested 14 ft) the drawn surfer still goes over the cap.
- Offshore wind makes a cleaner, more hollow lip, and onshore wind a weak, crumbling one ([Feddersen and others 2023](https://www.cambridge.org/core/product/4236FD21F9A9EA5AFCF6ED8966B93596/core-reader)). Crossing swells make shorter breaking crests ([USGS](https://pubs.usgs.gov/publication/70243856)).
- Weaker evidence, from surf guides: Tourmaline is slow and soft and breaks both ways, and the Pacific Beach breaks start to close out when it gets well overhead ([Gathering Waves](https://gatheringwaves.com/pacific-beach-surf/)). Mid to high tide is best there ([Malibu Longboards](https://www.malibulongboards.com/single-post/california-surf-guide-san-diego-surf-reefs-to-points)).

Nobody has measured the reef for this, so how the wave peels is an estimate. Left or right comes from the swell direction, and from the date when the swell is straight on.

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
