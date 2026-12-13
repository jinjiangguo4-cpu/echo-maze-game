// audio.js — every sound is synthesized with WebAudio: no audio files, no
// network. A soft footstep, a shard chime that climbs as you collect, a
// sonar ping, a hush-wisp catch, and a small fanfare at the gate.

let ctx = null;
let muted = false;

export function setMuted(value) { muted = value; }
export const isMuted = () => muted;

/** Create the context on the first user gesture (browsers require one). */
export function unlockAudio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) ctx = new AC();
  }
  if (ctx && ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone({ freq = 440, end = null, type = 'sine', at = 0, dur = 0.18, gain = 0.12 }) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + at;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (end) osc.frequency.exponentialRampToValueAtTime(Math.max(30, end), t0 + dur);
  amp.gain.setValueAtTime(0, t0);
  amp.gain.linearRampToValueAtTime(gain, t0 + 0.012);
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(amp).connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

function noiseBurst({ at = 0, dur = 0.12, gain = 0.08, freq = 900 }) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + at;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = freq;
  const amp = ctx.createGain();
  amp.gain.value = gain;
  src.connect(filter).connect(amp).connect(ctx.destination);
  src.start(t0);
}

export const sounds = {
  step() { noiseBurst({ dur: 0.05, gain: 0.025, freq: 520 }); },
  bump() { tone({ freq: 96, end: 60, type: 'triangle', dur: 0.1, gain: 0.1 }); },
  shard(nth) {
    const base = 660 * Math.pow(1.335, nth); // each shard chimes a fourth higher
    tone({ freq: base, dur: 0.35, gain: 0.14 });
    tone({ freq: base * 2, dur: 0.28, gain: 0.05 });
    tone({ freq: base * 1.5, at: 0.09, dur: 0.3, gain: 0.08 });
  },
  ping() {
    tone({ freq: 1180, end: 880, dur: 0.7, gain: 0.09 });
    tone({ freq: 1180, end: 880, at: 0.22, dur: 0.7, gain: 0.045 });
  },
  chalk() { noiseBurst({ dur: 0.09, gain: 0.05, freq: 2400 }); },
  wispNear() { tone({ freq: 220, end: 196, type: 'sine', dur: 0.4, gain: 0.035 }); },
  caught() {
    tone({ freq: 392, end: 98, type: 'sawtooth', dur: 0.55, gain: 0.09 });
    noiseBurst({ dur: 0.35, gain: 0.07, freq: 300 });
  },
  gateOpen() {
    [523, 659, 784].forEach((f, i) => tone({ freq: f, at: i * 0.11, dur: 0.4, gain: 0.11 }));
  },
  win() {
    [523, 659, 784, 1047, 784, 1047].forEach((f, i) =>
      tone({ freq: f, at: i * 0.13, dur: 0.45, gain: 0.12, type: 'triangle' }));
  },
  lose() {
    [440, 349, 262, 196].forEach((f, i) => tone({ freq: f, at: i * 0.18, dur: 0.5, gain: 0.1 }));
  },
};
