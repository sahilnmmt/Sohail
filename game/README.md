# Fizz Rush

An original 3D street runner for Android. Bolt, a courier robot, runs down a
suburban street collecting fizz cans. Switch lanes, jump barriers and cones,
slide under bars, and dodge crates, diggers and oncoming cars. Each stage ends
at a checkered finish arch and gets faster than the last.

| Swipe | Action |
|---|---|
| ← → | switch lanes |
| ↑ | jump |
| ↓ | slide (also drops you fast out of a jump) |

On a computer, use the arrow keys or WASD, Space to jump and P to pause.

## Install on your phone
Each push to `game/` builds an APK in GitHub Actions (`.github/workflows/game.yml`)
and attaches it to the **game-latest** pre-release as `fizz-rush.apk`. Open that
release on your phone, download the APK and tap it. Allow "install unknown
apps" for your browser or file manager when Android asks.

Needs Android 8.0 or newer; built for Android 16 (API 36).

## Build it yourself
```sh
cd game
npm ci
npm run build              # writes www/index.html: the whole game in one file
cd android
./gradlew assembleRelease  # needs the Android SDK
```
You can also play `www/index.html` in any desktop or phone browser.

## Layout
- `src/main.js`: the game (three.js): world, hero, obstacles, rules, HUD.
- `src/sound.js`: sound effects and music, synthesized with Web Audio.
- `src/index.html`: HUD and menus.
- `android/`: a full-screen WebView app that ships `www/index.html`.
  It is signed with the standard Android debug key kept in the repo, so new
  builds install over old ones. Use your own key before any store release.
