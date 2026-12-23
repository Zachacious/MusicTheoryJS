---
title: MCP server
description: Connect Claude, Cursor, VS Code, or any MCP client to MusicTheoryJS, so your assistant answers music questions with a real theory library instead of guessing.
---

Ask a chat assistant to spell Bdim7 and there's a fair chance it says G#
where the answer is Ab. Language models are good at talking about music and
unreliable at working it out. The MusicTheoryJS MCP server gives them the
library as a set of tools, so the notes, chord names, Roman numerals, guitar
shapes, and MIDI files in the answer come from tested code.

[MCP](https://modelcontextprotocol.io) (Model Context Protocol) is the
standard way for AI assistants to call outside tools. Claude, Cursor, VS
Code, and most other assistants support it.

This page is for people using an assistant. If you're writing code with the
library, see [AI assistants](/guides/ai/) for the Agent Skill instead.

## Hosted or local

There are two ways to run it. Both have the same theory tools.

| | Hosted | Local |
|---|---|---|
| Address | `https://mcp.musictheoryjs.com/mcp` | `npx -y musictheoryjs-mcp` |
| Install | Nothing | Node.js 20 or later |
| Account or key | None | None |
| Files | Passed inline (MIDI as base64, notation as text) | Also read and write files on your machine by path |
| Audio analysis | No | Yes: tempo, key, chords, and melody of a WAV |

Start with the hosted server. Switch to local when you want the assistant to
open your MIDI or WAV files, or save what it makes straight to disk.

## Connect

### Claude.ai, Claude Desktop, and the Claude apps

MusicTheoryJS is in Claude's connector directory. Open the
[MusicTheoryJS listing](https://claude.ai/plugins/id/plugin_016chf1UEty2RfEyFDcjR25C)
and click **Connect**, or search for **MusicTheoryJS** in Claude's
connectors. There's no sign-in. Then, in a chat, make sure the connector is
switched on in the tools menu and ask something like "What chord is E G C?"

To add it by hand instead, open **Customize → Connectors**, click **+ Add**,
then **Add custom connector**, and paste `https://mcp.musictheoryjs.com/mcp`.

To use the local server in Claude Desktop, add it to
`claude_desktop_config.json` (on Windows,
`%APPDATA%\Claude\claude_desktop_config.json`). It needs Node.js installed
where Desktop runs; on Windows, a Node.js installed only inside WSL won't be
found.

```json
{
  "mcpServers": {
    "musictheory": { "command": "npx", "args": ["-y", "musictheoryjs-mcp"] }
  }
}
```

Servers added in Claude Code, including Claude Code inside WSL, don't carry
over to Claude Desktop. Each app keeps its own list.

### Claude Code

```bash
claude mcp add --transport http musictheory https://mcp.musictheoryjs.com/mcp
```

Or the local server:

```bash
claude mcp add musictheory -- npx -y musictheoryjs-mcp
```

If you also write code with the library, install the
[MusicTheoryJS plugin](https://claude.ai/customize/plugins/id/dd7c300b-e70e-4946-8f0c-0c1fc2386507%40anthropic-plugin-directory) instead. It adds
the hosted server together with the `musictheoryjs` Agent Skill, which keeps
Claude on the library's current API. From Claude Code:

```bash
/plugin marketplace add Zachacious/musictheory-mcp
/plugin install musictheoryjs@musictheoryjs
```

### VS Code

Run **Chat: Open Customizations**, go to **MCP Servers → Add Server**, choose
**HTTP**, and paste the URL. Or add it to `.mcp.json` in your workspace:

```json
{
  "mcpServers": {
    "musictheory": { "type": "http", "url": "https://mcp.musictheoryjs.com/mcp" }
  }
}
```

### Cursor, Windsurf, and other clients

Most clients take an `mcpServers` entry like the ones above: a `url` for the
hosted server, or a `command` and `args` for the local one. The file name and
a few key names vary by client, and they change between releases, so check
your client's MCP docs for the exact form.

Any client that supports remote MCP servers over Streamable HTTP can use the
hosted URL. Browser-based clients work too: the server accepts requests from
any origin.

## What it can do

Each tool is something the assistant can call on its own when your question
calls for it. You don't need to name them.

### Notes, intervals, and chords

- **`note_info`**: spelling, MIDI number, frequency in any tuning,
  enharmonics, solfège. Also converts a frequency in Hz to the nearest note,
  like a tuner.
- **`interval_info`**: names the interval between two notes, or describes an
  interval by name or semitone count.
- **`transpose`**: moves notes or chord symbols by an interval and keeps the
  spelling correct.
- **`chord_info`**: spells a chord symbol and explains it: notes, long name,
  inversion, the scales that fit over it, and its function in a key.
- **`identify_chord`**: names the chord a set of notes forms, ranked, with
  slash chords and set-class names for things that aren't chords.
- **`voice_chords`**: playable voicings with smooth voice leading, or close,
  drop 2, and drop 3.
- **`reharmonize`**: substitutes for a chord: secondary dominants, tritone
  subs, negative harmony, and Neo-Riemannian moves.

### Scales and keys

- **`scale_info`**: spells any of 92 scales, with the chords on each degree
  and its modes.
- **`find_scales`**: which scales contain a set of notes, or every scale with
  a tag such as "pentatonic".
- **`key_info`**: signature, diatonic chords with Roman numerals, and the
  relative, parallel, and closely related keys.
- **`detect_key`**: the most likely key of a melody or a chord chart.

### Harmony

- **`analyze_progression`**: Roman numerals and functions for a chart, with
  secondary and borrowed chords, Neapolitan and augmented sixth chords,
  cadences, and Nashville numbers.
- **`build_progression`**: turns "ii7 V7 Imaj7", Nashville numbers, or a
  named preset into chords and voicings in any key.
- **`suggest_next_chords`**: ranked continuations for a progression.

### Guitar, bass, and ukulele

- **`chord_shapes`**: chord shapes for guitar, bass, ukulele, mandolin,
  banjo, or any tuning, with standard open and barre forms first.
- **`suggest_capo`**: where to put a capo so a song's chords become easy
  shapes.
- **`tab`**: writes a melody or riff as tab, choosing strings to keep hand
  movement low.

### Making and reading music

- **`create_backing_track`**: a MIDI file from a chord chart, with chords,
  bass, drums, and an optional melody. Grooves include rock, funk, bossa,
  swing, shuffle, and waltz.
- **`write_notation`**: sheet music as MusicXML (opens in MuseScore, Finale,
  Sibelius, Dorico) or ABC, with chord symbols, lyrics, and an optional tab
  staff.
- **`analyze_midi`**: tracks, instruments, tempo, key, and a chord timeline
  for a MIDI file.
- **`read_notation`**: the same analysis for ABC or MusicXML.

### Beyond 12 notes

- **`tuning`**: frequencies and cents in just intonation, EDOs, meantone,
  maqamat, ragas, gamelan scales, or your own cents or ratios.
- **`set_theory`**: Forte names, prime forms, interval vectors, and
  twelve-tone matrices.
- **`check_counterpoint`**: flags parallel fifths and octaves, hidden fifths,
  and voice crossing between two voices.
- **`rhythm`**: Euclidean rhythms and how a meter groups its beats.

### Local server only

- **`analyze_audio`**: tempo, beats, key, chords, tuning reference, sections,
  and melody of a WAV file.
- **`render_audio`**: renders a melody or chord chart to a WAV so you can
  hear it.

The server also gives assistants a usage guide, reference lists of chords,
scales, tunings, progressions, instruments, and grooves, and three prompts:
**analyze-song**, **backing-track**, and **learn-chord**. In clients that
show prompts, they're a quick way to start.

## Things to ask

- "What are the notes in F#m7b5, and what scales fit over it?"
- "What chord is E G C? What about C E G A in A minor?"
- "Analyze Cmaj7 | A7 | Dm7 | G7 | Fm6 | Cmaj7 and explain the Fm6."
- "Give me guitar shapes for Bm7b5 and Eadd9, and a capo position for
  Eb Ab Bb Cm."
- "Make a swing backing track for ii7 V7 Imaj7 VI7 in Bb at 160 BPM, four
  times through."
- "Write this melody as MusicXML with the chord symbols above it and a guitar
  tab staff."
- "What key is this MIDI file in, and what are the chords?"
- (local) "Find the tempo, key, and chords of ~/Music/demo.wav."

## Files

Files the server makes come back to the assistant inside the tool result:
MIDI as base64, and MusicXML or ABC as text. How you get them out depends on
your client. Some offer a download, and some need you to ask the assistant to
save the file. The local server can write the file to a path you name ("save
it to ~/Desktop/groove.mid").

Going the other way, the hosted server takes MIDI files up to 512 KB as
base64 and notation as text. The local server can also open files by path.

## Limits

- The hosted server runs on Cloudflare's free plan, so each request gets a
  small CPU budget. For long MIDI or notation files, it reads the key from
  the chords of the opening section and builds the chord timeline from
  there. The result says how far the analysis went (`harmonyAnalyzedToBeat`).
  The pitch-count key candidates still cover the whole piece. The local
  server analyzes everything.
- Input sizes are capped: 512 notes, 128 chords, and 256 bars per request.
- Audio analysis needs seconds of CPU, so it's only on the local server.

## Privacy

The hosted server stores nothing you send. Each request starts a fresh
server, runs the tool, and returns the answer. There's no database and no
account. Cloudflare logs each request's URL, headers (including your IP
address), and status for up to 7 days; it doesn't log request bodies, which
is where the tool arguments travel. Audio never reaches the hosted server,
because the audio tools only exist in the local one, and the local server
sends nothing anywhere. The full [privacy policy](/privacy/) has the
details.

## Source

The server is open source under the MIT license:
[github.com/Zachacious/musictheory-mcp](https://github.com/Zachacious/musictheory-mcp).
Bug reports and tool ideas are welcome there.
