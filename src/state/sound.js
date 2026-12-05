// Equalizer and bass boost.
//  - Audio the web page plays itself (previews, your songs, Neev's songs on the
//    website): the browser's Web Audio filters.
//  - In the Android app, songs in Android's own player (Audius, songs on this
//    phone, Community): Android's equalizer and bass boost (SoundEffects.java),
//    with the same settings.
// YouTube's player is a sealed frame from another site, so nothing can change
// its sound; the settings page says this plainly.
import { createStore, load, save } from '../lib/store.js';
import { NativeAudio } from '../lib/nativeAudio.js';

export const BANDS = [60, 170, 400, 1000, 2500, 6000, 12000]; // Hz

export const PRESETS = {
  flat: { name: 'Flat', gains: [0, 0, 0, 0, 0, 0, 0] },
  bass: { name: 'Bass boost', gains: [6, 4, 1, 0, 0, 0, 0] },
  megabass: { name: 'Extra bass', gains: [9, 7, 3, 0, -1, 0, 1] },
  treble: { name: 'Treble boost', gains: [0, 0, 0, 1, 3, 5, 6] },
  vocal: { name: 'Vocals', gains: [-2, -1, 1, 4, 4, 2, 0] },
  pop: { name: 'Pop', gains: [-1, 1, 3, 4, 2, 0, -1] },
  bollywood: { name: 'Bollywood', gains: [4, 2, 0, 2, 3, 2, 1] },
  rock: { name: 'Rock', gains: [5, 3, -1, -2, 1, 4, 5] },
  edm: { name: 'Electronic', gains: [6, 5, 1, -1, 2, 3, 5] },
  acoustic: { name: 'Acoustic', gains: [3, 2, 1, 1, 2, 3, 2] },
  lofi: { name: 'Lo-fi', gains: [3, 2, 1, 0, -2, -4, -6] },
  night: { name: 'Late night', gains: [2, 1, 0, -1, -1, -3, -4] },
};

const KEY = 'neevora.sound';
// leveling: Smart Volume Balance (off by default: it's a gentle compressor and
// limiter that evens out loud and quiet songs as they play, not a measurement).
export const sound = createStore(load(KEY, { preset: 'flat', gains: PRESETS.flat.gains, bassBoost: 0, leveling: false }));
sound.subscribe(() => {
  save(KEY, sound.get());
  applyEq();
  syncNative();
});

// What this phone's own equalizer can do: { equalizer, bassBoost, active, bands } (app only).
export const nativeEq = createStore({ equalizer: null, bassBoost: null, active: false, bands: 0 });
let nativeTimer;
function syncNative() {
  if (!NativeAudio) return;
  clearTimeout(nativeTimer);
  nativeTimer = setTimeout(() => {
    const s = sound.get();
    NativeAudio.setEq({ gains: s.gains, bass: s.bassBoost })
      .then((info) => nativeEq.set(info))
      .catch(() => {});
    NativeAudio.setLeveling?.({ on: Boolean(s.leveling) })
      .then((r) => nativeEq.set({ leveling: r }))
      .catch(() => nativeEq.set({ leveling: { supported: false, on: false } }));
  }, 120);
}
syncNative();

export const isFlat = (s = sound.get()) => s.bassBoost === 0 && s.gains.every((g) => g === 0);

export function choosePreset(id) {
  sound.set({ preset: id, gains: PRESETS[id].gains.slice() });
}
export function setBand(i, gain) {
  const gains = sound.get().gains.slice();
  gains[i] = gain;
  sound.set({ gains, preset: 'custom' });
}
export const setBassBoost = (db) => sound.set({ bassBoost: db });
export const setLeveling = (on) => sound.set({ leveling: Boolean(on) });

/* ---------- The audio graph ---------- */
let ctx = null;
let filters = [];
let bass = null;
let preamp = null;
let connected = null;
let leveler = null;
let makeup = null;
let limiter = null;

function build() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return false;
  ctx = new AC();
  filters = BANDS.map((f, i) => {
    const n = ctx.createBiquadFilter();
    n.type = i === 0 ? 'lowshelf' : i === BANDS.length - 1 ? 'highshelf' : 'peaking';
    n.frequency.value = f;
    n.Q.value = 1.1;
    return n;
  });
  bass = ctx.createBiquadFilter(); // the separate Bass boost control
  bass.type = 'lowshelf';
  bass.frequency.value = 110;
  preamp = ctx.createGain(); // turns things down a bit when boosting, so it doesn't distort
  let node = preamp;
  for (const f of [bass, ...filters]) {
    node.connect(f);
    node = f;
  }
  // Smart Volume Balance: a gentle compressor, a little make-up gain, then a
  // limiter so the result never clips. When off, all three pass sound through.
  leveler = ctx.createDynamicsCompressor();
  makeup = ctx.createGain();
  limiter = ctx.createDynamicsCompressor();
  node.connect(leveler);
  leveler.connect(makeup);
  makeup.connect(limiter);
  node = limiter;
  meter = ctx.createAnalyser(); // lets us check sound is really coming through
  meter.fftSize = 1024;
  node.connect(meter);
  meter.connect(ctx.destination);
  return true;
}

let meter = null;
// Loudness of what's playing through the equalizer (0 = silence), or null if unused.
export function outputLevel() {
  if (!meter) return null;
  const data = new Float32Array(meter.fftSize);
  meter.getFloatTimeDomainData(data);
  return Math.sqrt(data.reduce((sum, v) => sum + v * v, 0) / data.length);
}
export const eqState = () => (ctx ? ctx.state : 'not started');

function applyEq() {
  if (!ctx) return;
  const s = sound.get();
  s.gains.forEach((g, i) => filters[i].gain.setTargetAtTime(g, ctx.currentTime, 0.05));
  bass.gain.setTargetAtTime(s.bassBoost, ctx.currentTime, 0.05);
  const peak = Math.max(0, ...s.gains) + s.bassBoost * 0.7;
  preamp.gain.setTargetAtTime(Math.pow(10, -peak / 2 / 20), ctx.currentTime, 0.05);
  const on = Boolean(s.leveling);
  const set = (param, v) => param.setValueAtTime(v, ctx.currentTime);
  set(leveler.threshold, on ? -24 : 0);
  set(leveler.knee, on ? 8 : 0);
  set(leveler.ratio, on ? 3 : 1);
  set(leveler.attack, 0.02);
  set(leveler.release, 0.3);
  makeup.gain.setTargetAtTime(on ? Math.pow(10, 4 / 20) : 1, ctx.currentTime, 0.2);
  set(limiter.threshold, on ? -2 : 0);
  set(limiter.knee, 0);
  set(limiter.ratio, on ? 20 : 1);
  set(limiter.attack, 0.001);
  set(limiter.release, 0.06);
}

// Called before Neevora plays its own audio. The graph is only created once
// the listener has turned the equalizer on; after that it stays connected.
// Whether this <audio> element already plays through the equalizer (it can't be undone).
export const routed = (audioEl) => connected === audioEl;

export function prepare(audioEl) {
  if (!ctx && isFlat() && !sound.get().leveling) return;
  if (!ctx && !build()) return;
  if (connected !== audioEl) {
    ctx.createMediaElementSource(audioEl).connect(preamp);
    connected = audioEl;
    applyEq();
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
}
