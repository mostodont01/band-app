import { describe, expect, it } from 'vitest';
import {
  addToChord,
  deleteEvent,
  enterPitch,
  enterRest,
  ensureBars,
  move,
  nearestPitch,
  previousPitch,
  setDuration,
  setFret,
  shiftPitch,
  toggleTie,
} from './edit';
import { parseBars, writeBars } from './notation';

const q = { dur: 4 as const, dots: 0 as const };
const FULL = 4;

describe('tab input', () => {
  it('types frets, builds chords and overflows into the next bar', () => {
    let bars = ensureBars([], 2);
    let cur = { bar: 0, index: 0 };
    for (const fret of [0, 2, 3, 5]) {
      ({ bars, cursor: cur } = setFret(bars, cur, FULL, q, 6, fret));
      cur = move(bars, cur, 1, FULL, 2);
    }
    expect(cur).toEqual({ bar: 1, index: 0 }); // bar full → next bar
    ({ bars } = setFret(bars, { bar: 0, index: 0 }, FULL, q, 5, 2)); // chord on the first beat
    ({ bars } = setFret(bars, cur, FULL, q, 4, 7));
    expect(writeBars(bars)).toBe('q (2/5 0/6) 2/6 3/6 5/6 | 7/4');
  });
  it('appending to a full bar goes to the next bar', () => {
    const bars = parseBars('w 0/6 | ');
    const r = setFret(ensureBars(bars, 2), { bar: 0, index: 1 }, FULL, q, 6, 3);
    expect(r.cursor).toEqual({ bar: 1, index: 0 });
    expect(writeBars(r.bars)).toBe('w 0/6 | q 3/6');
  });
});

describe('staff input', () => {
  it('picks the nearest octave like MuseScore', () => {
    expect(nearestPitch('B', { step: 'C', alter: 0, octave: 4 })).toEqual({ step: 'B', alter: 0, octave: 3 });
    expect(nearestPitch('D', { step: 'C', alter: 0, octave: 4 })).toEqual({ step: 'D', alter: 0, octave: 4 });
    expect(nearestPitch('G', undefined)).toMatchObject({ octave: 4 });
  });
  it('types letters, chords, accidentals, rests, ties, durations and deletes', () => {
    let bars = ensureBars([], 1);
    let cur = { bar: 0, index: 0 };
    for (const step of ['C', 'E', 'G'] as const) ({ bars, cursor: cur } = enterPitch(bars, cur, FULL, q, nearestPitch(step, previousPitch(bars, cur))));
    bars = addToChord(bars, cur, { step: 'C', alter: 0, octave: 5 });
    bars = shiftPitch(bars, cur, 1); // C5 → C#5
    ({ bars, cursor: cur } = enterRest(bars, cur, FULL, q));
    expect(writeBars(bars)).toBe('q C4 E4 (G4 C#5) r');
    bars = setDuration(bars, { bar: 0, index: 0 }, { dur: 8, dots: 0 });
    bars = toggleTie(bars, { bar: 0, index: 1 });
    expect(writeBars(bars)).toBe('e C4 q E4- (G4 C#5) r');
    ({ bars, cursor: cur } = deleteEvent(bars, cur, true));
    expect(writeBars(bars)).toBe('e C4 q E4- (G4 C#5)');
    expect(cur).toEqual({ bar: 0, index: 3 });
  });
});

describe('cursor', () => {
  it('walks through events and bars', () => {
    const bars = parseBars('h C4 C4 | q D4');
    expect(move(bars, { bar: 0, index: 1 }, 1, FULL, 2)).toEqual({ bar: 1, index: 0 });
    expect(move(bars, { bar: 1, index: 0 }, 1, FULL, 2)).toEqual({ bar: 1, index: 1 }); // append slot
    expect(move(bars, { bar: 1, index: 1 }, 1, FULL, 2)).toEqual({ bar: 1, index: 1 }); // end of section
    expect(move(bars, { bar: 1, index: 0 }, -1, FULL, 2)).toEqual({ bar: 0, index: 1 });
  });
});
