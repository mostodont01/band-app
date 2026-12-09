// NTP-style clock sync. The client sends its time t0, the server answers with its time ts,
// the client notes the arrival time t1. Assuming the trip is symmetric:
//   offset = ts - (t0 + t1) / 2      (server clock = client clock + offset)
// Samples with the smallest round-trip are the most trustworthy, so we keep a window of recent
// samples and use the median offset of the fastest few. Wi-Fi spikes are simply ignored.

export interface ClockSample {
  offset: number;
  rtt: number;
}

export class ClockSync {
  private samples: ClockSample[] = [];
  private best: number | null = null;

  constructor(private windowSize = 30, private useFastest = 5) {}

  addSample(t0: number, ts: number, t1: number): void {
    const rtt = t1 - t0;
    if (rtt < 0) return;
    this.samples.push({ offset: ts - (t0 + t1) / 2, rtt });
    if (this.samples.length > this.windowSize) this.samples.shift();
    const fastest = [...this.samples].sort((a, b) => a.rtt - b.rtt).slice(0, this.useFastest);
    const offsets = fastest.map((s) => s.offset).sort((a, b) => a - b);
    this.best = offsets[Math.floor(offsets.length / 2)];
  }

  get synced(): boolean {
    return this.best !== null;
  }

  /** Estimated server-minus-client offset in ms (0 until the first sample). */
  get offset(): number {
    return this.best ?? 0;
  }

  /** Round-trip of the fastest recent sample, a rough quality indicator. */
  get bestRtt(): number | null {
    return this.samples.length ? Math.min(...this.samples.map((s) => s.rtt)) : null;
  }

  reset(): void {
    this.samples = [];
    this.best = null;
  }
}
