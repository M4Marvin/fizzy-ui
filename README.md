# fizzy-ui — Fizzy-style kanban on the Vikunja API

Vanilla-JS single-page app (no build step) that recreates the Fizzy kanban
experience on top of Vikunja's v2 REST API. Served by Caddy on
`todo.m4marvin.com`, which reverse-proxies `/api/*` to the Vikunja container.

## Layout

- `public/` — deployed static files (`index.html`, `app.css`, `js/*.js`)
- `web/` — React + Vite rewrite of the client (in progress, not yet
  deployed). `cd web && npm run dev`; see `web/README.md`.
- `reference/` — shallow clone of `basecamp/fizzy`, used only as a UX
  reference during development. **Not deployed, not copied.** The CSS/JS here
  is original, clean-room work inspired by Fizzy's behavior.
- `dev-proxy.py` — local dev server (`public/` + `/api` proxy to production)

## Fizzy → Vikunja mapping

| Fizzy              | Here                                              |
|--------------------|---------------------------------------------------|
| board              | Vikunja project                                   |
| column             | kanban-view bucket (colors assigned client-side)  |
| Not Now / Maybe?   | buckets by those titles; Maybe? also shows unplaced open tasks |
| Done               | tasks with the done flag                          |
| card               | task                                              |
| steps              | `- [ ]` markdown checklist parsed out of the description |
| tags               | labels                                            |
| golden ticket      | favorite (gold style, floats via sort)            |
| pins               | browser localStorage                              |
| watch              | task subscription                                 |
| notifications tray | Vikunja notifications API                         |
| J / K / N / P menu | menu dialog / search / notifs / pins              |
| C / B add card/board | create dialogs                                  |
| E / D / T / M edit/done/tags/assign-me | card dialog shortcuts |

## Deploy

Static files live at `~/apps/fizzy-ui/` on the VPS; Caddy serves them and
proxies `/api/*` to the `vikunja` container (see `Caddyfile` + compose).
