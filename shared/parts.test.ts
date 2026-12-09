import { describe, expect, it } from 'vitest';
import { lineupChanges, members, parseLines, personView, rowAt, rowsFor, transposeChord } from './parts';
import { validateSong, type Song } from './song';
import { buildTimeline } from './timeline';

const song = (extra: Partial<Song> = {}): Song => ({
  id: 's',
  title: 'Test',
  bpm: 120,
  timeSignature: [4, 4],
  parts: {
    acoustic: { name: 'Acoustic guitar', notation: 'tab' },
    bass: { name: 'Bass', notation: 'tab' },
    piano: { name: 'Piano', notation: 'staff' },
    vocals: { name: 'Vocals' },
    drums: { name: 'Drums' },
  },
  lineup: { David: ['acoustic'], Vojta: ['bass'], Ondra: ['vocals', 'piano'], Me: ['drums'] },
  sections: [
    { name: 'Verse', bars: 8, lines: '[C]Hello [G]world\n[Am]Second [F]line', view: { piano: ['lyrics'] } },
    { name: 'Solo', bars: 4, lines: '| C | G | Am | F |', view: { acoustic: ['notes'] }, cues: { drums: 'stop on 4' } },
  ],
  ...extra,
});

describe('parseLines', () => {
  it('splits chords out of lyrics and shares bars evenly', () => {
    const lines = parseLines('[C]Hello [G]world\n[Am]Second line', 8);
    expect(lines[0]).toMatchObject({ text: 'Hello world', bar: 0, bars: 4 });
    expect(lines[0].chords).toEqual([{ chord: 'C', at: 0 }, { chord: 'G', at: 6 }]);
    expect(lines[1]).toMatchObject({ bar: 4, bars: 4 });
  });
  it('counts chart cells as bars and honours {n}', () => {
    const lines = parseLines('| C | G Am |\nla la {1}\nmore\nend', 6);
    expect(lines.map((l) => [l.bar, l.bars])).toEqual([[0, 2], [2, 1], [3, 2], [5, 1]]);
    expect(lines[0].barChords).toEqual([['C'], ['G', 'Am']]);
  });
});

describe('views', () => {
  it('gives each person the union of their parts', () => {
    const s = song();
    expect(personView(s, 'Ondra', s.sections[0])).toEqual(['lyrics']); // piano: lyrics only here
    expect(personView(s, 'ondra', s.sections[1])).toEqual(['chords', 'lyrics']);
    expect(personView(s, 'David', s.sections[1])).toEqual(['notes']);
    expect(personView(s, 'Me', s.sections[0])).toEqual(['map']);
    expect(personView(s, 'Nobody', s.sections[0])).toEqual(['map']);
  });
  it('builds rows with headings, cues and bar positions', () => {
    const s = song();
    const tl = buildTimeline(s);
    const drums = rowsFor(s, tl, 'Me');
    expect(drums.map((r) => [r.heading, r.firstBar, r.bars, r.cue])).toEqual([
      ['Verse', 0, 8, undefined],
      ['Solo', 8, 4, 'stop on 4'],
    ]);
    const vojta = rowsFor(s, tl, 'Vojta');
    expect(vojta.map((r) => r.firstBar)).toEqual([0, 4, 8]);
    expect(rowAt(vojta, 5)).toBe(1);
    expect(rowAt(vojta, 11)).toBe(2);
  });
});

describe('line-up', () => {
  it('lists members and who switches', () => {
    const a = song();
    const b = song({ lineup: { David: ['bass'], Vojta: ['acoustic'], Ondra: ['vocals', 'piano'], Me: ['drums'] } });
    expect(members([a, b])).toEqual(['David', 'Vojta', 'Ondra', 'Me']);
    expect(lineupChanges(a, b)).toEqual([
      { person: 'David', from: ['Acoustic guitar'], to: ['Bass'] },
      { person: 'Vojta', from: ['Bass'], to: ['Acoustic guitar'] },
    ]);
  });
  it('rejects unknown parts in the line-up', () => {
    expect(validateSong(song({ lineup: { X: ['banjo'] } }))).toContain('lineup X: unknown part "banjo"');
    expect(validateSong(song())).toEqual([]);
  });
});

describe('transposeChord', () => {
  it('moves roots and bass notes', () => {
    expect(transposeChord('F#m7/C#', 2)).toBe('G#m7/D#');
    expect(transposeChord('Bb', 2)).toBe('C');
    expect(transposeChord('Eb', 1)).toBe('E');
    expect(transposeChord('C', -1)).toBe('B');
    expect(transposeChord('N.C.', 3)).toBe('N.C.');
  });
});
