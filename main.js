import { Engine } from './audio-engine.js';
import { Timeline } from './timeline.js';
import { PianoRoll } from './piano-roll.js';
import { Library } from './library.js';
import { SYNTHS } from './synths.js';

const $ = (id) => document.getElementById(id);

const engine = new Engine();

// ---------- UI pieces ----------

const timeline = new Timeline(engine, $('timeline'), {
  onSeek: (t) => engine.seek(t),
  onRemove: removeTrack,
  onEdit: openEditor,
  onDropLoop: dropLoop,
  onClipsChanged: () => {
    timeline.dirty = true;
    engine.resync();
  },
});

const library = new Library(engine, $('library'), {
  status: (msg, err) => setStatus(msg, err),
  onToggle: (open) => $('toggle-lib').classList.toggle('active', open),
});

const roll = new PianoRoll(engine, $('editor'), {
  onChange: () => {
    timeline.dirty = true;
    engine.resync();
  },
  onClose: () => timeline.setEditing(null),
});

function setStatus(msg, isError = false) {
  const s = $('status');
  s.textContent = msg;
  s.classList.toggle('err', isError);
}

// ---------- tracks ----------

function addAudioTrack(name) {
  const n = engine.tracks.filter((t) => t.kind === 'audio').length + 1;
  const t = engine.addAudioTrack(name || `Audio ${n}`);
  timeline.addTrack(t);
  return t;
}

function addMidiTrack(synthId) {
  const n = engine.tracks.filter((t) => t.kind === 'midi').length + 1;
  const t = engine.addMidiTrack(`${SYNTHS[synthId].name} ${n}`, synthId);
  timeline.addTrack(t);
  return t;
}

function removeTrack(track) {
  if (roll.track === track) roll.close();
  engine.removeTrack(track);
  timeline.removeTrack(track);
}

function openEditor(track) {
  roll.open(track);
  timeline.setEditing(track);
}

// A loop was dropped from the library: onto an audio lane -> clip on that lane,
// anywhere else -> a new audio track. `time` is already snapped to the beat grid.
async function dropLoop({ loopId, track, time }) {
  const loop = library.get(loopId);
  if (!loop) return;
  try {
    setStatus(`Loading “${loop.name}”…`);
    const buffer = await library.getBuffer(loop);
    if (!track || !engine.tracks.includes(track)) track = addAudioTrack(loop.name);
    const clip = track.addClip(buffer, time, 0, loop.name);
    timeline.select(track, clip);
    timeline.dirty = true;
    engine.resync();
    const bpmNote =
      loop.bpm && Math.abs(loop.bpm - engine.bpm) > 0.5
        ? ` Note: the loop is ${loop.bpm} BPM but the project is ${engine.bpm} BPM.`
        : '';
    setStatus(`Placed “${loop.name}” on “${track.name}”.${bpmNote}`);
    library.render(); // shows the now-known duration
  } catch (err) {
    setStatus(`Could not load “${loop.name}”: ${err.message || err}`, true);
  }
}

// ---------- importing audio ----------

const isAudioFile = (f) => /\.(wav|wave|mp3)$/i.test(f.name) || f.type.startsWith('audio/');

async function importFiles(fileList) {
  const files = [...fileList];
  for (const f of files) {
    if (!isAudioFile(f)) {
      setStatus(`Skipped “${f.name}” — only WAV and MP3 files are supported.`, true);
      continue;
    }
    try {
      setStatus(`Decoding ${f.name}…`);
      const buffer = await engine.ctx.decodeAudioData(await f.arrayBuffer());
      const track = addAudioTrack(f.name.replace(/\.[^.]+$/, ''));
      track.addClip(buffer, 0, 0, f.name.replace(/\.[^.]+$/, ''));
      setStatus(`Added “${f.name}” (${buffer.duration.toFixed(1)} s, ${buffer.numberOfChannels} ch).`);
    } catch (err) {
      setStatus(`Could not decode “${f.name}”: ${err.message || err}`, true);
    }
  }
  timeline.dirty = true;
}

let dragDepth = 0;
const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
const overLibrary = (e) => e.target instanceof Element && !!e.target.closest('#library');
window.addEventListener('dragenter', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth++;
  $('dropzone').classList.add('show');
});
window.addEventListener('dragover', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  $('dropmsg').textContent = overLibrary(e)
    ? 'Drop to add to the loop library'
    : 'Drop WAV / MP3 files to add them as tracks';
});
window.addEventListener('dragleave', (e) => {
  if (!hasFiles(e)) return;
  if (--dragDepth <= 0) {
    dragDepth = 0;
    $('dropzone').classList.remove('show');
  }
});
window.addEventListener('drop', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  $('dropzone').classList.remove('show');
  if (overLibrary(e)) {
    if (library.collapsed) library.setCollapsed(false);
    library.addFiles(e.dataTransfer.files);
  } else {
    importFiles(e.dataTransfer.files);
  }
});

$('import').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', (e) => {
  importFiles(e.target.files);
  e.target.value = '';
});

// ---------- transport ----------

function togglePlay() {
  if (engine.playing) {
    engine.pause();
  } else {
    engine.play();
  }
}

function stopTransport() {
  engine.stop();
  timeline.el.scrollLeft = 0;
}

$('btn-play').addEventListener('click', togglePlay);
$('btn-stop').addEventListener('click', stopTransport);

function toggleLoop() {
  engine.setLoop(!engine.loop);
  $('btn-loop').classList.toggle('active', engine.loop);
  timeline.dirty = true;
}

function toggleMetronome() {
  engine.setMetronome(!engine.metronome);
  $('btn-metro').classList.toggle('active', engine.metronome);
}

$('btn-loop').addEventListener('click', toggleLoop);
$('btn-metro').addEventListener('click', toggleMetronome);
$('toggle-lib').addEventListener('click', () => library.toggle());
$('add-audio').addEventListener('click', () => addAudioTrack());
// + MIDI opens a small menu to pick the track's synth.
const midiMenu = $('midi-menu');
for (const [id, syn] of Object.entries(SYNTHS)) {
  const b = document.createElement('button');
  b.textContent = syn.name;
  b.addEventListener('click', () => {
    midiMenu.hidden = true;
    openEditor(addMidiTrack(id));
  });
  midiMenu.append(b);
}
$('add-midi').addEventListener('click', (e) => {
  e.stopPropagation();
  if (!midiMenu.hidden) return (midiMenu.hidden = true);
  const r = $('add-midi').getBoundingClientRect();
  midiMenu.hidden = false;
  midiMenu.style.top = `${r.bottom + 4}px`;
  midiMenu.style.left = `${Math.min(r.left, window.innerWidth - midiMenu.offsetWidth - 8)}px`;
});
document.addEventListener('pointerdown', (e) => {
  if (!midiMenu.hidden && !midiMenu.contains(e.target) && e.target !== $('add-midi')) midiMenu.hidden = true;
});

$('bpm').addEventListener('change', (e) => {
  const v = Math.min(300, Math.max(30, parseFloat(e.target.value) || 120));
  e.target.value = v;
  engine.bpm = v;
  roll.dirty = true;
  timeline.dirty = true;
  engine.resync();
});

const zoomToPps = (v) => 10 * 2 ** ((v / 100) * 6); // 10 .. 640 px per second
$('zoom').addEventListener('input', (e) => timeline.setZoom(zoomToPps(+e.target.value)));
timeline.setZoom(zoomToPps(+$('zoom').value));

$('master').addEventListener('input', (e) => engine.setMasterDb(+e.target.value));

// ---------- keyboard ----------

window.addEventListener('keydown', (e) => {
  const tag = e.target.tagName;
  const typing = (tag === 'INPUT' && e.target.type !== 'range') || tag === 'SELECT' || tag === 'TEXTAREA';
  if (typing) return;
  if (e.key === 'Escape') midiMenu.hidden = true;
  if (e.ctrlKey || e.metaKey || e.altKey) {
    // fall through to the Ctrl+D handler below
  } else if (e.key.toLowerCase() === 'l') {
    toggleLoop();
    return;
  } else if (e.key.toLowerCase() === 'k') {
    toggleMetronome();
    return;
  }
  if (e.code === 'Space') {
    e.preventDefault();
    togglePlay();
  } else if (e.key === 'Delete' || e.key === 'Backspace') {
    // Piano-roll note if one is selected there, otherwise the selected clip.
    if (roll.track && roll.sel) roll.deleteSelected();
    else timeline.deleteSelected();
    e.preventDefault();
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
    e.preventDefault(); // also stops the browser's "bookmark page" shortcut
    timeline.duplicateSelected();
  } else if (e.key === 'Home') {
    e.preventDefault();
    engine.seek(0);
    timeline.el.scrollLeft = 0;
  }
});

// Buttons shouldn't keep focus (otherwise Space would "click" them again).
document.addEventListener('click', (e) => {
  if (e.target instanceof HTMLButtonElement) e.target.blur();
});

// Browsers start AudioContexts suspended until a user gesture.
const wake = () => engine.ctx.resume();
window.addEventListener('pointerdown', wake, { once: true });
window.addEventListener('keydown', wake, { once: true });

// ---------- frame loop ----------

const fmtTime = (sec) => {
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${String(m).padStart(2, '0')}:${s.toFixed(3).padStart(6, '0')}`;
};

let lastKey = '';
function updateTransportUI() {
  const key = `${engine.playing}`;
  if (key === lastKey) return;
  lastKey = key;
  $('btn-play').textContent = engine.playing ? '⏸' : '▶';
  $('btn-play').classList.toggle('active', engine.playing);
}

function tick() {
  const pos = engine.position;
  $('time').textContent = fmtTime(pos);
  const beats = (pos * engine.bpm) / 60;
  $('bars').textContent = `Bar ${Math.floor(beats / 4) + 1} · Beat ${Math.floor(beats % 4) + 1}`;

  // stop automatically a moment after the last clip/note (unless looping)
  if (engine.playing && !engine.loop && engine.duration > 0 && pos > engine.duration + 0.3) {
    engine.stop();
    timeline.el.scrollLeft = 0;
  }

  timeline.setLength(engine.duration);
  timeline.setPlayhead(engine.position, engine.playing);
  timeline.updateMeters();
  if (timeline.dirty) timeline.redraw();
  roll.tick();
  updateTransportUI();
  requestAnimationFrame(tick);
}

setStatus('Drag a loop from the library, drop WAV/MP3 files, or add a MIDI track. Space = play/pause · L = loop · K = metronome.');
requestAnimationFrame(tick);
