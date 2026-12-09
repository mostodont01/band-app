# Band Stage Display — plan

## Context
The band forgets parts mid-gig; everyone scrolls phones by hand (guitarists/singer/pianist use the
Tabs app, the drummer plays Songsterr into earbuds for click). Some songs live only in their heads.
When the drummer isn't playing, the band loses tempo. Goal: the drummer's **Linux laptop is the
conductor**. Every musician's screen (phones + ~30 recycled school notebooks/tablets) shows *their*
part (drum tab / guitar tab+chords / keys / lyrics+phrasing), auto-scrolls in time, shows a big
blinking visual metronome, and the drummer gets click + spoken cues ("verse", "bridge in 2") in-ear.
User wants it built for them ("just make it work"). `~/Programming/Band-app` is empty — greenfield.

## Decisions (2026-12-09, after the open-day concert)
For practice as much as for concerts.
- **People, not instruments.** The band: David and Vojta (guitars / bass, they swap), Martin (vocals + piano),
  Oto (drums, runs the laptop).
  A song has **parts** (acoustic guitar, electric guitar, bass, piano, vocals, drums); each song has a
  **line-up** saying who plays which part(s). Line-ups change between songs (David acoustic + Vojta bass
  in one, Vojta electric + David bass in another, sometimes both guitars). Between songs every screen
  shows the switch ("Vojta → bass"). One person can have several parts (vocals + piano).
- **Views are per part and per section**: any mix of *map* (structure only), *chords*, *lyrics*,
  *notes*. Guitar: chords in the verse, notes for the riff/solo; bass: chords to improvise or fixed notes;
  singer-pianist: lyrics + piano staff, or lyrics only; drums: mostly the map + short cues ("stop on 4").
  Defaults per part per song, overrides per section; each player can change the view on their device.
- **Notation**: guitars and bass read **tab**, piano reads **staff**. The band writes the notes themselves
  (and changes them on the spot), so editing in the app matters more than importing; note-OCR and
  MuseScore import are extras. Transposing (moving a song up/down) must not need rewriting.
- **Line turns**: notes shown as ~3 lines; the line being played sits at the top or in the middle
  (a device setting), and the lines move up at the end of a line. Smooth scroll as another option.
- **Screen frame** (same for everyone): song name, section + bar, "next: X in N bars", song map strip,
  beat shown big (screen-edge flash, strong on beat 1, big beat number) without taking space from the notes.
- **Control at practice**: the drummer controls, but anyone can too (jump, loop, again from here);
  a concert setting can lock control to the drummer. A player can also practise alone on their device.
- **Drummer**: acoustic kit; in-ears get only click + spoken cues (no band mix). At practice the
  laptop is the control. On stage: one button = **next song** (loads it and starts the count-in).
  Bound to PageDown / → so a cheap Bluetooth page-turner foot pedal works with no DIY; a Pico pad later if wanted.
- **Editor**: a lightweight MuseScore of our own: only what the band needs (tab for guitars/bass,
  staff for piano, chords, lyrics, sections), fast to change on the spot.
- **Build order**: (a) people, line-ups, views, chords/lyrics/map → (b) tab editor → (c) piano staff editor.
- **Desktop app (2026-12-09)**: PySide6 + QML window ("Band" in the app menu) that starts the server
  and switches between Stage, Editor and Whole band; the editor is the main way to make songs.

## Status (2026-12-09)
Done: (a), (b), (c) and the desktop app: screens by person, line-ups + switch banner, views,
chords/lyrics/map, tab + piano staff notes (VexFlow) with the current note lit, song editor with
a keyboard note editor (MuseScore-like), autosave + undo, practice controls, concert lock, next-song
key, whole-band test page, browser + desktop tests, CI.
Next ideas: spoken cues in the drummer's in-ears, a setlist (song order + next song), playing the
notes back in the editor, ties/slides/bends/palm mutes in tab, MuseScore / note-OCR import, kiosk tablets.

## Architecture
```
 Laptop (Linux)                                  Stage devices (any browser / kiosk)
 ┌────────────────────────────┐  own Wi-Fi     ┌──────────────────────────────┐
 │ Node + TypeScript server    │  router        │ Player page                  │
 │  - song library + setlists  │ ◄─WebSocket──► │  - choose role (remembered)  │
 │  - transport state          │                │  - renders own part          │
 │  - clock-sync endpoint      │                │  - auto-scroll from synced   │
 │  - serves web app (Vite)    │                │    clock; beat blinker;      │
 │ Conductor page (on laptop)  │                │    "NEXT: CHORUS in 4 bars"  │
 │  - play/stop/next, editor   │                └──────────────────────────────┘
 │  - Web Audio: click + voice │──► drummer headphones
 │    cues, sample-accurate    │
 └────────────────────────────┘
```
- **Clients are web pages** → phones, tablets and old notebooks with zero install.
- **Shared-clock sync**: clients NTP-style ping the server to estimate clock offset (few ms on LAN).
  Server broadcasts `{song, startAt: serverTime, tempoMap}`; each client computes its position each frame.
  Wi-Fi jitter is irrelevant; a rejoining device jumps straight to the right bar.
- **Audio** generated in the conductor page with Web Audio (precise scheduling), output to the laptop's
  headphone jack. Voice cues are pre-rendered clips (recorded by the user or offline TTS, e.g. Piper).
- **Tempo help for the band**: visual blinker on every screen + optional click on any device
  (per-device toggle) for players with earbuds, so tempo holds when the drummer is out.
- **Own Wi-Fi router** at gigs; server reachable as `band.local` (mDNS) or fixed IP.

## Song format & getting songs in
No scraping of Songsterr/Tabs (their content is copyrighted and behind their apps). Instead:
- **Native song file** (`songs/<name>.yaml`): title, tempo (+ tempo changes), time signature, count-in,
  ordered **sections** (name, bars, repeats) and per-role content per section:
  chords/lyrics text (ChordPro-like, with phrasing marks), optional notes for each role.
  This covers the "in our heads" songs fast: sketch structure + chords + lyrics in minutes.
- **Optional full tabs**: attach a Guitar Pro / MusicXML file (made in TuxGuitar/MuseScore/Guitar Pro,
  or downloaded where the source allows); rendered with **alphaTab**, each role shows its own track
  (incl. drum tab), cursor driven by our synced clock.
- **Built-in visual song editor (the main way to make songs, no hand-writing YAML)**: a form/timeline
  UI on the laptop: add sections (verse/chorus/bridge…), set bars & repeats, tap-tempo, type chords
  and lyrics per section, preview the playback. The file format is only the storage underneath.
- **MuseScore import**: accept `.mscz` uploads; the server converts them with MuseScore's command line
  (`mscore -o song.musicxml song.mscz`, MuseScore must be installed on the laptop) and renders them
  with alphaTab. MusicXML / Guitar Pro files are accepted directly. So MuseScore (free) can be used
  as the "real" notation editor for full tabs/sheet music, and our editor adds sections/cues on top.

## Live transpose
Transpose control (± semitones) on the conductor page, applied to everyone live, plus an optional
per-device override (e.g. a capo for one guitarist). Chords in native songs are transposed as text;
alphaTab scores are transposed in the renderer. Drum parts are unaffected. Saved per song if wanted.

## Gig mode & practice mode
Built for rehearsals as much as for gigs:
- **Jump to section**: click any section (or pick one from the list on the conductor page) → short
  count-in → everyone starts from there.
- **Repeat**: loop the whole song or one section until switched off.
- **Practice tempo**: play at e.g. 80% speed; screens, click and cues all follow.
- Gig mode = setlist flow with auto-advance to the next song; practice mode = the controls above stay visible.

## Control
Transport actions (play/stop, next/prev song, jump/loop section, "hold/next section" for vamps) are bound to **keyboard
keys** on the conductor page, plus **Web MIDI** input. A DIY pedal or hit pad then just works if it
acts as a USB keyboard (Arduino Pro Micro / Pi Pico) or MIDI device (e.g. a pad on an e-drum module).

## Stage devices (kiosk Linux) — later phase
Minimal Debian + `cage` (Wayland kiosk) + Chromium `--kiosk http://band.local:8080`, autologin,
no screen blanking, Wi-Fi preconfigured. Build on one machine, then clone the image. Check per model:
touch, rotation, Wi-Fi chipset, and 32-bit-only UEFI on cheap Atom tablets (common pitfall).

## Milestones
1. Server + player page: clock sync, transport, beat blinker + bar counter on several devices.
2. Conductor page: Web Audio click, count-in, voice cues, setlist, key/MIDI bindings,
   jump-to-section, loop song/section, practice tempo.
3. Native song format + rendering per role (sections, chords, lyrics, highlighted current bar/line, auto-scroll), live transpose.
4. Visual song editor on the laptop.
5. alphaTab integration: MuseScore `.mscz` (via CLI conversion), MusicXML, Guitar Pro (drums + guitar + keys tracks), transpose.
6. Kiosk image for the recycled machines.
7. Nice-to-haves: DIY pedal firmware, dark/large-font stage mode, backing tracks.

## Verification
- `npm run dev` on laptop; open player on laptop + phone + one notebook; hit play:
  blinkers visibly aligned with the headphone click; Wi-Fi off/on on one device mid-song → resumes at
  correct bar; next/prev via keyboard; a test song with a tempo change and a repeat scrolls correctly;
  jump to bridge + loop it at 80% tempo; transpose +2 → chords/tabs update on all screens, drums unchanged;
  import a sample `.mscz` and see each role's track.
- Automated tests for timeline math (bar/beat from time with tempo changes, repeats) and clock-offset estimation.
