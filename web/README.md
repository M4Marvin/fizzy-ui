# fizzy-ui-web

React + TypeScript + Vite client for the Fizzy-style kanban on the Vikunja
v2 REST API. The deployed client is the Vite build of this app; `../public/`
is the legacy vanilla client kept for reference.

## Dev

```sh
npm install
npm run dev      # http://localhost:5173
npm run build    # tsc -b && vite build
npm run lint     # oxlint
npm test         # vitest (SSR + jsdom)
```

The dev server proxies `/api/*` to the live Vikunja instance. Point it at
another backend (e.g. a local mock) with `VITE_API_TARGET`:

```sh
VITE_API_TARGET=http://localhost:8788 npm run dev
```

## Auth

Vikunja v2 issues **short-lived access JWTs** (`service.jwtttlshort`, 10
minutes by default) and keeps the session itself in an HttpOnly refresh cookie
scoped to `/api/v2/user/token/refresh` (30 days for `long_token` logins).
`lib/api.ts` therefore:

- renews the access token through that cookie on a 401 (single-flight, one
  refresh for concurrent 401s, serialized across tabs with the Web Locks API)
  and retries the request once, so an expired access token never bounces a
  signed-in user back to the gate;
- only treats the session as over when the refresh itself fails, and then
  clears the token and dispatches `fizzy:unauthorized`;
- calls `POST /api/v2/logout` on sign-out, destroying the server-side session
  and clearing the refresh cookie rather than just forgetting the token.

## Layout

- `src/components/` — screens (Home, Board, CardDialog, Shell, dialogs)
- `src/components/ui/` — small primitives (button, input, dialog, …)
- `src/lib/` — API client, React Query hooks, app store, formatting

## Markdown

Descriptions and comments render through `react-markdown` + `remark-gfm` +
`remark-breaks`, styled by the vendored shadcn/typeset stylesheet
(`src/typeset.css`) with a compact `typeset-card` preset.

- GFM tables, task lists, footnotes, strikethrough and **bare-URL autolinks**
  work; a single newline is a line break.
- Raw HTML in markdown is escaped. Descriptions that begin with a block HTML
  tag (Vikunja's WYSIWYG writes `<p>…`) take a separate DOMPurify path that
  removes scripts, frames, forms, styles and data: images, hardens links and
  images, and prefixes user-controlled ids.
- `- [ ]` lines outside code fences are pulled out of the description and shown
  in the interactive checklist; fenced `- [ ]` lines stay in the description.
- Inline HTML inside markdown is shown as text; use fenced code blocks and
  explicit markdown links.
