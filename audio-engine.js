// Engine: AudioContext, master bus, transport, loop, metronome and track list.
//
// Timing model: `startedAt` is the AudioContext time at which timeline position 0
// occurs, so position = ctx.currentTime - startedAt. Tracks schedule all their
// sources up front with schedule(startedAt, from).
//
// Loop: when on, the whole song (rounded up to full bars) repeats. A small timer
// schedules the next pass ~LOOK_AHEAD before the current one ends, so the jump
// back to the start is sample-accurate (no rAF jitter). When the boundary passes,
// startedAt moves forward by one loop length.
//
// Metronome: the same timer schedules short clicks a little ahead of time.

import { AudioTrack, MidiTrack } from './tracks.js';

const LEAD = 0.06; // seconds of scheduling lead-in when starting playback
const LOOK_AHEAD = 0.3; // how far ahead the timer schedules loops / clicks (s)
const TIMER_MS = 25;

export class Engine {
  constructor() {
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    this.master = this.ctx.createGain();
    this.master.connect(this.ctx.destination);
    this.tracks = [];
    this.bpm = 120;
    this.playing = false;
    this.startedAt = 0; // ctx time at which timeline position 0 occurs
    this.pausedAt = 0; // timeline position while stopped

    this.loop = false;
    this._nextPass = null; // ctx time the already-scheduled next loop pass starts at

    this.metronome = false;
    this.clicks = new Set(); // scheduled click oscillators
    this._clickBase = 0; // ctx time of beat 0 for the click counter
    this._clickBeat = 0; // next beat index to schedule

    setInterval(() => this._timer(), TIMER_MS);
  }

  get position() {
    if (!this.playing) return this.pausedAt;
    this._advancePass();
    return Math.max(0, this.ctx.currentTime - this.startedAt);
  }

  get duration() {
    return this.tracks.reduce((m, t) => Math.max(m, t.endTime()), 0);
  }

  get barSec() {
    return 240 / this.bpm; // 4/4
  }

  // Loop length: the song rounded up to whole bars (0 when the song is empty).
  get loopLength() {
    const d = this.duration;
    return d > 0 ? Math.ceil(d / this.barSec - 0.02) * this.barSec : 0;
  }

  addAudioTrack(name) {
    return this._add(new AudioTrack(this, name));
  }

  addMidiTrack(name, synthId) {
    return this._add(new MidiTrack(this, name, synthId));
  }

  _add(t) {
    this.tracks.push(t);
    t.applyMix(this.tracks.some((x) => x.solo));
    return t;
  }

  removeTrack(track) {
    track.destroy();
    this.tracks = this.tracks.filter((t) => t !== track);
    this.updateMix();
  }

  updateMix() {
    const anySolo = this.tracks.some((t) => t.solo);
    for (const t of this.tracks) t.applyMix(anySolo);
  }

  setMasterDb(db) {
    this.master.gain.setTargetAtTime(db <= -60 ? 0 : 10 ** (db / 20), this.ctx.currentTime, 0.015);
  }

  setLoop(on) {
    this.loop = on;
    this.resync(); // drops (or adds) the pre-scheduled next pass
  }

  setMetronome(on) {
    this.metronome = on;
    this.resync();
  }

  play() {
    if (this.playing) return;
    this.ctx.resume();
    this.playing = true;
    this._start(this.pausedAt);
  }

  pause() {
    if (!this.playing) return;
    this.pausedAt = this.position;
    this.playing = false;
    this._stopSources();
  }

  stop() {
    this.pause();
    this.pausedAt = 0;
  }

  seek(sec) {
    sec = Math.max(0, sec);
    if (this.playing) {
      this._stopSources();
      this._start(sec);
    } else {
      this.pausedAt = sec;
    }
  }

  // Re-schedule everything from the current position (after edits during playback).
  resync() {
    if (this.playing) this.seek(this.position);
  }

  // ---- internals ----

  _start(from) {
    const L = this.loopLength;
    if (this.loop && L > 0 && from >= L) from = 0;
    this.startedAt = this.ctx.currentTime + LEAD - from;
    this._nextPass = null;
    for (const t of this.tracks) t.schedule(this.startedAt, from);
    this._clickBase = this.startedAt;
    this._clickBeat = Math.ceil(from / (60 / this.bpm) - 1e-6);
    this._timer();
  }

  _stopSources() {
    for (const t of this.tracks) t.stopAll();
    for (const c of this.clicks) {
      try { c.stop(); } catch { /* already stopped */ }
      c.disconnect();
    }
    this.clicks.clear();
    this._nextPass = null;
  }

  // Once the next pass has begun, make it the current one.
  _advancePass() {
    if (this._nextPass !== null && this.ctx.currentTime >= this._nextPass) {
      this.startedAt = this._nextPass;
      this._nextPass = null;
    }
  }

  _timer() {
    if (!this.playing) return;
    this._advancePass();
    const now = this.ctx.currentTime;
    const L = this.loopLength;

    if (this.loop && L > 0 && this._nextPass === null) {
      const next = this.startedAt + L;
      if (next - now < LEAD) {
        this._stopSources(); // too late to schedule seamlessly (e.g. tab was asleep): restart
        this._start(0);
        return;
      }
      if (next - now < LOOK_AHEAD) {
        this._nextPass = next;
        for (const t of this.tracks) t.schedule(next, 0);
      }
    }

    if (this.metronome) this._scheduleClicks(now, L);
  }

  _scheduleClicks(now, L) {
    const spb = 60 / this.bpm;
    for (;;) {
      if (this.loop && L > 0 && this._clickBeat * spb >= L - 1e-6) {
        // end of this pass: carry on counting from the start of the next one
        const base = this._nextPass ?? (this.startedAt > this._clickBase ? this.startedAt : null);
        if (base === null) return; // next pass not scheduled yet
        this._clickBase = base;
        this._clickBeat = 0;
      }
      const t = this._clickBase + this._clickBeat * spb;
      if (t > now + LOOK_AHEAD) return;
      if (t >= now) this._click(t, this._clickBeat % 4 === 0);
      this._clickBeat++;
    }
  }

  _click(time, accent) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.frequency.value = accent ? 1760 : 1100;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.exponentialRampToValueAtTime(accent ? 0.5 : 0.3, time + 0.002);
    env.gain.exponentialRampToValueAtTime(0.0001, time + 0.05);
    osc.connect(env).connect(this.master);
    osc.start(time);
    osc.stop(time + 0.06);
    this.clicks.add(osc);
    osc.onended = () => this.clicks.delete(osc);
  }
}
