# Clock of Master

A private study clock for iPhone, iPad and desktop. Track subjects, run timers and focus cycles, plan the day, and see where the time went. Everything stays on your device.

**Open it:** https://ghostgradient.github.io/clock_master/

## Install on iPhone or iPad

1. Open the link in Safari.
2. Tap Share, then **Add to Home Screen**.
3. Drag the icon into the dock.

It opens full screen and works offline.

## What is inside

| Tab | Features |
| --- | --- |
| Today | 24-hour dial, subjects, timeline, to-dos, countdowns, focus mode |
| Timer | Several timers at once, focus cycle, stopwatch with laps |
| Clock | World clock, alarms |
| Plan | To-do list, 10-minute planner, add missed time |
| Stats | Day, week and month charts, habits, flow, streaks |

Six themes (Pixel is the default), built-in tones, your own sound files, backup and restore, and an optional daily Telegram report.

## Haptics

- **iPhone (iOS 18 or later):** every button and switch plays a system haptic, and so do the time wheel, the slider, the stopwatch face and the dock while your finger moves. Dragging starts ticking after about a quarter of a second. Web apps cannot vibrate after the finger lifts or while an alarm rings, so a coasting wheel clicks instead.
- **iPad:** has no haptic motor, so soft tap sounds are used instead.
- **Android:** uses the vibration API.

## Limits

Apple lets a web app ring only while it is open on screen. Use the Clock app as well for a wake-up you must not miss.

## Privacy

No accounts, analytics, third-party scripts or remote fonts. Data lives in the browser's storage on your device. The only outside connection is `api.telegram.org`, and only if you set up a bot. Backups never include your Telegram details.

## Development

No build step: plain HTML, CSS and ES modules.

```sh
npm install
npm start            # local server on port 8080
npm test             # unit tests with coverage
npx playwright install webkit chromium
npm run test:e2e     # iPhone, iPad and Android layouts
npm run build:sw     # run after changing any shipped file
```

The iPhone haptic technique is adapted from [ios-haptics](https://github.com/tijnjh/ios-haptics), and the drag technique from [haptick](https://github.com/jcruzfff/haptick) and [vibration](https://github.com/ilyassesalama/vibration) (all MIT). The Pixel theme bundles [Geist Pixel](https://github.com/vercel/geist-font) (OFL, `fonts/OFL.txt`), plus `ClockDigits`, a fixed-width version of its digits under the same license, and icons from [Pixelarticons](https://github.com/halfmage/pixelarticons) (MIT, `icons/LICENSE-pixelarticons.txt`).
