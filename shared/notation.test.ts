import { describe, expect, it } from 'vitest';
import {
  barLength,
  checkNotes,
  diatonic,
  midiOf,
  parseBars,
  pitchOf,
  splitLength,
  stavesOf,
  transposeBars,
  transposeTab,
  TUNINGS,
  writeBars,
} from './notation';

describe('parse and write', () => {
  it('reads tab with sticky durations, chords, rests and ties', () => {
    const bars = parseBars('q 0/6 2/6 e 3/6 3/6- q 5/6 | h. (0/6 2/5 2/4) q r');
    expect(bars).toHaveLength(2);
    expect(bars[0].map((e) => e.dur)).toEqual([4, 4, 8, 8, 4]);
    expect(bars[0][3].tie).toBe(true);
    expect(bars[1][0]).toMatchObject({ dur: 2, dots: 1, notes: [{ fret: 0, string: 6 }, { fret: 2, string: 5 }, { fret: 2, string: 4 }] });
    expect(bars[1][1].notes).toEqual([]);
    expect(barLength(bars[0])).toBe(4);
    expect(barLength(bars[1])).toBe(4);
  });
  it('round-trips', () => {
    const text = 'q 0/6 2/6 e 3/6 3/6- q 5/6 | h. (0/6 2/5 2/4) q r';
    expect(writeBars(parseBars(text))).toBe(text);
    const staff = 'q C4 E4 G4 (C4 E4 G4) | w Bb3';
    expect(writeBars(parseBars(staff))).toBe(staff);
  });
  it('reports bad notes and too-long bars', () => {
    expect(() => parseBars('q X9')).toThrow(/not a note/);
    expect(checkNotes('w C4 C4', [4, 4])).toEqual(['bar 1 is too long']);
    expect(checkNotes('q. C4 e C4 q C4 | h C4', [3, 4])).toEqual([]);
  });
  it('piano notes become two staves', () => {
    const st = stavesOf({ rh: 'w C5', lh: 'w C3' }, 'staff');
    expect(st.map((s) => [s.clef, s.label])).toEqual([['treble', 'RH'], ['bass', 'LH']]);
  });
});

describe('pitch', () => {
  it('converts between names and MIDI', () => {
    expect(midiOf({ step: 'C', alter: 0, octave: 4 })).toBe(60);
    expect(pitchOf(61)).toEqual({ step: 'C', alter: 1, octave: 4 });
    expect(pitchOf(61, true)).toEqual({ step: 'D', alter: -1, octave: 4 });
    expect(diatonic({ step: 'E', alter: 0, octave: 4 }) - diatonic({ step: 'C', alter: 0, octave: 4 })).toBe(2);
  });
  it('transposes staff and tab, moving strings when needed', () => {
    const [bar] = transposeBars(parseBars('q C4 1/2'), 2, TUNINGS.guitar);
    expect(writeBars([bar])).toBe('q D4 3/2');
    expect(transposeTab({ string: 6, fret: 0 }, -2, TUNINGS.guitar)).toEqual({ string: 6, fret: 0 }); // can't go lower: clamps
    expect(transposeTab({ string: 5, fret: 1 }, -3, TUNINGS.guitar)).toEqual({ string: 6, fret: 3 });
  });
  it('fills a gap with the fewest rests', () => {
    expect(splitLength(3)).toEqual([{ dur: 2, dots: 1 }]);
    expect(splitLength(2.5)).toEqual([{ dur: 2, dots: 0 }, { dur: 8, dots: 0 }]);
  });
});
