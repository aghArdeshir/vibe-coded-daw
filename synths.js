// The synths a MIDI track can use. Deliberately tiny.
//
// Each synth: { name, params: [{ id, label, min, max, step, value, unit }], play(ctx, out, note, p) }
//   note = { pitch, time, duration, velocity }   (time/duration in seconds, ctx clock)
//   p    = { [param id]: number }                (current settings of the track)
// play() connects its nodes to `out` and returns the source nodes it started,
// so the track can stop them early (pause / seek).
//
// To add a synth, add an entry to SYNTHS; the UI picks it up automatically.

export const midiToFreq = (n) => 440 * 2 ** ((n - 69) / 12);

// Gain envelope: attack ramp, hold for the note, release ramp.
function envelope(ctx, peak, time, end, attack, release) {
  const env = ctx.createGain();
  env.gain.setValueAtTime(0, time);
  env.gain.linearRampToValueAtTime(peak, time + attack);
  env.gain.setValueAtTime(peak, Math.max(time + attack, end));
  env.gain.linearRampToValueAtTime(0, Math.max(time + attack, end) + release);
  return env;
}

export const SYNTHS = {
  // Two slightly detuned sines, one hard left and one hard right.
  sine: {
    name: 'Soft Sine',
    params: [
      { id: 'attack', label: 'Attack', min: 0.005, max: 1, step: 0.005, value: 0.005, unit: 's' },
      { id: 'release', label: 'Release', min: 0.02, max: 2, step: 0.01, value: 0.08, unit: 's' },
      { id: 'width', label: 'Width', min: 0, max: 30, step: 1, value: 4, unit: 'ct' },
    ],
    play(ctx, out, { pitch, time, duration, velocity = 0.8 }, p) {
      const end = time + Math.max(duration, 0.03);
      const stopAt = Math.max(time + p.attack, end) + p.release + 0.01;
      return [-1, 1].map((side) => {
        const osc = ctx.createOscillator();
        osc.frequency.value = midiToFreq(pitch);
        osc.detune.value = side * p.width;
        const pan = ctx.createStereoPanner();
        pan.pan.value = side;
        osc.connect(envelope(ctx, 0.22 * velocity, time, end, p.attack, p.release)).connect(pan).connect(out);
        osc.start(time);
        osc.stop(stopAt);
        return osc;
      });
    },
  },

  // A sawtooth through a low-pass filter. Buzzy lead / bass.
  saw: {
    name: 'Saw Lead',
    params: [
      { id: 'cutoff', label: 'Cutoff', min: 100, max: 8000, step: 10, value: 1800, unit: 'Hz' },
      { id: 'resonance', label: 'Resonance', min: 0.1, max: 20, step: 0.1, value: 4, unit: '' },
      { id: 'release', label: 'Release', min: 0.02, max: 2, step: 0.01, value: 0.12, unit: 's' },
    ],
    play(ctx, out, { pitch, time, duration, velocity = 0.8 }, p) {
      const end = time + Math.max(duration, 0.03);
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = midiToFreq(pitch);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = p.cutoff;
      filter.Q.value = p.resonance;
      osc.connect(filter).connect(envelope(ctx, 0.12 * velocity, time, end, 0.005, p.release)).connect(out);
      osc.start(time);
      osc.stop(end + p.release + 0.02);
      return [osc];
    },
  },
};

export const DEFAULT_SYNTH = 'sine';

export function defaultParams(synthId) {
  return Object.fromEntries(SYNTHS[synthId].params.map((x) => [x.id, x.value]));
}
