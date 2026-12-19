# GitHub Workspace

A responsive GitHub-inspired developer workspace prototype. Supabase provides identity and sessions; a private GitHub repository stores workspace metadata and all repository files.

## Run locally

1. Clone this repository.
2. Open `index.html` in a browser or serve the folder with a static file server.
3. The app loads Supabase JS from jsDelivr and uses the project's public publishable key.

## Architecture

- **Application UI:** this repository, `niklas-h1y/Github`.
- **Identity:** Supabase Auth (email/password, sessions, user UUIDs).
- **Trusted API:** Supabase Edge Function `github-storage`.
- **Private storage:** `niklas-h1y/Github-Storage`.
- **Metadata source of truth:** `.github-workspace/registry.json` in the private storage repository.
- **File layout:** `<username>/<repository-name>/<relative-file-path>`.

The registry maps immutable Supabase Auth user UUIDs to unique usernames and stores profile fields, repository metadata, visibility, default branches, and stars. Repository file contents live beside those records in the same private GitHub repository. Empty repositories have metadata only; Git creates the username/repository folder path when the first file is committed.

## Security model

- Browser code contains only the Supabase project URL and publishable key.
- The GitHub fine-grained token is stored only as the Supabase Edge Function secret `GITHUB_TOKEN`.
- The Edge Function validates Supabase access tokens with Supabase Auth. It derives the owner UUID and username from the private registry; it never trusts a client-supplied owner or storage prefix.
- Public repository metadata and files can be read anonymously. Private repository metadata and files are returned only to the authenticated owner.
- Creating repositories, updating profiles, starring, and writing/deleting files require a valid Supabase user session. Only the repository owner can write or delete files.
- Keep `Github-Storage` private. The token needs repository access with **Contents: Read and write** and **Metadata: Read-only**. Never put the token in browser code or commit it.

## Current implementation

- Supabase email/password signup, sign-in, session handling, and sign-out.
- Username selection during signup; the existing account remains mapped to `niklas-s2013`.
- Private GitHub registry-backed profiles, repositories, visibility, and stars.
- Repository directory browser, nested folder navigation, text-file create/edit, multiple-file and folder upload, and binary download.
- File writes are limited to 750 KiB per file and create individual commits on the storage repository's `main` branch.
- Registry updates use GitHub's file SHA as an optimistic concurrency check. Concurrent metadata writes can return a conflict; reload and retry rather than silently overwriting another update.
- Usernames are currently immutable after signup because changing them safely requires moving the associated storage prefix.

## Known limitations

The current storage backend is a shared Git repository, not one native Git repository per workspace repository. Independent branch refs, atomic multi-file commits, repository-scoped commit history, rename/delete UI, issues, pull requests, collaborators, build workers, and Pages publishing remain future work. The UI and backend have not yet been browser-tested end to end.

The previous Supabase `profiles`, `repositories`, `repository_stars` tables and the earlier repository-content tables/bucket are no longer used as app data sources. They have not been dropped as part of this migration.

## Project structure

- `index.html` — application shell and dialogs
- `styles.css` — responsive visual system
- `app.js` — Supabase Auth client and UI workflows; metadata/file API calls go through `github-storage`
- `supabase/functions/github-storage/index.ts` — trusted metadata and file API
- `plans/` — implementation plans and architecture notes
