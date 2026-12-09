# Band app

The laptop is the conductor. Every phone/tablet/old notebook in the band opens a web page and shows
the current song section, a blinking metronome, the bar count and what comes next, all in sync.
The full plan (roles, tabs, lyrics, MuseScore import, transpose, kiosk Linux) is in `PLAN.md`.

## Run it

```bash
npm install        # once
npm run dev        # starts the server on port 8080
```

The terminal prints the addresses:

- **Conductor** (on the laptop): `http://localhost:8080/conductor.html`
- **Whole band test view** (on the laptop): `http://localhost:8080/band.html`: the conductor plus
  every person's screen side by side, so you can try changes without any tablet.
- **Players** (every other device on the same Wi-Fi): `http://<laptop-ip>:8080/`, then pick who you are.

Keys (conductor and players): **Space** = play/stop, **Esc** = stop, **→ / PageDown** = next song and
play (a Bluetooth page-turner foot pedal sends these), **↑/↓** = choose song, **C** = click on/off.
Click a section in the map at the bottom to play from there (with count-in). ⚙ on a player (or the
Practice box on the conductor) has key/transpose and practice tempo for everyone, plus line mode
(playing line on top / in the middle / smooth scroll) and text size for that screen.
**🔒 Concert lock** on the conductor: only the laptop can control.

## Songs

One YAML file per song in `songs/`. The server reloads them when you save, and every screen updates.
(A visual editor is coming, so hand-editing these won't be needed.)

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
  Singer:  [vocals, piano]
  Drummer: [drums]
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
every screen shows who switches instruments. `notes` needs the note editor (coming), chords show until then.

## Other commands

- `npm test`: unit tests + a browser test with several screens (needs Playwright's Chromium: `npx playwright install chromium`)
- `npm run typecheck`
- `npm run build && npm start`: production mode (serves the built pages from `dist/`)

## How sync works

Each device measures the difference between its clock and the laptop's (NTP-style pings, keeping
only the fastest round-trips). Pressing play sends one message: *"song X, count-in starts at
laptop-time T"*. Each device then works out the current beat from its own clock, so Wi-Fi lag
doesn't make screens drift, and a device that reconnects jumps straight to the right bar.
