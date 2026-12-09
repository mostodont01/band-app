// The big on-stage display shared by player and conductor pages: beat blinker, beat dots,
// current section, bar counter, "next section" warning and the song structure list.
// Drawn every animation frame, but only touches the DOM when something actually changed
// (keeps old school notebooks smooth).

import { positionAt, type Position, type Timeline } from '../../shared/timeline';
import type { Band } from './net';

export interface StageOptions {
  /** Called when a section in the structure list is clicked (conductor: play from there). */
  onPassClick?: (passIndex: number) => void;
}

export class StageView {
  private el = {
    blinker: div('blinker'),
    dots: div('dots'),
    section: div('section-name'),
    bar: div('bar-count'),
    next: div('next'),
    list: el('ol', 'structure'),
  };
  private builtFor: Timeline | undefined;
  private shown: Record<string, string> = {};
  private dotCount = -1;
  private activePass = -2;

  constructor(root: HTMLElement, private band: Band, private opts: StageOptions = {}) {
    const main = div('stage-main');
    main.append(this.el.blinker, this.el.dots, this.el.section, this.el.bar, this.el.next);
    root.append(main, this.el.list);
    const loop = () => {
      this.frame();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  private frame() {
    const band = this.band;
    const song = band.song;
    const tl = band.timeline(song);
    if (tl !== this.builtFor) this.buildList(tl);
    if (!song || !tl) {
      this.set('section', song === undefined && band.songs.length === 0 ? 'No songs loaded' : '');
      this.set('bar', '');
      this.set('next', '');
      this.setDots(0, -1);
      this.blink(0, false);
      return;
    }
    const pos: Position = positionAt(tl, band.state, band.serverNow());
    switch (pos.phase) {
      case 'stopped':
      case 'waiting':
        this.set('section', pos.phase === 'waiting' ? 'Get ready…' : song.title);
        this.set('bar', pos.phase === 'waiting' ? '' : `${tl.passes.length} sections · ${song.bpm} BPM`);
        this.set('next', '');
        this.setDots(tl.bars[0]?.beats ?? 4, -1);
        this.blink(0, false);
        this.setActive(-1);
        break;
      case 'countin': {
        const perBar = tl.bars[0] ? Math.max(1, beatsPerBarAtStart(tl, band.state.startSongTime)) : 4;
        const first = tl.passes.find((p) => p.start >= band.state.startSongTime - 1e-9);
        this.set('section', `${(pos.beat % perBar) + 1}`);
        this.set('bar', 'count-in');
        this.set('next', first ? `FIRST: ${passLabel(first)}` : '');
        this.setDots(perBar, pos.beat % perBar);
        this.blink(pos.beatPhase, pos.beat % perBar === 0);
        this.setActive(-1);
        break;
      }
      case 'playing': {
        const pass = tl.passes[pos.bar.passIndex];
        const nextPass = tl.passes[pos.bar.passIndex + 1];
        const barsLeft = pass.bars - pos.bar.barInPass; // including the current bar
        this.set('section', passLabel(pass));
        this.set('bar', `bar ${pos.bar.barInPass + 1} / ${pass.bars}`);
        if (!nextPass) this.set('next', barsLeft === 1 ? 'LAST BAR' : `end in ${barsLeft}`);
        else if (barsLeft === 1) this.set('next', `▶ ${passLabel(nextPass)}`);
        else this.set('next', `next: ${passLabel(nextPass)} in ${barsLeft}`);
        this.el.next.classList.toggle('soon', barsLeft === 1);
        this.setDots(pos.bar.beats, pos.beat);
        this.blink(pos.beatPhase, pos.beat === 0);
        this.setActive(pos.bar.passIndex);
        break;
      }
      case 'ended':
        this.set('section', 'End');
        this.set('bar', song.title);
        this.set('next', '');
        this.setDots(0, -1);
        this.blink(0, false);
        this.setActive(-1);
        break;
    }
  }

  private set(key: keyof StageView['el'], text: string) {
    if (this.shown[key] === text) return;
    this.shown[key] = text;
    this.el[key].textContent = text;
    if (key === 'next' && !text) this.el.next.classList.remove('soon');
  }

  private blink(beatPhase: number, downbeat: boolean) {
    // Flash at the start of each beat and fade out over the first ~third of it.
    const v = Math.max(0, 1 - beatPhase * 3);
    const key = `${v.toFixed(2)}|${downbeat}`;
    if (this.shown.blink === key) return;
    this.shown.blink = key;
    this.el.blinker.style.opacity = String(0.08 + 0.92 * v);
    this.el.blinker.classList.toggle('downbeat', downbeat);
  }

  private setDots(count: number, active: number) {
    if (count !== this.dotCount) {
      this.dotCount = count;
      this.el.dots.replaceChildren(...Array.from({ length: count }, () => div('dot')));
      this.shown.dot = '';
    }
    const key = String(active);
    if (this.shown.dot === key) return;
    this.shown.dot = key;
    [...this.el.dots.children].forEach((d, i) => d.classList.toggle('on', i === active));
  }

  private buildList(tl: Timeline | undefined) {
    this.builtFor = tl;
    this.activePass = -2;
    this.el.list.replaceChildren(
      ...(tl?.passes ?? []).map((p, i) => {
        const li = el('li', 'pass');
        li.innerHTML = `<span class="pass-name"></span><span class="pass-bars"></span>`;
        li.children[0].textContent = passLabel(p);
        li.children[1].textContent = `${p.bars} bars${p.bpm !== tl!.passes[i - 1]?.bpm && i > 0 ? ` · ${p.bpm} BPM` : ''}`;
        if (this.opts.onPassClick) {
          li.classList.add('clickable');
          li.title = 'Play from here';
          li.onclick = () => this.opts.onPassClick!(i);
        }
        return li;
      }),
    );
  }

  private setActive(passIndex: number) {
    if (passIndex === this.activePass) return;
    this.activePass = passIndex;
    [...this.el.list.children].forEach((li, i) => {
      li.classList.toggle('active', i === passIndex);
      li.classList.toggle('done', passIndex >= 0 && i < passIndex);
    });
    const active = this.el.list.children[passIndex] as HTMLElement | undefined;
    active?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
}

function passLabel(p: { name: string; pass: number; passes: number }): string {
  return p.passes > 1 ? `${p.name} (${p.pass}/${p.passes})` : p.name;
}

function beatsPerBarAtStart(tl: Timeline, songTime: number): number {
  const bar = tl.bars.find((b) => b.start >= songTime - 1e-9) ?? tl.bars[0];
  return bar.beats;
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  return e;
}
export const div = (cls?: string) => el('div', cls);
