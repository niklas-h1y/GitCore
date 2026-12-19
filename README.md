# GitCore

GitCore is an independent developer platform for creating, managing, and collaborating on code repositories. It provides repository browsing, file management, branches, issues, pull requests, profiles, and an installable progressive web app.

## Run locally

1. Clone this repository.
2. Open `index.html` in a browser or serve the folder with a static file server.
3. The app loads Supabase JS from jsDelivr and uses the project's public publishable key.

## Architecture

- **Application:** this repository contains the GitCore web application and PWA.
- **Identity:** Supabase Auth provides email/password authentication, sessions, and user UUIDs.
- **Trusted API:** the Supabase Edge Function `github-storage` validates users and mediates repository operations.
- **Private persistence:** the private repository `niklas-h1y/Github-Storage` stores workspace metadata and repository files.
- **Metadata index:** `.github-workspace/registry.json` in the private storage repository.
- **File layout:** `<username>/<repository-name>/<relative-file-path>`.

GitCore uses GitHub's REST API as an infrastructure interface to its private storage repository. GitHub is a backend hosting dependency; GitCore is a separate application with its own name, icon, interface, and product identity.

The registry maps immutable Supabase Auth user UUIDs to unique usernames and stores profile fields, repository metadata, visibility, default branches, and stars. Repository file contents live beside those records in the private storage repository.

## Security model

- Browser code contains only the Supabase project URL and publishable key.
- The GitHub fine-grained token is stored only as the Supabase Edge Function secret `GITHUB_TOKEN`.
- The Edge Function validates Supabase access tokens and resolves the owner UUID and username from the private registry. It does not trust a client-supplied owner or storage prefix.
- Public repository metadata and files can be read anonymously. Private repository metadata and files are returned only to the authenticated owner.
- Creating repositories, updating profiles, starring, and writing/deleting files require a valid Supabase user session.
- Keep `Github-Storage` private. The token needs **Contents: Read and write** and **Metadata: Read-only** permissions. Never put the token in browser code or commit it.

## Current implementation

- Supabase email/password signup, sign-in, session handling, and sign-out.
- Username selection during signup.
- Private registry-backed profiles, repositories, visibility, and stars.
- Repository directory browser, nested folder navigation, text-file create/edit, multiple-file and folder upload, and binary download.
- Branches and app-managed pull requests.
- Issues, comments, and repository description editing.
- Repository limits: 10 repositories per account, 50 MB per repository, and 750 KiB per individual file.
- PWA manifest, install flow, service worker, and GitCore brand icon.

## Known limitations

The storage backend is a shared Git repository, not one native Git repository per workspace repository. Pull requests are managed by GitCore using isolated refs and registry metadata; they are not GitHub-hosted pull requests. Multi-file merges are not atomic. Browser end-to-end testing and physical-device PWA installation testing have not yet been completed.

## Project structure

- `index.html` — GitCore application shell and dialogs
- `icon.svg` — GitCore brand icon used by the app and PWA
- `manifest.webmanifest` — installable app metadata
- `styles.css` — responsive visual system
- `app.js` — Supabase Auth client and UI workflows
- `pwa.js` and `service-worker.js` — PWA installation and offline shell
- `supabase/functions/github-storage/index.ts` — trusted storage API
- `plans/` — implementation plans and architecture notes
