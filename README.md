# vibe-coded-daw

A small, simple loop-jamming page in pure native browser JS (ES modules, Web Audio). No libraries, no build step.

- Loop library sidebar: preview loops, download them, drag them onto the timeline (snapped to the beat), move clips between tracks, Ctrl+D to duplicate, Delete to remove
- Drag and drop WAV/MP3 files to add them as tracks
- MIDI tracks with a choice of two tiny synths (**Soft Sine**, **Saw Lead**) and a basic piano roll
- **Loop** (L): repeats the whole song, rounded up to full bars
- **Metronome** (K): click on every beat, accented on the bar
- Per-track mute, solo, volume, pan and meter

## Loops

Loops live in `loops/` and are listed in `loops/index.json` (see `loops/README.md`, including the licensing notes before you add any). All included loops are CC0. You can also press **+ Add** in the sidebar, or drop files on it, to load loops for the current session.

## Run

Serve the folder over http (module imports need it):

    python3 -m http.server

then open http://localhost:8000
