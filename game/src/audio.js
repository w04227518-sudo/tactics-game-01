// Tiny WebAudio synth: no assets, everything generated.
let ctx = null;
let muted = false;

function ac() {
  if (!ctx) {
    try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; }
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone(freq, dur, type = 'sine', vol = 0.12, slide = 0, delay = 0) {
  if (muted) return;
  const c = ac(); if (!c) return;
  const t = c.currentTime + delay;
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(c.destination);
  o.start(t); o.stop(t + dur + 0.02);
}

function noise(dur, vol = 0.1, delay = 0, freq = 900) {
  if (muted) return;
  const c = ac(); if (!c) return;
  const t = c.currentTime + delay;
  const len = Math.floor(c.sampleRate * dur);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const ch = buf.getChannelData(0);
  for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = c.createBufferSource(); src.buffer = buf;
  const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq;
  const g = c.createGain(); g.gain.value = vol;
  src.connect(f).connect(g).connect(c.destination);
  src.start(t);
}

export const sfx = {
  select() { tone(660, 0.07, 'triangle', 0.06); },
  move() { noise(0.12, 0.05, 0, 500); },
  hit() { noise(0.16, 0.16, 0, 1400); tone(160, 0.16, 'square', 0.07, -80); },
  crit() { noise(0.22, 0.2, 0, 2200); tone(880, 0.22, 'sawtooth', 0.08, -500); },
  miss() { noise(0.14, 0.07, 0, 2600); },
  heal() { tone(523, 0.18, 'sine', 0.09); tone(784, 0.24, 'sine', 0.09, 0, 0.1); },
  skill() { tone(392, 0.14, 'triangle', 0.1); tone(587, 0.14, 'triangle', 0.1, 0, 0.09); tone(880, 0.22, 'triangle', 0.1, 0, 0.18); },
  death() { tone(220, 0.4, 'sawtooth', 0.08, -160); noise(0.3, 0.08, 0, 400); },
  phase() { tone(440, 0.16, 'triangle', 0.09); tone(660, 0.2, 'triangle', 0.09, 0, 0.12); },
  victory() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.32, 'triangle', 0.11, 0, i * 0.14)); },
  defeat() { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.36, 'triangle', 0.1, 0, i * 0.16)); },
  level() { tone(784, 0.16, 'sine', 0.1); tone(1175, 0.26, 'sine', 0.1, 0, 0.11); },
  explode() { noise(0.55, 0.32, 0, 300); tone(90, 0.5, 'sawtooth', 0.16, -55); noise(0.3, 0.14, 0.05, 1200); },
  poison() { tone(740, 0.2, 'sine', 0.07, -420); tone(520, 0.24, 'sine', 0.06, -300, 0.08); },
  relic() { [659, 880, 1108, 1318].forEach((f, i) => tone(f, 0.3, 'triangle', 0.1, 0, i * 0.09)); },
  promote() { [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, 0.36, 'triangle', 0.11, 0, i * 0.1)); noise(0.4, 0.04, 0, 3200); },
  song() { [392, 494, 587, 784, 587, 784].forEach((f, i) => tone(f, 0.3, 'sine', 0.1, 0, i * 0.11)); },
  nova() { noise(0.45, 0.26, 0, 700); tone(140, 0.45, 'sawtooth', 0.14, 320); tone(880, 0.3, 'triangle', 0.09, -300, 0.05); },
  bell() { tone(1046, 0.7, 'sine', 0.12); tone(1568, 0.5, 'sine', 0.06, 0, 0.02); },
  toggleMute() { muted = !muted; return muted; },
  get muted() { return muted; },
};
