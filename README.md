# Band app

The laptop is the conductor. Every phone/tablet/old notebook in the band opens a web page and shows
the current song section, a blinking metronome, the bar count and what comes next, all in sync.
The full plan (roles, tabs, lyrics, MuseScore import, transpose, kiosk Linux) is in `PLAN.md`.

## Run it

```bash
npm install        # once
npm run dev        # starts the server on port 8080
```

The terminal prints two kinds of address:

- **Conductor** (on the laptop): `http://localhost:8080/conductor.html`
- **Players** (every other device on the same Wi-Fi): `http://<laptop-ip>:8080/`

On the conductor page: **Space** = play/stop, **Esc** = stop, **↑/↓** = choose song, **C** = click on/off,
click a section on the right = play from that section (with count-in). The click plays on the laptop's
audio output (your headphones). Players can switch on **🔈 Click** too, for anyone with earbuds.

## Songs

One YAML file per song in `songs/`. The server reloads them when you save, and every screen updates.
(A visual editor is coming, so hand-editing these won't be needed.)

```yaml
title: Demo Rock Song
bpm: 120
timeSignature: [4, 4]
countInBars: 1
sections:
  - name: Verse
    bars: 8
  - name: Bridge
    bars: 4
    bpm: 100        # tempo change from here on
  - name: Chorus
    bars: 8
    repeat: 2
```

## Other commands

- `npm test`: timing/sync tests
- `npm run typecheck`
- `npm run build && npm start`: production mode (serves the built pages from `dist/`)

## How sync works

Each device measures the difference between its clock and the laptop's (NTP-style pings, keeping
only the fastest round-trips). Pressing play sends one message: *"song X, count-in starts at
laptop-time T"*. Each device then works out the current beat from its own clock, so Wi-Fi lag
doesn't make screens drift, and a device that reconnects jumps straight to the right bar.
