// Metronome click via Web Audio. Beats are scheduled a little ahead on the audio clock,
// so the click stays steady even if the page is busy drawing.

import { beatEvents } from '../../shared/timeline';
import type { Band } from './net';

const LOOKAHEAD_MS = 150;
const TICK_MS = 25;

export class Clicker {
  enabled = false;
  private ctx: AudioContext | null = null;
  private timer: number | undefined;
  private scheduledUntil = 0;
  private seenVersion = -1;
  private pending: { osc: OscillatorNode; at: number }[] = [];

  constructor(private band: Band) {}

  /** Creates/resumes the audio context. Call from a click/tap: browsers only allow audio after one. */
  unlockAudio(): void {
    this.ctx ??= new AudioContext({ latencyHint: 'interactive' });
    void this.ctx.resume();
  }

  enable(): void {
    if (this.enabled) return;
    this.unlockAudio();
    this.enabled = true;
    this.seenVersion = -1;
    this.timer = window.setInterval(() => this.tick(), TICK_MS);
  }

  disable(): void {
    this.enabled = false;
    clearInterval(this.timer);
    this.cancelPending();
  }

  toggle(): void {
    this.enabled ? this.disable() : this.enable();
  }

  private tick() {
    const ctx = this.ctx!;
    const band = this.band;
    const now = band.serverNow();
    if (band.version !== this.seenVersion) {
      // Play/stop/jump happened: forget what was planned and re-plan from now.
      this.seenVersion = band.version;
      this.cancelPending();
      this.scheduledUntil = now;
    }
    const tl = band.timeline();
    if (!tl) return;
    const from = Math.max(this.scheduledUntil, now);
    const to = now + LOOKAHEAD_MS;
    if (to <= from) return;
    // Sound takes outputLatency to reach the ears; start it that much earlier.
    const latency = (ctx.outputLatency || 0) + (ctx.baseLatency || 0);
    for (const ev of beatEvents(tl, band.state, from, to)) {
      const at = ctx.currentTime + (ev.serverTime - now) / 1000 - latency;
      if (at < ctx.currentTime) continue;
      this.beep(at, ev.downbeat ? 1600 : 1000, ev.kind === 'countin' ? 0.5 : 0.7);
    }
    this.scheduledUntil = to;
    const t = ctx.currentTime;
    this.pending = this.pending.filter((p) => p.at > t - 0.1);
  }

  private beep(at: number, freq: number, volume: number) {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(volume, at + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.001, at + 0.06);
    osc.connect(gain).connect(ctx.destination);
    osc.start(at);
    osc.stop(at + 0.07);
    this.pending.push({ osc, at });
  }

  private cancelPending() {
    const t = this.ctx?.currentTime ?? 0;
    for (const p of this.pending) if (p.at > t) p.osc.stop();
    this.pending = [];
  }
}
