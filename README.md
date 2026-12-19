# GitHub Workspace

A responsive GitHub-inspired developer workspace prototype. This first milestone is intentionally frontend-only so the interface can be developed while the Supabase project connection is being restored.

## Run locally

No build step or package installation is required.

1. Clone the repository.
2. Open `index.html` in a browser, or serve the folder with any static file server.

## Included in this milestone

- Responsive dark dashboard layout with mobile navigation.
- Workspace overview with repository, stars, issue, and contribution summary cards.
- Repository list with search and language filtering.
- Client-side star/unstar interactions.
- Create-repository modal with duplicate-name validation.
- Activity feed and top-language summary.
- Keyboard shortcut: `⌘ K` / `Ctrl K` focuses global search.

## Demo data and current limitations

The dashboard uses seeded browser-side demo data. Creating a repository and starring a repository only changes the current page state; nothing is persisted to GitHub yet. Navigation items for issues, pull requests, projects, and Codespaces are UI placeholders.

## Planned integration

The next stage is to connect authentication and persistent application data to Supabase, with Row Level Security policies. GitHub API functionality will be added through a secure server-side integration; no GitHub token or Supabase service-role key should be exposed in browser code.

## Project structure

- `index.html` — application shell and dashboard markup
- `styles.css` — responsive visual system
- `app.js` — demo data and client-side interactions
