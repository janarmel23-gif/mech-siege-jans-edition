// Synthesized sound effects and a soft ambient music loop (Web Audio, no files).
class AudioEngine {
  ctx: AudioContext | null = null;
  master!: GainNode; sfx!: GainNode; music!: GainNode;
  noise!: AudioBuffer;
  sfxOn = localStorage.getItem('ms.sfx') !== '0';
  musicOn = localStorage.getItem('ms.music') !== '0';
  private last = new Map<string, number>();
  private musicTimer = 0;

  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const C = (window.AudioContext || (window as any).webkitAudioContext);
    if (!C) return;
    this.ctx = new C();
    this.master = this.ctx.createGain(); this.master.gain.value = 0.7; this.master.connect(this.ctx.destination);
    this.sfx = this.ctx.createGain(); this.sfx.gain.value = this.sfxOn ? 0.9 : 0; this.sfx.connect(this.master);
    this.music = this.ctx.createGain(); this.music.gain.value = this.musicOn ? 0.22 : 0; this.music.connect(this.master);
    const len = this.ctx.sampleRate;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.startMusic();
  }
  setSfx(on: boolean) { this.sfxOn = on; localStorage.setItem('ms.sfx', on ? '1' : '0'); if (this.ctx) this.sfx.gain.value = on ? 0.9 : 0; }
  setMusic(on: boolean) { this.musicOn = on; localStorage.setItem('ms.music', on ? '1' : '0'); if (this.ctx) this.music.gain.value = on ? 0.22 : 0; }

  private throttle(k: string, ms: number) { const n = performance.now(); if ((this.last.get(k) ?? 0) + ms > n) return true; this.last.set(k, n); return false; }
  private env(g: GainNode, t: number, a: number, peak: number, dec: number) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec); }
  private tone(type: OscillatorType, f0: number, f1: number, dur: number, vol: number, delay = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    this.env(g, t, 0.005, vol, dur);
    o.connect(g); g.connect(this.sfx); o.start(t); o.stop(t + dur + 0.05);
  }
  private burst(dur: number, vol: number, freq: number, q = 1, type: BiquadFilterType = 'lowpass', delay = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const s = this.ctx.createBufferSource(); s.buffer = this.noise;
    const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(Math.max(40, freq * 0.25), t + dur); f.Q.value = q;
    const g = this.ctx.createGain(); this.env(g, t, 0.004, vol, dur);
    s.connect(f); f.connect(g); g.connect(this.sfx); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
  }

  play(name: string, vol = 1) {
    if (!this.ctx || !this.sfxOn) return;
    switch (name) {
      case 'click': if (this.throttle(name, 40)) return; this.tone('triangle', 900, 600, 0.06, 0.15 * vol); break;
      case 'open': this.tone('sine', 400, 800, 0.12, 0.12 * vol); break;
      case 'error': this.tone('square', 220, 150, 0.18, 0.1 * vol); break;
      case 'build': this.burst(0.15, 0.3 * vol, 1200, 2, 'bandpass'); this.tone('square', 180, 120, 0.12, 0.08 * vol, 0.05); break;
      case 'coin': if (this.throttle(name, 60)) return; this.tone('square', 1200, 1600, 0.06, 0.07 * vol); this.tone('square', 1600, 2000, 0.08, 0.06 * vol, 0.06); break;
      case 'upgrade': [523, 659, 784, 1046].forEach((f, i) => this.tone('triangle', f, f, 0.18, 0.12 * vol, i * 0.08)); break;
      case 'deploy': if (this.throttle(name, 70)) return; this.tone('sine', 300, 120, 0.12, 0.15 * vol); this.burst(0.08, 0.1 * vol, 800); break;
      case 'shot': if (this.throttle(name, 45)) return; this.burst(0.07, 0.12 * vol, 2500, 1, 'highpass'); break;
      case 'cannon': if (this.throttle(name, 60)) return; this.burst(0.25, 0.3 * vol, 600); this.tone('sine', 120, 50, 0.2, 0.2 * vol); break;
      case 'zap': if (this.throttle(name, 60)) return; this.tone('sawtooth', 1800, 300, 0.12, 0.07 * vol); this.burst(0.1, 0.08 * vol, 4000, 3, 'bandpass'); break;
      case 'rocket': if (this.throttle(name, 80)) return; this.burst(0.4, 0.15 * vol, 1500, 0.7, 'bandpass'); break;
      case 'boom': if (this.throttle(name, 60)) return; this.burst(0.6, 0.45 * vol, 900); this.tone('sine', 90, 35, 0.5, 0.35 * vol); break;
      case 'bigboom': this.burst(1.1, 0.6 * vol, 700); this.tone('sine', 70, 25, 0.9, 0.5 * vol); break;
      case 'melee': if (this.throttle(name, 50)) return; this.burst(0.06, 0.15 * vol, 3000, 2, 'bandpass'); this.tone('square', 200, 90, 0.05, 0.05 * vol); break;
      case 'die': if (this.throttle(name, 50)) return; this.tone('sawtooth', 400, 80, 0.25, 0.07 * vol); break;
      case 'spell': this.tone('sine', 300, 1200, 0.4, 0.15 * vol); this.burst(0.5, 0.1 * vol, 3000, 2, 'bandpass'); break;
      case 'ability': [392, 523, 659, 880].forEach((f, i) => this.tone('sawtooth', f, f * 1.01, 0.2, 0.07 * vol, i * 0.05)); this.burst(0.4, 0.15 * vol, 2000, 1, 'bandpass'); break;
      case 'star': [784, 988, 1175].forEach((f, i) => this.tone('triangle', f, f, 0.25, 0.14 * vol, i * 0.09)); break;
      case 'win': [523, 659, 784, 1046, 1318].forEach((f, i) => this.tone('triangle', f, f, 0.35, 0.13 * vol, i * 0.12)); break;
      case 'lose': [392, 349, 311, 262].forEach((f, i) => this.tone('triangle', f, f, 0.35, 0.12 * vol, i * 0.15)); break;
      case 'freeze': this.tone('sine', 2000, 3000, 0.3, 0.06 * vol); this.burst(0.4, 0.1 * vol, 6000, 4, 'highpass'); break;
      case 'chat': this.tone('sine', 880, 1100, 0.08, 0.06 * vol); break;
    }
  }

  // ------------------------------------------------------------ background music
  // A small sequencer: notes are scheduled slightly ahead on the audio clock so
  // timing stays tight even when the page is busy. Each track has drums, bass,
  // a chord pad, an arpeggio and a lead melody, all synthesized.
  track: TrackName = 'menu';
  private bus: GainNode | null = null;
  private reverb: ConvolverNode | null = null;
  private step = 0;
  private nextTime = 0;

  setTrack(name: TrackName) {
    if (name === this.track && this.bus) return;
    this.track = name;
    if (!this.ctx) return;
    // fade the old bus out, start a fresh one so tracks crossfade
    const t = this.ctx.currentTime;
    if (this.bus) { const old = this.bus; old.gain.setTargetAtTime(0.0001, t, 0.4); setTimeout(() => old.disconnect(), 2500); }
    this.bus = this.ctx.createGain();
    this.bus.gain.setValueAtTime(0.0001, t);
    this.bus.gain.setTargetAtTime(1, t + 0.3, 0.6);
    this.bus.connect(this.music);
    if (this.reverb) { const send = this.ctx.createGain(); send.gain.value = 0.35; this.bus.connect(send); send.connect(this.reverb); }
    this.step = 0;
    this.nextTime = t + 0.35;
  }

  private startMusic() {
    if (!this.ctx) return;
    // generated room impulse for a little space around the instruments
    const len = Math.floor(this.ctx.sampleRate * 2.2);
    const ir = this.ctx.createBuffer(2, len, this.ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6); }
    this.reverb = this.ctx.createConvolver(); this.reverb.buffer = ir;
    const wet = this.ctx.createGain(); wet.gain.value = 0.5;
    this.reverb.connect(wet); wet.connect(this.music);
    const t = this.track; this.track = '' as TrackName; this.setTrack(t);
    this.musicTimer = window.setInterval(() => this.schedule(), 25);
  }

  private schedule() {
    if (!this.ctx || !this.bus || this.ctx.state !== 'running') return;
    const T = TRACKS[this.track];
    const sixteenth = 60 / T.bpm / 4;
    if (this.nextTime < this.ctx.currentTime - 0.2) this.nextTime = this.ctx.currentTime + 0.05; // tab was asleep
    while (this.nextTime < this.ctx.currentTime + 0.12) {
      this.playStep(T, this.step, this.nextTime, sixteenth);
      this.nextTime += sixteenth * (this.step % 2 ? 1 - T.swing : 1 + T.swing);
      this.step++;
    }
  }

  private playStep(T: Track, step: number, t: number, sx: number) {
    const bar = Math.floor(step / 16) % T.prog.length, s = step % 16;
    const section = Math.floor(step / (16 * T.prog.length)) % 4; // A A B A
    const chord = T.prog[bar].map(n => T.root * Math.pow(2, n / 12));
    // drums
    if (T.kick[s] === 'x') this.kick(t, T.drumVol);
    if (T.snare[s] === 'x') this.snare(t, T.drumVol * (section === 2 ? 0.8 : 1));
    if (T.hat[s] === 'x' || (T.hat[s] === 'o' && section !== 0)) this.hat(t, T.drumVol * (s % 4 === 2 ? 0.6 : 0.35));
    // bass
    if (T.bass[s] !== '.') { const n = T.bass[s] === '5' ? chord[0] * 1.5 : T.bass[s] === '8' ? chord[0] * 2 : chord[0]; this.voice('bass', n / 2, t, sx * T.bassLen, T.bassVol); }
    // pad on the first beat of every bar
    if (s === 0) for (const f of chord) this.voice('pad', f, t, sx * 16 * 0.98, T.padVol);
    // arpeggio
    if (T.arp && s % T.arpEvery === 0 && section !== 2) { const k = (s / T.arpEvery) % 4; const f = [chord[0], chord[1], chord[2], chord[1]][k] * 2; this.voice('pluck', f, t, sx * 1.6, T.arpVol); }
    // lead melody: a fixed motif per bar, varied in the B section
    const mel = (section === 2 ? T.melodyB : T.melody)[bar % T.melody.length];
    const deg = mel[s];
    if (deg !== undefined && deg !== null) {
      const scale = T.scale;
      const oct = Math.floor(deg / scale.length), idx = ((deg % scale.length) + scale.length) % scale.length;
      const f = T.root * 2 * Math.pow(2, (scale[idx] + 12 * oct) / 12);
      this.voice('lead', f, t, sx * (mel[s + 1] === undefined || mel[s + 1] === null ? 2.6 : 1.3), T.leadVol);
    }
  }

  private voice(kind: 'bass' | 'pad' | 'pluck' | 'lead', f: number, t: number, dur: number, vol: number) {
    const c = this.ctx!, out = this.bus!;
    const g = c.createGain(), fl = c.createBiquadFilter();
    fl.connect(g); g.connect(out);
    const osc = (type: OscillatorType, freq: number, detune = 0) => { const o = c.createOscillator(); o.type = type; o.frequency.value = freq; o.detune.value = detune; o.connect(fl); o.start(t); o.stop(t + dur + 0.6); return o; };
    if (kind === 'bass') {
      osc('triangle', f); osc('square', f, 4);
      fl.type = 'lowpass'; fl.frequency.setValueAtTime(900, t); fl.frequency.exponentialRampToValueAtTime(220, t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.05);
    } else if (kind === 'pad') {
      osc('sawtooth', f, -7); osc('sawtooth', f, 7);
      fl.type = 'lowpass'; fl.frequency.value = 900; fl.Q.value = 0.5;
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + Math.min(0.8, dur * 0.3)); g.gain.setValueAtTime(vol, t + dur * 0.7); g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.4);
    } else if (kind === 'pluck') {
      osc('triangle', f); osc('sine', f * 2);
      fl.type = 'lowpass'; fl.frequency.setValueAtTime(4000, t); fl.frequency.exponentialRampToValueAtTime(600, t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    } else {
      const o = osc('square', f); osc('triangle', f * 2, 3);
      // gentle vibrato on held notes
      const lfo = c.createOscillator(), lg = c.createGain(); lfo.frequency.value = 5.5; lg.gain.value = 6; lfo.connect(lg); lg.connect(o.detune); lfo.start(t + 0.15); lfo.stop(t + dur + 0.6);
      fl.type = 'lowpass'; fl.frequency.value = 2400;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.02); g.gain.setValueAtTime(vol * 0.8, t + dur * 0.6); g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.25);
    }
  }
  private kick(t: number, vol: number) {
    const c = this.ctx!, o = c.createOscillator(), g = c.createGain();
    o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
    g.gain.setValueAtTime(vol * 1.1, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
    o.connect(g); g.connect(this.bus!); o.start(t); o.stop(t + 0.35);
  }
  private snare(t: number, vol: number) {
    const c = this.ctx!, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; f.type = 'bandpass'; f.frequency.value = 1800; f.Q.value = 0.8;
    g.gain.setValueAtTime(vol * 0.7, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    s.connect(f); f.connect(g); g.connect(this.bus!); s.start(t, Math.random() * 0.5); s.stop(t + 0.2);
    const o = c.createOscillator(), og = c.createGain(); o.type = 'triangle'; o.frequency.setValueAtTime(220, t); o.frequency.exponentialRampToValueAtTime(140, t + 0.08);
    og.gain.setValueAtTime(vol * 0.4, t); og.gain.exponentialRampToValueAtTime(0.0001, t + 0.1); o.connect(og); og.connect(this.bus!); o.start(t); o.stop(t + 0.12);
  }
  private hat(t: number, vol: number) {
    const c = this.ctx!, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; f.type = 'highpass'; f.frequency.value = 7500;
    g.gain.setValueAtTime(vol * 0.5, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    s.connect(f); f.connect(g); g.connect(this.bus!); s.start(t, Math.random() * 0.5); s.stop(t + 0.06);
  }
}

type TrackName = 'menu' | 'village' | 'battle';
interface Track {
  bpm: number; swing: number; root: number; scale: number[]; prog: number[][];
  kick: string; snare: string; hat: string; bass: string; bassLen: number;
  melody: (number | null)[][]; melodyB: (number | null)[][];
  arp: boolean; arpEvery: number;
  drumVol: number; bassVol: number; padVol: number; arpVol: number; leadVol: number;
}
const _ = null;
const MAJOR = [0, 2, 4, 5, 7, 9, 11], MINOR = [0, 2, 3, 5, 7, 8, 10];
const TRACKS: Record<TrackName, Track> = {
  // calm, hopeful theme for the login screen
  menu: {
    bpm: 84, swing: 0, root: 146.83, scale: MAJOR, prog: [[0, 4, 7], [-3, 0, 4], [-7, -3, 0], [-5, -1, 2]],
    kick: 'x.......x.......', snare: '................', hat: '..o...o...o...o.', bass: 'x.......x...5...', bassLen: 6,
    melody: [[4, _, _, _, 2, _, _, _, 1, _, _, _, 0, _, _, _], [2, _, _, _, 0, _, _, _, -2, _, _, _, _, _, _, _], [0, _, _, _, 2, _, _, _, 4, _, _, _, 5, _, _, _], [4, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _]],
    melodyB: [[7, _, _, _, 6, _, _, _, 4, _, _, _, 2, _, _, _], [4, _, _, _, 2, _, _, _, 1, _, _, _, _, _, _, _], [0, _, _, _, 1, _, _, _, 2, _, _, _, 4, _, _, _], [2, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _]],
    arp: true, arpEvery: 2, drumVol: 0.25, bassVol: 0.16, padVol: 0.035, arpVol: 0.05, leadVol: 0.035,
  },
  // bright, bouncy outpost theme
  village: {
    bpm: 104, swing: 0.12, root: 130.81, scale: MAJOR, prog: [[0, 4, 7], [7, 11, 14], [9, 12, 16], [5, 9, 12]],
    kick: 'x.......x.x.....', snare: '....x.......x...', hat: 'x.o.x.o.x.o.x.oo', bass: 'x..x..5.x..x..8.', bassLen: 1.6,
    melody: [[4, _, 4, 5, 7, _, 4, _, 2, _, 0, _, 2, _, _, _], [4, _, 4, 5, 7, _, 9, _, 8, _, 7, _, _, _, _, _], [9, _, 8, 7, 5, _, 4, _, 5, _, 7, _, 4, _, _, _], [2, _, 4, _, 3, _, 2, _, 0, _, _, _, _, _, _, _]],
    melodyB: [[7, _, _, 9, 7, _, 5, _, 4, _, _, _, 2, _, 4, _], [5, _, _, 7, 5, _, 4, _, 2, _, _, _, _, _, _, _], [4, _, 5, _, 7, _, 9, _, 11, _, 9, _, 7, _, _, _], [7, _, _, _, 8, _, 9, _, 7, _, _, _, _, _, _, _]],
    arp: true, arpEvery: 2, drumVol: 0.32, bassVol: 0.2, padVol: 0.03, arpVol: 0.045, leadVol: 0.04,
  },
  // driving minor-key battle theme
  battle: {
    bpm: 140, swing: 0, root: 110, scale: MINOR, prog: [[0, 3, 7], [-4, 0, 3], [-2, 2, 5], [-5, -1, 2]],
    kick: 'x...x...x...x.x.', snare: '....x.......x..x', hat: 'xxxxxxxxxxxxxxxx', bass: 'x.xx.xx.x.xx.x8.', bassLen: 0.9,
    melody: [[7, _, _, 7, 6, _, 7, _, 9, _, 7, _, 6, _, 4, _], [3, _, _, _, 4, _, 6, _, 4, _, _, _, _, _, _, _], [5, _, _, 5, 6, _, 7, _, 9, _, 10, _, 9, _, 7, _], [6, _, _, _, 4, _, 6, _, 7, _, _, _, _, _, _, _]],
    melodyB: [[11, _, 10, _, 9, _, 7, _, 9, _, 10, _, 11, _, _, _], [10, _, 9, _, 7, _, 6, _, 7, _, _, _, _, _, _, _], [9, _, 7, _, 6, _, 4, _, 6, _, 7, _, 9, _, _, _], [7, _, _, _, _, _, 6, _, 7, _, _, _, _, _, _, _]],
    arp: true, arpEvery: 1, drumVol: 0.38, bassVol: 0.22, padVol: 0.028, arpVol: 0.03, leadVol: 0.042,
  },
};
export const audio = new AudioEngine();
