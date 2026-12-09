// Note input logic for the editor, MuseScore style, without any DOM (tested on its own).
// The cursor points at an event in a bar, or at the empty slot after the last one ("append").

import { barLength, diatonic, evLength, isTab, midiOf, pitchOf, type Bar, type DurValue, type NoteEvent, type Pitch, type TabNote } from './notation';

export interface Cursor {
  bar: number;
  /** Event index; === bar length means "after the last event" (new notes go there). */
  index: number;
}

export interface Input {
  dur: DurValue;
  dots: 0 | 1;
}

const clone = (bars: Bar[]): Bar[] => bars.map((b) => b.map((e) => ({ ...e, notes: e.notes.map((n) => ({ ...n })) })));

/** Makes sure bars[0 … count-1] exist. */
export function ensureBars(bars: Bar[], count: number): Bar[] {
  const out = clone(bars);
  while (out.length < count) out.push([]);
  return out;
}

/** Drops empty bars at the end (keeps the stored text short). */
export function trimBars(bars: Bar[]): Bar[] {
  const out = [...bars];
  while (out.length && out[out.length - 1].length === 0) out.pop();
  return out;
}

/**
 * Where a new note goes: the event under the cursor, or the append slot. If the append slot's bar
 * is already full, the cursor moves on to the start of the next bar.
 */
export function targetOf(bars: Bar[], cur: Cursor, full: number, len: number): Cursor {
  const bar = bars[cur.bar] ?? [];
  if (cur.index < bar.length) return cur;
  if (barLength(bar) + len > full + 1e-6 && cur.bar + 1 < bars.length) return { bar: cur.bar + 1, index: 0 };
  return { bar: cur.bar, index: bar.length };
}

interface Result {
  bars: Bar[];
  cursor: Cursor;
}

/** Puts notes into the event at the cursor (replacing its notes), or a new event at the append slot. */
function place(bars: Bar[], cur: Cursor, full: number, input: Input, notes: (old: NoteEvent | undefined) => NoteEvent['notes']): Result {
  const out = clone(bars);
  const at = targetOf(out, cur, full, evLength(input));
  const bar = out[at.bar];
  const old = bar[at.index];
  if (old) old.notes = notes(old);
  else bar.push({ dur: input.dur, dots: input.dots, notes: notes(undefined) });
  return { bars: out, cursor: at };
}

/** Tab: sets the fret on one string of the event at the cursor (other strings stay: chords). */
export function setFret(bars: Bar[], cur: Cursor, full: number, input: Input, string: number, fret: number): Result {
  return place(bars, cur, full, input, (old) => {
    const others = (old?.notes ?? []).filter((n) => isTab(n) && n.string !== string);
    return [...others, { string, fret }].sort((a, b) => (a as TabNote).string - (b as TabNote).string);
  });
}

/** Tab: removes the note on one string (the event becomes a rest when it was the last one). */
export function clearString(bars: Bar[], cur: Cursor, string: number): Bar[] {
  const out = clone(bars);
  const ev = out[cur.bar]?.[cur.index];
  if (ev) ev.notes = ev.notes.filter((n) => !(isTab(n) && n.string === string));
  return out;
}

/** The octave of `step` closest to the previous pitch (how MuseScore picks it when you type a letter). */
export function nearestPitch(step: Pitch['step'], prev: Pitch | undefined, fallbackOctave = 4): Pitch {
  if (!prev) return { step, alter: 0, octave: fallbackOctave };
  const target = diatonic(prev);
  let best: Pitch = { step, alter: 0, octave: prev.octave };
  for (const oct of [prev.octave - 1, prev.octave, prev.octave + 1]) {
    const p: Pitch = { step, alter: 0, octave: oct };
    if (Math.abs(diatonic(p) - target) < Math.abs(diatonic(best) - target)) best = p;
  }
  return best;
}

/** Staff: the pitch before the cursor (for choosing octaves), searching backwards. */
export function previousPitch(bars: Bar[], cur: Cursor): Pitch | undefined {
  for (let b = cur.bar; b >= 0; b--) {
    const bar = bars[b] ?? [];
    for (let i = b === cur.bar ? Math.min(cur.index, bar.length) - 1 : bar.length - 1; i >= 0; i--) {
      const p = bar[i].notes.filter((n): n is Pitch => !isTab(n));
      if (p.length) return p[p.length - 1];
    }
  }
  return undefined;
}

/** Staff: types a letter. Replaces the event at the cursor (or appends) and moves after it. */
export function enterPitch(bars: Bar[], cur: Cursor, full: number, input: Input, pitch: Pitch): Result {
  const r = place(bars, cur, full, input, () => [pitch]);
  return { bars: r.bars, cursor: { bar: r.cursor.bar, index: r.cursor.index + 1 } };
}

/** Staff: adds a pitch to the chord just before the cursor (Shift + letter). */
export function addToChord(bars: Bar[], cur: Cursor, pitch: Pitch): Bar[] {
  const out = clone(bars);
  const ev = eventBefore(out, cur);
  if (ev && !ev.notes.some((n) => !isTab(n) && midiOf(n) === midiOf(pitch))) {
    ev.notes = [...ev.notes, pitch].sort((a, b) => midiOf(a as Pitch) - midiOf(b as Pitch));
  }
  return out;
}

function eventBefore(bars: Bar[], cur: Cursor): NoteEvent | undefined {
  const bar = bars[cur.bar] ?? [];
  if (cur.index > 0) return bar[cur.index - 1];
  return bars[cur.bar - 1]?.[bars[cur.bar - 1].length - 1];
}

/** Staff: moves the last note of the event before the cursor by semitones (↑ ↓, Ctrl = octave). */
export function shiftPitch(bars: Bar[], cur: Cursor, semitones: number, index?: number): Bar[] {
  const out = clone(bars);
  const ev = index === undefined ? eventBefore(out, cur) : out[cur.bar]?.[index];
  if (!ev || !ev.notes.length) return out;
  const k = ev.notes.length - 1;
  const n = ev.notes[k] as Pitch;
  ev.notes[k] = pitchOf(midiOf(n) + semitones, semitones < 0);
  return out;
}

/** Rest at the cursor (replaces the event or appends one). Moves after it. */
export function enterRest(bars: Bar[], cur: Cursor, full: number, input: Input): Result {
  const r = place(bars, cur, full, input, () => []);
  return { bars: r.bars, cursor: { bar: r.cursor.bar, index: r.cursor.index + 1 } };
}

/** Changes the length of the event at the cursor. */
export function setDuration(bars: Bar[], cur: Cursor, input: Input): Bar[] {
  const out = clone(bars);
  const ev = out[cur.bar]?.[cur.index];
  if (ev) {
    ev.dur = input.dur;
    ev.dots = input.dots;
  }
  return out;
}

export function toggleTie(bars: Bar[], cur: Cursor): Bar[] {
  const out = clone(bars);
  const ev = out[cur.bar]?.[cur.index] ?? eventBefore(out, cur);
  if (ev) ev.tie = !ev.tie || undefined;
  return out;
}

/** Deletes the event at the cursor (Delete) or before it (Backspace). */
export function deleteEvent(bars: Bar[], cur: Cursor, before: boolean): Result {
  const out = clone(bars);
  let at = cur;
  if (before) {
    if (cur.index > 0) at = { bar: cur.bar, index: cur.index - 1 };
    else return { bars: out, cursor: cur };
  }
  const bar = out[at.bar];
  if (!bar || at.index >= bar.length) return { bars: out, cursor: cur };
  bar.splice(at.index, 1);
  return { bars: out, cursor: at };
}

/** → / ←: next or previous event; at a full bar's end it jumps into the next bar. */
export function move(bars: Bar[], cur: Cursor, dir: 1 | -1, full: number, barCount: number): Cursor {
  const len = (b: number) => (bars[b] ?? []).length;
  const hasSlot = (b: number) => barLength(bars[b] ?? []) < full - 1e-6;
  if (dir > 0) {
    if (cur.index < len(cur.bar) - 1 || (cur.index === len(cur.bar) - 1 && hasSlot(cur.bar))) return { bar: cur.bar, index: cur.index + 1 };
    return cur.bar + 1 < barCount ? { bar: cur.bar + 1, index: 0 } : { bar: cur.bar, index: len(cur.bar) };
  }
  if (cur.index > 0) return { bar: cur.bar, index: Math.min(cur.index, len(cur.bar)) - 1 };
  if (cur.bar === 0) return cur;
  const b = cur.bar - 1;
  return { bar: b, index: hasSlot(b) ? len(b) : Math.max(0, len(b) - 1) };
}
