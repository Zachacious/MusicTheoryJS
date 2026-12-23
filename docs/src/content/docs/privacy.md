---
title: Privacy policy
description: What the MusicTheoryJS MCP server, website, and npm packages collect, how it's used, who processes it, how long it's kept, and how to get in touch.
tableOfContents:
  maxHeadingLevel: 2
---

_Effective December 23, 2026._

This policy covers the hosted MusicTheoryJS MCP server
(`mcp.musictheoryjs.com`), the local MCP server (`musictheoryjs-mcp` on
npm), the `musictheoryjs` library, and this website (`musictheoryjs.com`).
They are run by Zach Moore as an open-source project. Nothing here is sold,
and there are no accounts, ads, or trackers.

## Data collection

**Hosted MCP server.** When your assistant calls a tool, it sends the tool's
arguments (for example, the notes or chord chart you asked about) to the
server, which computes the answer and returns it. The server keeps no
database, and it never asks you to sign in. It doesn't set cookies or read
your conversation, your memory, or your files, and it only receives what
your assistant sends in a tool call.

Cloudflare, which hosts the server, records a log entry for each request.
It contains:

- the request URL and method
- the request headers, including your IP address and the client's user agent
- your approximate location (such as your country), which Cloudflare derives
  from your IP address
- the response status, and how much time and CPU the request used

The log does **not** contain the request or response body. With MCP, the
tool name, its arguments, and the answer travel in the body, so what you ask
about is not recorded.

**Local MCP server.** The local server runs entirely on your computer. It
sends nothing to us or anyone else and makes no network requests. Files are
read or written only when your assistant calls a tool with a path. The one
network request is npm downloading the package when you install or run it,
under npm's own terms.

**The `musictheoryjs` library.** The library runs inside your own code. It
collects nothing and makes no network requests.

**This website.** The site has no analytics, cookies, or tracking scripts.
GitHub Pages serves it through Cloudflare's network, and both keep the
standard request logs a web server keeps: your IP address, the page, and
your browser's user agent.

## Usage and storage

Request logs are used only to keep the service working: to find errors, to
see how much CPU requests use, and to stop abuse, such as a script
overwhelming the server. They aren't used to identify you, build profiles,
or train any model. They are stored in Cloudflare's systems and are
readable only by the project's maintainer.

Cloudflare may also rate-limit requests by IP address, to stop one client
from using up the free service for everyone. That counts requests over a
few seconds and keeps no record of them.

## Third-party sharing

Nothing is sold or shared for marketing. The data above is handled by these
service providers, each under its own privacy policy:

- **Cloudflare** hosts the MCP server and serves this website
  ([privacy policy](https://www.cloudflare.com/privacypolicy/)).
- **GitHub** hosts this website through GitHub Pages and the source code
  ([privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement)).
- **npm** distributes the packages
  ([privacy policy](https://docs.npmjs.com/policies/privacy)).

Your AI assistant's provider, such as Anthropic for Claude, sees your
conversation, including what the tools return, under its own policy. We
receive nothing from the provider beyond the tool calls themselves.

We would disclose log data only if the law required it.

## Data retention

- **MCP server request logs** are kept by Cloudflare for up to 7 days, then
  deleted automatically.
- **Tool arguments and answers** are not stored at all. Each request runs
  in a fresh, empty server that's discarded when the answer is sent.
- **Website request logs** are kept by GitHub and Cloudflare for the
  periods their policies set.

## Your choices

- To send nothing to any server, use the [local MCP server](/guides/mcp/#hosted-or-local)
  instead of the hosted one.
- No account exists, so there's nothing to delete. To ask about log entries
  from your IP address, get in touch (below) within the 7 days they're kept.
- The services aren't directed at children, and we don't knowingly collect
  anything about them.

## Changes

If this policy changes, the new version will be posted here with a new
effective date. The source of every version is in the
[MusicTheoryJS repository](https://github.com/Zachacious/MusicTheoryJS/commits/master/docs/src/content/docs/privacy.md).

## Contact information

Questions about privacy or this policy: open an issue at
[github.com/Zachacious/musictheory-mcp/issues](https://github.com/Zachacious/musictheory-mcp/issues).
For anything you'd rather not post publicly, such as a request about log
entries from your IP address or a security problem, send a private report
through the repository's
[Security tab](https://github.com/Zachacious/musictheory-mcp/security/advisories/new).
The project is maintained by Zach Moore.
