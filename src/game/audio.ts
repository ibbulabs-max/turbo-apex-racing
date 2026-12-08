class RacingAudioEngine {
  private ctx: AudioContext | null = null;
  private osc: OscillatorNode | null = null;
  private gain: GainNode | null = null;
  public muted = false;

  public unlock() {
    if (this.muted) return;
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.osc = this.ctx.createOscillator();
      this.gain = this.ctx.createGain();
      this.osc.type = "sawtooth";
      this.osc.frequency.value = 80;
      this.gain.gain.value = 0;
      const filter = this.ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 420;
      this.osc.connect(filter);
      filter.connect(this.gain);
      this.gain.connect(this.ctx.destination);
      this.osc.start();
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
  }

  public updateEngine(speedRatio: number, nitro: boolean, paused: boolean) {
    if (!this.ctx || !this.osc || !this.gain) return;
    const t = this.ctx.currentTime;
    if (this.muted || paused) {
      this.gain.gain.setTargetAtTime(0, t, 0.06);
      return;
    }
    const r = Math.min(1.2, Math.max(0, speedRatio));
    this.osc.frequency.setTargetAtTime(75 + r * 165 + (nitro ? 55 : 0), t, 0.05);
    this.gain.gain.setTargetAtTime(0.018 + r * 0.032, t, 0.05);
  }

  public playChime(notes = [523.25, 783.99]) {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx) return;
    notes.forEach((f, i) => {
      if (!this.ctx) return;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = "sine";
      o.frequency.value = f;
      const s = this.ctx.currentTime + i * 0.08;
      g.gain.setValueAtTime(0.0001, s);
      g.gain.exponentialRampToValueAtTime(0.1, s + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, s + 0.28);
      o.connect(g);
      g.connect(this.ctx.destination);
      o.start(s);
      o.stop(s + 0.3);
    });
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    this.updateEngine(0, false, this.muted);
    return this.muted;
  }
}

export const racingAudio = new RacingAudioEngine();
