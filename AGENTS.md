# AGENTS.md

Notes for coding agents working on this repo.

## What this is (and isn't)

A **simple** loop-jamming web page, not a full DAW. The owner explicitly wants it
kept simple: prefer small features, avoid DAW-style complexity. Audio recording
was removed on purpose; don't bring it back unless asked.

Pure native browser JS: ES modules + Web Audio. **No libraries, no build step, no
package.json.** Keep it that way.

Run: `python3 -m http.server` in the repo root, open http://localhost:8000.
(Modules need http; `file://` won't work.)

## Files

| File | Role |
|---|---|
| `index.html` | All markup and CSS (one `<style>` block). |
| `main.js` | Wiring: creates engine/timeline/library/piano roll, transport buttons, keyboard shortcuts, file import, the `+ MIDI` synth menu, the rAF frame loop (clock, playhead, meters, auto-stop). |
| `audio-engine.js` | `Engine`: AudioContext, master gain, track list, transport (play/pause/stop/seek/resync), **loop** and **metronome** scheduling. |
| `tracks.js` | `AudioTrack` (clips of AudioBuffers) and `MidiTrack` (notes in beats + a synth). Each owns a channel strip: input → fader → panner → gate (mute/solo) → master, plus an analyser for the meter. |
| `synths.js` | `SYNTHS` registry (`sine` = Soft Sine, `saw` = Saw Lead). Add a synth by adding an entry; the `+ MIDI` menu and piano-roll controls are generated from it. |
| `timeline.js` | Ruler + track rows (header controls + canvas lane), clip drag/select/duplicate/delete, loop drop target, loop-region marker in the ruler. Lane canvases are viewport-wide and redraw on scroll. |
| `piano-roll.js` | Piano-roll editor for a MidiTrack; its top bar also holds the synth selector and the synth's setting sliders. |
| `library.js` | Loop library sidebar: loads `loops/index.json`, session-added files, preview, download link, drag source (`LOOP_MIME`). |
| `waveform.js` | Peak computation and waveform/grid drawing. |
| `loops/` | Loop files + `index.json` manifest. See `loops/README.md`. |

## Timing model (important)

- `engine.startedAt` = AudioContext time at which timeline position 0 occurs;
  `position = ctx.currentTime - startedAt`.
- Tracks schedule *everything* up front: `track.schedule(startedAt, from)`. Any
  edit during playback calls `engine.resync()`, which stops all sources and
  reschedules from the current position. Tracks register started sources via
  `_track(node)` so `stopAll()` can kill them.
- MIDI note times are in **beats**; audio clip times are in **seconds**.
  Changing BPM moves MIDI notes but not audio clips.
- **Loop**: length = song duration rounded up to whole 4/4 bars
  (`engine.loopLength`). A 25 ms `setInterval` timer schedules the next pass
  `LOOK_AHEAD` seconds before the current one ends (sample-accurate wrap, no rAF
  jitter); `_advancePass()` moves `startedAt` forward once the boundary passes.
  Don't implement looping by seeking from the rAF loop — it causes gaps.
- **Metronome**: same timer, look-ahead click scheduling (`_scheduleClicks`),
  wraps with loop passes. Clicks go to the master bus.
- Auto-stop after the last clip/note happens in `main.js` `tick()` (skipped
  while looping).

## Synths

Each synth: `{ name, params: [{id,label,min,max,step,value,unit}], play(ctx, out, note, p) }`.
`play` must connect to `out` and return the source nodes it started.
A MidiTrack stores `synthId` and `params`; `setSynth(id)` resets params to defaults.
Slider `input` updates params; `change` triggers `resync()` so playback picks it up.

## Loops / licensing

- `loops/index.json` entries: `name`, `file` (relative to `loops/`), optional
  `bpm`, `category`, `license`, `author`, `source`.
- Only commit loops whose license allows redistribution (CC0 preferred). The
  `loops/freesound/` files are CC0 Freesound previews (128 kbps MP3), found via
  Freesound search with the `license:"Creative Commons 0"` filter. Freesound's
  search page HTML contains `data-mp3="https://cdn.freesound.org/previews/...-lq.mp3"`;
  swap `-lq` for `-hq` for the better preview. Freesound rate-limits (HTTP 429):
  space requests a few seconds apart. Original-file downloads need a login.
- All shipped loops are 120 BPM; the project default BPM is 120.

## Testing

No test suite. To check behaviour, serve the folder and drive it with a
headless browser (Playwright browsers may be in `~/.cache/ms-playwright`;
install `playwright-core` in a scratch dir, not in the repo). Launch Chromium
with `--autoplay-policy=no-user-gesture-required`. Library-to-timeline drops
can be simulated by dispatching `dragstart` on a `.loop` and `dragover`/`drop`
on `#timeline` with a shared `new DataTransfer()`. `node --check file.js` is a
quick syntax check.

## Conventions

- 2-space indent, single quotes, semicolons, small focused modules.
- Comments explain *why*/how pieces fit; keep the top-of-file summaries current.
- Keyboard: Space play/pause, L loop, K metronome, Home to start, Delete
  removes selected clip/note, Ctrl+D duplicates the selected clip.
