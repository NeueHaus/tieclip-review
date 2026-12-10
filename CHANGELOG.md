# Changelog

All notable changes to `@tieclip/review`. The versions follow [semver](https://semver.org). The
stable interface is the command line, the JSON files in `feedback/notes/` and the `/__review/api`
routes; a change to any of them is a major version.

## 0.1.0 — 2026-12-11

The first public version.

- The review layer: pin comments to elements, mark areas and draw with a mouse, a finger or an
  Apple Pencil, in a Shadow DOM layer. `mountReview()`, or a script tag (`/__review/client/auto.js`).
- The file store: one JSON file per comment in `feedback/notes/`, and `feedback/INBOX.md`.
- The Vite plugin (`@tieclip/review/vite`). It saves comments during `vite dev` and adds the layer
  to `index.html`.
- `review serve`: the listener without Vite, with no dependencies. It answers `/__review` only,
  serves a static folder (`--root`), or forwards to another server over http or https, such as a
  dev server or a staging site (`--proxy`). Both add the
  layer to each HTML page.
- `@tieclip/review/handler`: the same API as a Node request handler, for a server of your own.
- The command line: `review`, `review show`, `review reply … --done`, `review done | reopen |
close`, `review watch`, `review status`, `review serve` and `review init`.
- `review init`: finds the setup, adds the plugin or prints the lines to add, ignores `feedback/`
  in git, adds the `review` script, and writes the agent instructions.
- The `mode` option and `review.open(mode)`: start the layer in Browse, Comment or Draw. The
  first-run card waits until Comment or Draw is chosen.
- `review.show(id)`, `review.hide()` and `review.reload()` open and close a comment, and read a custom store again, from code; `storageKey` keeps two layers on one site apart. `review.mode` and `review.isOpen` tell the page which tool is in use and whether the layer is open.
- Live mode: `review watch --json` and the instructions for an agent that works on comments as
  they arrive.
- The page says what to start when no listener runs.
- The agent instructions: a Claude Code skill (`agent/SKILL.md`) and an `AGENTS.md` section
  (`agent/AGENTS.md`) for Codex, Cursor, Copilot or any other agent.
