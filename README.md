# fizzy-ui — Fizzy-style kanban on the Vikunja API

Fizzy-style kanban on top of Vikunja's v2 REST API. The React + Vite client in
`web/` is what is deployed: Caddy on `todo.m4marvin.com` serves its built
files and reverse-proxies `/api/*` to the Vikunja container.

## Layout

- `web/` — React + Vite client, the deployed one. `cd web && npm run dev`;
  see `web/README.md`.
- `public/` — legacy vanilla-JS client, no longer served; kept for reference.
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

Caddy serves `~/apps/fizzy-ui/public/` on the VPS (the `fizzy-ui` container)
and proxies `/api/*` to the `vikunja` container (see `Caddyfile` + compose).
That directory holds the Vite build output, not this repo's `public/`:

```sh
cd web && npm run build
rsync -a --delete dist/ hetzner:'~/apps/fizzy-ui/public/'
```

`index.html` is served `no-cache`, and the client reloads itself when the
hashed entry script in the shell changes, so already-open tabs pick up a
deploy instead of running the old bundle for days.
