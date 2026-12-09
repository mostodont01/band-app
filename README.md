# Band app

The laptop is the conductor. Every phone/tablet/old notebook in the band opens a web page and shows
the current song section, a blinking metronome, the bar count and what comes next, all in sync.
The full plan (roles, tabs, lyrics, MuseScore import, transpose, kiosk Linux) is in `PLAN.md`.

## Run it

**As an app:** run `desktop/install.sh` once, then start **Band** from the app menu. It starts the
server by itself (or uses one already running from `npm run dev`) and has a sidebar:
**Stage** (the conductor), **Editor** (songs and notes), **Whole band** (every screen side by side).
All three stay loaded, so the click keeps playing while you edit. Players scan the QR code in the
sidebar. **PageDown** = next song from any view (a Bluetooth page-turner foot pedal sends it).

**In a terminal:**

```bash
npm install        # once
npm run dev        # starts the server on port 8080
```

- **Conductor** (on the laptop): `http://localhost:8080/conductor.html`
- **Song editor**: `http://localhost:8080/editor.html`
- **Whole band test view**: `http://localhost:8080/band.html`
- **Players** (every other device on the same Wi-Fi): `http://<laptop-ip>:8080/`, then pick who you are.

Keys (conductor and players): **Space** = play/stop, **Esc** = stop, **→ / PageDown** = next song and
play (a Bluetooth page-turner foot pedal sends these), **↑/↓** = choose song, **C** = click on/off.
Click a section in the map at the bottom to play from there (with count-in). ⚙ on a player (or the
Practice box on the conductor) has key/transpose and practice tempo for everyone, plus line mode
(playing line on top / in the middle / smooth scroll) and text size for that screen.
**🔒 Concert lock** on the conductor: only the laptop can control.

## Song editor

Everything is edited in the **Editor**: song settings, parts (tab / staff / no notes, strings,
what each part shows by default), who plays what, sections (bars, repeats, tempo or time
signature changes, cues, what each part shows in that section), chords + lyrics, and notes.
Changes save by themselves (Ctrl+S saves at once), Ctrl+Z / Ctrl+Y undo and redo, and every
screen in the band updates live. The old file is kept in `songs/.backup/` before each save;
deleted songs go to `songs/.trash/`.

**Note editor** (like MuseScore's note input, keyboard first; click to place the cursor):

| | Tab (guitars, bass) | Staff (piano) |
|---|---|---|
| Enter | ↑ ↓ pick the string, type the fret (two quick digits = 12); → next note | A–G (nearest octave), Shift+A–G adds to the chord |
| Pitch | type another fret | ↑ ↓ semitone, Ctrl+↑ ↓ octave |
| Length | Shift+7 whole … Shift+5 quarter, Shift+4 eighth … Shift+2 32nd | 7 whole … 5 quarter, 4 eighth … 2 32nd |
| Both | `.` dot · R rest · + tie · Backspace / Delete remove · ← → move · Ctrl+C / Ctrl+V copy a bar ||

Piano has a right-hand and a left-hand staff. A MIDI keyboard works for piano in Chrome.
Bars that are too long are marked red. Notes show on a player's screen where that part's view
includes **notes** (4 bars per line, the note being played lights up, lyrics under them).

## Songs

One YAML file per song in `songs/` (the editor writes them; hand-editing works too and the server
reloads on save).

```yaml
title: Demo Rock Song
bpm: 120
timeSignature: [4, 4]
parts:                       # the parts of this song
  acoustic: { name: Acoustic guitar, notation: tab }
  bass:     { name: Bass, notation: tab }
  vocals:   { name: Vocals }
  piano:    { name: Piano, notation: staff, view: [chords] }
  drums:    { name: Drums }
lineup:                      # who plays what in THIS song (people, not instruments)
  David:   [acoustic]
  Vojta:   [bass]
  Martin:  [vocals, piano]
  Oto: [drums]
sections:
  - name: Verse
    bars: 8
    lines: |                 # "[C]lyrics" lines and/or "| C | G |" chord charts (one cell = one bar)
      [C]Lights are low and the [G]room is loud
      [Am]Somebody counts us [F]in
    view: { piano: [lyrics] }   # this section only: the singer just sings
    cues: { drums: crash on 1 }
  - name: Bridge
    bars: 4
    bpm: 100                 # tempo change from here on
    cue: everyone quiet
    lines: "| Am | Am | F | G |"
```

**Views**: each part shows a mix of `map` (sections + bar boxes), `chords`, `lyrics`, `notes`.
Defaults: drums → map, vocals → lyrics, everything else → chords; set `view:` on a part for the
whole song or per section. A person sees all layers of their parts. Lyric lines share the section's
bars evenly; end a line with `{2}` to make it last 2 bars. When the line-up changes between songs,
every screen shows who switches instruments.

Notes are stored per section and part as short text:

```yaml
    notes:
      bass: q 0/3 0/3 3/3 5/3 | h 1/4 e 3/4 5/4 q 7/4   # fret/string, string 1 = highest
      piano:
        rh: q C4 E4 G4 (C4 E4 G4) | w Bb3               # pitch + octave, (…) = chord
        lh: h C3 G2 | w C3
```

Durations `w h q e s t` (whole … 32nd, `.` = dotted) stay until changed; `r` = rest, `-` after a
note = tie.

## Other commands

- `npm test`: unit tests + browser tests (several screens, typing notes in the editor; needs Playwright's Chromium: `npx playwright install chromium`)
- `cd desktop && uv run pytest`: desktop app tests (headless)
- `npm run typecheck`
- `npm run build && npm start`: production mode (serves the built pages from `dist/`)

## How sync works

Each device measures the difference between its clock and the laptop's (NTP-style pings, keeping
only the fastest round-trips). Pressing play sends one message: *"song X, count-in starts at
laptop-time T"*. Each device then works out the current beat from its own clock, so Wi-Fi lag
doesn't make screens drift, and a device that reconnects jumps straight to the right bar.
