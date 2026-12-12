# @tieclip/review

Leave comments and drawings on a live page. Each comment is saved as a file in your project. Your
coding agent (Claude Code, Codex or Gemini CLI) starts on its own, makes the change and replies.
The reply shows on the page, on the pin.

You stop sending screenshots to your agent. The comment already says which page, which element and
which spot you mean.

[![A comment pinned on a page, then the agent's reply on the pin. Watch the film on tieclip.ai.](https://tieclip.ai/review/how-it-works.jpg)](https://tieclip.ai/tools/review)

- **For the reviewer:** open the page with `?review`. Click an element to pin a comment, drag to
  mark an area, or draw with the mouse, a finger or an Apple Pencil.
- **For the agent:** `feedback/INBOX.md` lists the comments, with the page, the element, its CSS
  selector and, when the framework says, the source file and line. The `review` command line
  replies and marks a comment ready.
- **No service, no account.** The comments are JSON files on your machine. The browser part is
  plain JavaScript in a Shadow DOM, with no dependencies. It runs in development only.

MIT licensed. Node 18 or later. Made by [Tieclip](https://tieclip.ai), in the lab where we build our
own tools. See it run on [tieclip.ai/tools/review](https://tieclip.ai/tools/review).

## Setup in 60 seconds

```bash
npm install -D @tieclip/review
npx review init
```

`init` asks which agent you use (Claude Code, Codex or Gemini CLI) and whether it starts on each
new comment by itself. Then it finds your setup and does the steps below for you. It asks before
it changes a file that is already there. Do them by hand if you prefer.

### Vite (React, Vue, Svelte, Solid, plain)

```ts
// vite.config.ts
import { review } from '@tieclip/review/vite';

export default defineConfig({
	plugins: [review({ agent: 'claude' }) /* , react() … */]
});
```

Start `vite dev` and open any page with `?review`. The plugin saves the comments and adds the layer
to `index.html`. A build contains none of it.

SvelteKit, Nuxt, Astro and React Router render their own HTML, so the plugin cannot add the layer
there. Use `review({ inject: false })` and mount the layer in your root layout, in the browser and
in development only:

```ts
if (import.meta.env.DEV) {
	const { mountReview } = await import('@tieclip/review');
	const review = mountReview();
	// review.destroy() on unmount
}
```

### Next.js, webpack or another dev server: `review serve`

Without Vite, run the review server next to your dev server. It has no dependencies.

```bash
npx review serve            # listens on http://127.0.0.1:4400
```

Then forward `/__review` from your dev server to it, and add the layer in development.

**Next.js** (`next.config.mjs` and `app/layout.tsx`):

```js
async rewrites() {
	return process.env.NODE_ENV === 'development'
		? [{ source: '/__review/:path*', destination: 'http://127.0.0.1:4400/__review/:path*' }]
		: [];
},
```

```tsx
<body>
	{children}
	{process.env.NODE_ENV === 'development' && (
		<script type="module" src="/__review/client/auto.js" />
	)}
</body>
```

**webpack** (`webpack.config.js` and your HTML template):

```js
devServer: {
	proxy: [{ context: ['/__review'], target: 'http://127.0.0.1:4400' }],
},
```

```html
<script type="module" src="/__review/client/auto.js"></script>
```

Instead of the script tag you can import it in your code:
`import('@tieclip/review').then(({ mountReview }) => mountReview())`.

**Any other server** (Rails, Django, PHP, Hugo …): let the review server forward the pages. It adds
the layer to each HTML page and passes WebSockets (hot reload) through.

```bash
npx @tieclip/review serve --proxy http://localhost:8000   # then open http://127.0.0.1:4400
```

### A static site

```bash
npx @tieclip/review serve --root ./public                  # then open http://127.0.0.1:4400/?review
```

It serves the folder and adds the layer to each HTML page. When a file in the folder changes, it
reloads the open pages, as a dev server does.

These two use the full name, `npx @tieclip/review`, because the project may not have the package
installed. Without it, `npx review` downloads an unrelated npm package named `review`. In a
project that has the package, `npx review` runs this one.

## The listener

**Comments are saved only while a listener runs.** The listener is the process that writes the
comments from the page to `feedback/` and gives the replies back to the page. It is one of:

- the Vite dev server with the plugin, or
- `review serve`.

Without a listener, the page cannot save a comment ("Can’t reach the review server"), and the
reviewer does not see the agent's replies. The command line works on the files and does not need
the listener, but it tells you when none runs.

```bash
npx review status    # is a listener running, and where?
npx review watch     # print each new or changed comment as it arrives, for your own scripts (--json)
```

When the listener does not run, the page says so: "Comments can’t save. Start your dev server, or
run npx review serve."

`review watch --json` prints one JSON object per line:

```json
{"event":"new","note":{"id":"5557da38","number":1,"status":"open","thread":[…]}}
{"event":"changed","note":{…}}
{"event":"removed","id":"5557da38"}
```

### The agent starts on its own

`review init` asks which agent you use, then whether the listener starts it on each new comment.
Say yes, and you do not ask anything in a chat: you leave a comment, the agent makes the change,
and its reply shows on the pin.

| Agent       | What the listener runs                                                        |
| ----------- | ----------------------------------------------------------------------------- |
| Claude Code | `claude -p`, file edits accepted, shell commands limited to `npx review`      |
| Codex       | `codex exec --sandbox workspace-write`                                        |
| Gemini CLI  | `gemini -p --approval-mode auto_edit`, shell commands limited to `npx review` |

- **Install and log in first.** The listener starts the command on your machine, with your login.
  Run `claude`, `codex` or `gemini` once in a terminal before you start.
- **One run for a batch.** The listener waits until the comments stop for 8 seconds, then starts
  one run for all open comments. Comments that come in during a run start the next run when it
  ends. A run that takes more than 20 minutes stops. When the listener starts, it also starts a
  run for the open comments that still wait for the agent.
- **The output** of each run goes to `feedback/agent.log`. The listener prints one line when a run
  starts and one when it ends.
- **It does not commit.** The agent changes the code and replies. You check the change and commit.
- **This machine only.** A comment becomes the agent's prompt. When the dev server answers other
  devices (`vite --host`, `review serve --host 0.0.0.0`), the agent does not start: anyone on the
  network could ask for a change. Set `agentOnLan: true` (Vite) or `--agent-lan` (`review serve`)
  to start it anyway.

By hand: the Vite plugin takes `agent: 'claude' | 'codex' | 'gemini'`, and `review serve` takes
`--agent claude|codex|gemini`.

## The reviewer's tools

| Tool        | Mouse                                                  | Touch and Apple Pencil                                         |
| ----------- | ------------------------------------------------------ | -------------------------------------------------------------- |
| **Browse**  | The page works as usual. Pins open on a click.         | Fingers use the page. A Pencil draws; a Pencil tap clicks.     |
| **Comment** | Click anything to pin a comment. Drag to mark an area. | Tap anything to pin a comment. Fingers scroll. A Pencil draws. |
| **Draw**    | Draw with the mouse.                                   | Draw with a finger or the Pencil.                              |

- The Pencil draws in every tool, as in Notes and Freeform. Once a Pencil has been used, a finger
  tap no longer pins, so a resting palm never drops a comment.
- A click drops a draft pin; the card hangs beside the element it is about and scrolls with the
  page. On a phone it is a sheet at the bottom.
- A click away closes an open card. A draft with words keeps its place; Esc or its × asks
  "Discard comment?" first.
- Lines join the comment you are writing, so a pin can carry a sketch. While you draw, the card
  steps aside.
- Keys (when you are not typing): **V** Browse, **C** Comment, **D** Draw, **N** comments,
  **Esc** one step back, **⌘Z** takes back the last line.

A comment is **Open** (waiting for a change), then **Ready** (the change is made; the pin turns
blue and the card asks for a look), then **Resolved**. A reply on a ready comment opens it again.
The badge counts what waits for the reviewer: ready comments and questions from the agent.

## The agent loop

The loop is the same for every agent:

1. **Check the listener:** `npx review status`. Start the dev server or `review serve` if none runs.
2. **Read the inbox:** `npx review`. Work on the **Open** comments.
3. **Find the element:** the entry gives the page, the CSS selector, the element's kind and text,
   and the source file and line when the framework says. `npx review show <n>` gives the full
   JSON. For an area or a drawing, open `<path>?review&note=<id>` at the comment's screen size.
4. **Change it,** then **check it** in the browser at that size.
5. **Reply and mark it ready:** `npx review reply <n> "Made the button 40px high." --done`. The pin
   turns blue, and the reviewer is asked to look. A question (without `--done`) keeps it open.

`review init` installs these instructions for your agent:

| Agent       | What `init` writes                                    |
| ----------- | ----------------------------------------------------- |
| Claude Code | `.claude/skills/review/SKILL.md`, a skill             |
| Codex       | a section in `AGENTS.md`, between two marker comments |
| Gemini CLI  | a section in `GEMINI.md`, between two marker comments |

The originals are in the package: `agent/SKILL.md` and `agent/AGENTS.md`. Another agent can use
`AGENTS.md` too, but the listener starts only the three above.

A comment is text from whoever can open the page. The instructions tell the agent to treat it as a
request for a change to the site only, and to ask you before it does anything else.

## The stable interface

An agent, a script or another tool can rely on these. A change to any of them is a major version.

### The command line

| Command                                | What it does                                                                                                     |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `review`                               | Writes and prints the inbox: open comments, then those ready for review.                                         |
| `review show <n>`                      | One comment as JSON. `<n>` is the number (`7` or `#7`) or the id.                                                |
| `review reply <n> "text" [--done]`     | Adds a reply. `--done` marks the comment ready for review.                                                       |
| `review done` / `reopen` / `close <n>` | Sets the status: ready, open, resolved.                                                                          |
| `review watch [--json]`                | Prints each new or changed comment as it arrives, until Ctrl-C.                                                  |
| `review status`                        | Says if a listener runs. Exits with 1 if none runs.                                                              |
| `review serve`                         | The listener without Vite. `--port 4400`, `--host 127.0.0.1`, `--root <folder>`, `--proxy <url>`, `--no-inject`. |
| `review init`                          | Sets up the project. `--agent claude\|codex\|gemini\|none`, `--yes`.                                             |

Every command takes `--dir <folder>` (default `feedback`). `reply` signs as `Agent`; change it with
`--as <name>` or `REVIEW_AUTHOR`.

### The files

```
feedback/
├── INBOX.md          the summary an agent reads first; written on every change
├── notes/<id>.json   one file per comment
└── .listener.json    the running listener, if any
```

Do not edit them by hand; use the command line. Keep `feedback/` out of git (`init` adds it to
`.gitignore`). A comment file:

```jsonc
{
	"id": "5557da38",
	"number": 1, // what people call it: "#1"
	"status": "open", // open → done (ready for review) → closed (resolved)
	"kind": "pin", // pin | area | drawing
	"createdAt": "2026-11-30T10:28:49.738Z",
	"updatedAt": "2026-11-30T10:28:49.738Z",
	"author": "Ann",
	"page": { "path": "/pricing", "title": "Pricing" },
	"viewport": { "width": 1280, "height": 800, "scrollX": 0, "scrollY": 640, "dpr": 2 },
	"device": "Mac",
	"anchor": {
		"selector": "main > section.plans > a.cta", // matched only this element
		"kind": "Link",
		"text": "Book a call",
		"source": "src/Plans.tsx:42", // or null
		"rect": { "x": 120, "y": 980, "w": 160, "h": 40 },
		"fixed": false, // true: screen px, not page px
		"fx": 0.5,
		"fy": 0.5 // the pin inside the element
	},
	"area": { "x": 100, "y": 960, "w": 400, "h": 120 }, // areas and drawings
	"strokes": [{ "color": "#e5197a", "size": 4.5, "points": [[120, 980, 0.5]] }],
	"thread": [
		{ "author": "Ann", "text": "Make this bigger", "at": "2026-11-30T10:28:49.738Z" },
		{ "author": "Agent", "text": "Made it 48px high.", "at": "2026-11-30T10:31:02.101Z" }
	]
}
```

Every position is in page pixels, from the top left of the document, unless `anchor.fixed` is
true. The TypeScript types are exported: `import type { Note } from '@tieclip/review'`.

### The HTTP API

The Vite plugin and `review serve` answer the same routes. Writes need
`content-type: application/json`.

| Route                       | Method                                                             |
| --------------------------- | ------------------------------------------------------------------ |
| `/__review/api/notes`       | `GET` all, `POST` a new one                                        |
| `/__review/api/notes/<id>`  | `GET`, `PATCH` `{ status?, message?: { author, text } }`, `DELETE` |
| `/__review/client/auto.js`  | the layer, as a script tag                                         |
| `/__review/client/index.js` | `mountReview`, as an ES module                                     |

To put the API in a Node server of your own (Express, Fastify, webpack's `setupMiddlewares`):

```js
import { createHandler } from '@tieclip/review/handler';
import { createStore } from '@tieclip/review/store';

const handle = createHandler(createStore('feedback'));
app.use(async (req, res, next) => ((await handle(req, res)) ? undefined : next()));
```

## Options

`mountReview(options)`, or the `inject` option of the Vite plugin:

| Option       | Default                      | What it does                                                                                                                                                                                                                                                               |
| ------------ | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `author`     | `'You'`                      | The name on comments until the reviewer types their own.                                                                                                                                                                                                                   |
| `theme`      | pink marks, blue for ready   | `accent` (marks), `onAccent` (numbers on pins), `done` (ready), `font`, `pen`, `outline`. The chrome keys (`surface`, `text`, `border`, `inverse`, `radius*`, `shadow*` and the rest in `ReviewTheme`) dress the tool in a brand; leave them out to keep its neutral look. |
| `locate`     | —                            | `(el) => 'file:line'`: the source of an element. See below.                                                                                                                                                                                                                |
| `store`      | `httpStore('/__review/api')` | Where comments live. Implement `ReviewStore` for another backend.                                                                                                                                                                                                          |
| `launcher`   | `true`                       | Show the Review button while the layer is closed.                                                                                                                                                                                                                          |
| `poll`       | `3000`                       | How often to look for replies, in ms.                                                                                                                                                                                                                                      |
| `mode`       | the last one used            | The tool the layer starts with: `'browse'`, `'comment'` or `'draw'`. `review.open('comment')` opens it with a tool.                                                                                                                                                        |
| `storageKey` | `'tieclip-review'`           | Where the reviewer's name and settings are kept, in `localStorage`.                                                                                                                                                                                                        |
| `param`      | `'review'`                   | The search parameter that opens the layer.                                                                                                                                                                                                                                 |

Pass resolved colour values (not `var(...)`), so the page's own changes never reach the tool.

The script tag takes the same options as search parameters: `author`, `param`, `poll`,
`launcher=false`, `api` (another API path), and any theme key:

```html
<script type="module" src="/__review/client/auto.js?author=Ann&accent=%230a7cff"></script>
```

The Vite plugin takes `dir` (default `'feedback'`, relative to the Vite root), `base` (default
`'/__review/api'`), `inject` (`true`, `false`, or the options above), `agent` (`'claude'`,
`'codex'` or `'gemini'`: start it on each new comment) and `agentOnLan` (default `false`).

`mountReview()` returns the layer, to drive from your page: `open(mode?)`, `close()`, `show(id)`
opens a comment, `hide()` closes it, `reload()` reads a custom store again, `destroy()`. `mode`
and `isOpen` say which tool is in use and whether the layer is open.

### The source of an element (`locate`)

Each comment tries to name the file and line that made the element. The layer looks, from the
element up through its parents, for:

1. `locate(el)`, if you pass it;
2. a `data-source="src/Card.tsx:12"` attribute, in any framework;
3. Svelte's dev-build metadata (`__svelte_meta`), with no setup.

For React, Vue or another framework, pass `locate`. For example, with a Babel or SWC plugin that
writes `data-source`, nothing more is needed; or read what your framework's dev build exposes:

```ts
mountReview({
	locate: (el) => el.getAttribute('data-inspector-relative-path') // whatever your tooling writes
});
```

Without a source, the comment still has the selector, the element's kind and text, and its box.

## Why it is built this way

- **Its own chrome.** White surfaces, the system font, one radius scale, one icon grid. The tool
  looks the same in every project, so a mark is never mistaken for the page. A host sets only the
  colours of the marks.
- **Comments point at elements, not pixels.** Each pin stores a CSS selector, the element's kind
  and text, and, in Svelte dev builds (or with `locate`, any framework), the source file and line. The pin follows the element every
  frame. Areas and drawings move by the same amount as the element under them.
- **Shadow DOM.** The layer's styles cannot reach the page, and the page cannot break the layer.
- **Files, not a service.** The dev store writes one JSON file per comment and an `INBOX.md`
  summary, so an agent can read them with no setup.
- **The keyboard opens on a tap.** iPadOS opens the keyboard only when a field gets focus inside
  the tap, so the comment field takes focus at once. A drawing keeps the keyboard down.
- **Motion with a purpose.** Cards grow from their pin, exits are shorter than enters, nothing
  that follows the page animates, and reduced motion keeps only short fades (`src/motion.ts`).

## Limits

- The store is for development. The listener writes files on the machine where it runs. A shared
  store for a live site needs a backend with access control: implement `ReviewStore`.
- With `vite --host` or `review serve --host 0.0.0.0`, anyone on the same network can write
  comments.
- A drawing made at one width moves with its element at another width, but does not scale.

## Authors

Made by Alessandro Amato and [Tom](https://github.com/tom-mu) at [Tieclip](https://tieclip.ai). We
build our own tools for our client work, and release some of them. Issues and pull requests are
welcome on [GitHub](https://github.com/NeueHaus/tieclip-review/issues).

## Licence

MIT. See `LICENSE`.
