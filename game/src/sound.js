// All sounds are synthesized with Web Audio: no audio files.
export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem('fizzrush.muted') === '1';
    this.musicTimer = null;
  }
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.5;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }
  setMuted(m) {
    this.muted = m;
    localStorage.setItem('fizzrush.muted', m ? '1' : '0');
    if (this.master) this.master.gain.value = m ? 0 : 0.5;
  }
  tone(freq, dur, { type = 'square', vol = 0.2, slide = 0, at = 0 } = {}) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + at;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.02);
  }
  noise(dur, vol = 0.15, at = 0, hp = 1000) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + at;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource(), g = this.ctx.createGain(), f = this.ctx.createBiquadFilter();
    f.type = 'highpass'; f.frequency.value = hp;
    src.buffer = buf; g.gain.value = vol;
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t);
  }
  coin() { this.tone(988, 0.07, { vol: 0.12 }); this.tone(1480, 0.12, { vol: 0.12, at: 0.06 }); }
  jump() { this.tone(300, 0.18, { type: 'triangle', vol: 0.25, slide: 500 }); }
  slide() { this.noise(0.25, 0.12, 0, 2500); }
  swish() { this.noise(0.08, 0.06, 0, 4000); }
  hit() { this.tone(160, 0.35, { type: 'sawtooth', vol: 0.3, slide: -110 }); this.noise(0.2, 0.25, 0, 300); }
  fanfare() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.22, { vol: 0.16, at: i * 0.12 })); }
  over() { [392, 330, 262, 196].forEach((f, i) => this.tone(f, 0.3, { type: 'triangle', vol: 0.22, at: i * 0.2 })); }

  // An original 4-bar loop at 150 BPM: bass, offbeat chords and hats.
  startMusic() {
    if (!this.ctx || this.musicTimer) return;
    const step = 60 / 150 / 2; // eighth notes
    const bass = [45, 45, 57, 45, 48, 48, 60, 48, 43, 43, 55, 43, 50, 50, 52, 55];
    const chords = [[69, 72, 76], [72, 76, 79], [67, 71, 74], [74, 77, 81]];
    const midi = (n) => 440 * 2 ** ((n - 69) / 12);
    let i = 0;
    let next = this.ctx.currentTime + 0.05;
    const tick = () => {
      while (next < this.ctx.currentTime + 0.2) {
        const at = next - this.ctx.currentTime;
        if (i % 2 === 0) this.tone(midi(bass[(i / 2) % 16]), step * 1.6, { type: 'triangle', vol: 0.22, at });
        if (i % 4 === 2) for (const c of chords[Math.floor(i / 16) % 4]) this.tone(midi(c), step * 0.9, { type: 'square', vol: 0.025, at });
        this.noise(0.03, i % 4 === 0 ? 0.05 : 0.025, at, 7000);
        if (i % 8 === 4) this.noise(0.12, 0.12, at, 1200);
        i++; next += step;
      }
    };
    tick();
    this.musicTimer = setInterval(tick, 50);
  }
  stopMusic() { clearInterval(this.musicTimer); this.musicTimer = null; }
}
