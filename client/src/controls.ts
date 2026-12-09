// Controls shared by the player and conductor pages: transport buttons, the practice panel
// (transpose, tempo, line mode, text size) and the keyboard / foot-pedal keys.

import type { Clicker } from './click';
import type { Band } from './net';
import { store } from './net';
import type { LineMode } from './stage';

export const settings = {
  get lineMode(): LineMode {
    const v = store.get('band.lineMode');
    return v === 'top' || v === 'smooth' ? v : 'middle';
  },
  set lineMode(v: LineMode) {
    store.set('band.lineMode', v);
  },
  get textSize(): number {
    return Number(store.get('band.textSize')) || 1;
  },
  set textSize(v: number) {
    store.set('band.textSize', String(v));
    applyTextSize();
  },
};

export function applyTextSize(): void {
  document.documentElement.style.setProperty('--text-scale', String(settings.textSize));
}

export class Controls {
  constructor(
    private band: Band,
    private clicker: Clicker,
    private onSettingsChange: () => void,
    /** Conductor: switch the headphone click on whenever play is pressed. */
    private clickOnPlay = false,
  ) {
    applyTextSize();
  }

  play(fromPass?: number): void {
    this.audio();
    this.band.command({ kind: 'play', fromPass });
  }
  stop(): void {
    this.band.command({ kind: 'stop' });
  }
  next(): void {
    this.audio();
    this.band.command({ kind: 'next' });
  }
  /** Pressing play is a user gesture, so audio may start now. */
  private audio() {
    if (this.clickOnPlay) this.clicker.enable();
    else this.clicker.unlockAudio();
  }
  togglePlay(): void {
    if (this.band.state.playing) this.stop();
    else this.play();
  }
  selectRelative(delta: number): void {
    const songs = this.band.songs;
    if (!songs.length) return;
    const i = songs.findIndex((s) => s.id === this.band.state.songId);
    const next = songs[Math.min(songs.length - 1, Math.max(0, i + delta))];
    this.band.command({ kind: 'select', songId: next.id });
  }
  transpose(delta: number): void {
    const t = Math.max(-11, Math.min(11, this.band.state.transpose + delta));
    this.band.command({ kind: 'transpose', semitones: t });
  }
  rate(rate: number): void {
    this.band.command({ kind: 'rate', rate });
  }

  /** Keys: Space play/stop, Esc stop, PageDown / → next song (foot pedal), ↑ ↓ choose song, C click. */
  bindKeys(clickButton: HTMLElement): void {
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.code === 'Space') this.togglePlay();
      else if (e.code === 'Escape') this.stop();
      else if (e.code === 'PageDown' || e.code === 'ArrowRight') this.next();
      else if (e.code === 'ArrowDown') this.selectRelative(1);
      else if (e.code === 'ArrowUp' || e.code === 'PageUp' || e.code === 'ArrowLeft') this.selectRelative(-1);
      else if (e.code === 'KeyC') clickButton.click();
      else return;
      e.preventDefault();
    });
  }

  /** Fills the ⚙ practice panel. */
  buildPanel(root: HTMLElement): () => void {
    root.innerHTML = `
      <h3>Band (everyone sees it)</h3>
      <div class="ctl-row"><span>Key</span><button data-t="-1">♭ −1</button><b class="v-transpose"></b><button data-t="1">♯ +1</button></div>
      <div class="ctl-row"><span>Tempo</span>${[0.7, 0.8, 0.9, 1].map((r) => `<button data-rate="${r}">${r * 100} %</button>`).join('')}</div>
      <h3>This screen</h3>
      <div class="ctl-row"><span>Lines</span>
        <button data-mode="top">playing line on top</button>
        <button data-mode="middle">in the middle</button>
        <button data-mode="smooth">smooth scroll</button></div>
      <div class="ctl-row"><span>Text</span><button data-size="-1">A−</button><b class="v-size"></b><button data-size="1">A+</button></div>`;
    root.querySelectorAll<HTMLButtonElement>('[data-t]').forEach((b) => (b.onclick = () => this.transpose(Number(b.dataset.t))));
    root.querySelectorAll<HTMLButtonElement>('[data-rate]').forEach((b) => (b.onclick = () => this.rate(Number(b.dataset.rate))));
    root.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach(
      (b) =>
        (b.onclick = () => {
          settings.lineMode = b.dataset.mode as LineMode;
          this.onSettingsChange();
          update();
        }),
    );
    root.querySelectorAll<HTMLButtonElement>('[data-size]').forEach(
      (b) =>
        (b.onclick = () => {
          settings.textSize = Math.round(Math.max(0.6, Math.min(2.5, settings.textSize + 0.15 * Number(b.dataset.size))) * 100) / 100;
          this.onSettingsChange();
          update();
        }),
    );
    const update = () => {
      const t = this.band.state.transpose;
      root.querySelector('.v-transpose')!.textContent = t ? `${t > 0 ? '+' : ''}${t}` : '0';
      root.querySelector('.v-size')!.textContent = `${Math.round(settings.textSize * 100)} %`;
      root.querySelectorAll<HTMLButtonElement>('[data-rate]').forEach((b) =>
        b.classList.toggle('on', Number(b.dataset.rate) === this.band.state.rate),
      );
      root.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) =>
        b.classList.toggle('on', b.dataset.mode === settings.lineMode),
      );
    };
    update();
    return update;
  }
}
