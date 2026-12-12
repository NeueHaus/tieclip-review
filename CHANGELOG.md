# Changelog

All notable changes to `@tieclip/review`. The versions follow [semver](https://semver.org). The
stable interface is the command line, the JSON files in `feedback/notes/` and the `/__review/api`
routes; a change to any of them is a major version.

## 0.2.0 — 2026-12-12

- The agent starts on its own. `review init` asks for the agent (Claude Code, Codex or Gemini CLI)
  and whether the listener starts it on each new comment. The Vite plugin takes
  `agent: 'claude' | 'codex' | 'gemini'`, and `review serve` takes `--agent`. The listener waits
  until the comments stop for 8 seconds, then runs `claude -p`, `codex exec` or `gemini -p` once
  for all open comments. At start, it also takes the open comments that still wait for the
  agent. The output goes to `feedback/agent.log`. Codex is found on the PATH or inside the
  ChatGPT app.
- The agent does not start when the dev server answers other devices, unless `agentOnLan: true`
  or `--agent-lan` says so: a comment becomes the agent's prompt.
- `review init --agent` takes `claude`, `codex`, `gemini` or `none`. Gemini CLI gets its section
  in `GEMINI.md`. The values `agents` and `both` are gone.
- `review serve --root` reloads the open pages when a file in the folder changes, as a dev server
  does, so the reviewer sees the agent's change next to its reply. A comment the reviewer is
  typing holds the reload back.
- The command line reads the folder from `$REVIEW_DIR` when `--dir` is not given.
- The `review` bin path has no `./`, so npm keeps it on publish.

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
