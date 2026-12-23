---
"musictheoryjs": patch
---

MusicTheoryJS now has an MCP server, so AI assistants can answer music
questions with the library instead of guessing: what chord a set of notes
is, how a progression works, guitar shapes and tab, MIDI backing tracks, and
sheet music. It's hosted and free at `https://mcp.musictheoryjs.com/mcp`,
with no account. Add it as a connector in Claude, Cursor, VS Code, or any
MCP client, or in Claude Code run
`claude mcp add --transport http musictheory https://mcp.musictheoryjs.com/mcp`.
`npx -y musictheoryjs-mcp` runs it locally instead, adding audio analysis
and reading and writing files on your machine. Setup for each client is in
the [MCP guide](https://musictheoryjs.com/guides/mcp/). The README and the
Agent Skill now point to it.
