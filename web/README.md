# fizzy-ui-web

React + TypeScript + Vite rewrite of the fizzy-ui client (Fizzy-style
kanban on the Vikunja v2 REST API). The deployed vanilla client lives in
`../public/`; this app is the in-progress replacement.

## Dev

```sh
npm install
npm run dev      # http://localhost:5173
npm run build    # tsc -b && vite build
npm run lint     # oxlint
```

The dev server proxies `/api/*` to the live Vikunja instance. Point it at
another backend (e.g. a local mock) with `VITE_API_TARGET`:

```sh
VITE_API_TARGET=http://localhost:8788 npm run dev
```

## Layout

- `src/components/` — screens (Home, Board, CardDialog, Shell, dialogs)
- `src/components/ui/` — small primitives (button, input, dialog, …)
- `src/lib/` — API client, React Query hooks, app store, formatting
