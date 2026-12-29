# Orbis Lens for phones

From the repository root, run `python3 mobile/build.py`. Open OrbisLens-Mobile.html in a browser with JavaScript enabled, or serve the file alone on a trusted HTTPS origin. No server is needed for the planner. Local file permissions and storage vary by browser. If the header says “Session only”, closing the page loses your edits. Moving or renaming the file may also change storage. This build does not publish to Pages or start Windows builds.

The home page uses the existing hero snapshots and RTA ownership data on this device. Choose six distinct heroes, then open Guild War → Members → Fill from private draft. Review both teams before using Save my defense. That button writes to the configured guild. Private notes stay in the planner. Example teams are from [Epic7Tools](https://epic7tools.dev/guides/guild-war-defense/) and do not imply ownership or a predicted win rate.

RTA, Gear, PvE, Summon, Cards and Guild War reuse the browser pages. Desktop saves are separate. Import your roster in RTA → Data. Remote features such as portraits, the gallery and Firebase require internet and may be restricted for local files. Use the same guild code and Firebase config in Setup to connect. Arena tracking, Windows automation, pop-outs and live capture are omitted.

For offline smoke tests, install Python Playwright and its Chromium browser, then run `python3 mobile/smoke.py`. Set CHROMIUM to override the Chromium executable. Tests use disposable profiles and block HTTPS requests.
