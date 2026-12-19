# GitHub Workspace

A responsive GitHub-inspired developer workspace prototype connected to Supabase for authentication and persistent repository metadata.

## Run locally

No build step is required.

1. Clone the repository.
2. Open `index.html` in a browser, or serve the folder with any static file server.
3. The app loads Supabase JS from jsDelivr and connects using the project's public publishable key, which is safe to use in browser code when Row Level Security is enabled.

## Connected features

- Email/password account creation and sign-in through Supabase Auth.
- Persistent repository creation and listing in Postgres.
- Public and private repository visibility.
- Repository starring and un-starring for signed-in users.
- Search and language filtering.
- Responsive dashboard layout and mobile navigation.

## Supabase setup

The current connected Supabase project is `txabbzuocgukuazwxefv` in the Frankfurt region.

The database migrations create:

- `public.profiles` — user profile metadata.
- `public.repositories` — repository metadata and visibility.
- `public.repository_stars` — per-user stars.

Row Level Security is enabled on all three tables. Anonymous visitors can read public repositories. Signed-in users can create and manage their own repositories and their own stars. Private repositories are only visible to their owner.

The browser uses only the Supabase project URL and publishable key. Never put a database password, Supabase secret/service-role key, or GitHub personal access token in frontend code or commit them to this repository.

## Repository file storage

Repository metadata and visibility remain in Supabase. File content is designed to live in one private GitHub repository named `Github-Storage`, under `<username>/<repository>/<path>`. Empty app repositories do not create folders; the first committed file creates the path. The Supabase Edge Function `github-storage` has been deployed with list/read/write/delete actions and reads the `GITHUB_TOKEN` secret server-side.

Before file operations can succeed, create a **private** GitHub repository named `Github-Storage` under `niklas-h1y`, then ensure the fine-grained token stored as Supabase secret `GITHUB_TOKEN` has access to that repository and `Contents: Read and write` plus `Metadata: Read-only`. Never expose that token in browser code.

The first backend version limits each file to 750 KiB and commits each file separately to the storage repository's `main` branch. The repository page now has a directory browser, nested-folder navigation, text-file create/edit, multi-file upload, folder upload, and binary download. All app repositories share that Git history; independent branch mapping, atomic multi-file commits, rename/delete UI, and end-to-end verification are still pending. The earlier Supabase Storage bucket/schema is dormant and is not used by this backend.

## Current limitations

This is not yet a complete GitHub API clone. The file browser/editor/upload UI and deployed file-storage backend are implemented, but end-to-end file operations are blocked until the private `Github-Storage` repository exists and is accessible to the token. Repository-scoped commit history, rename/delete UI, issues, pull requests, collaborators, build workers, and Pages publishing remain to be implemented.

## Project structure

- `index.html` — application shell, repository modal, and authentication dialog
- `styles.css` — responsive visual system
- `app.js` — Supabase client, authentication, repository CRUD, and stars


## Profile and repositories experience

The main page now recreates a GitHub-style user profile and repository listing:
- Profile avatar, display name, username, bio, location, and website.
- Edit Profile dialog with persistent Supabase profile updates.
- Repository search, visibility filter, language filter, and sorting.
- New Repository dialog with Public and Private visibility choices.
- Repository metadata is stored in Supabase; the selected visibility is saved as `public` or `private`.

### Privacy model
- Public repositories can be read by visitors.
- Private repositories can only be read by their owner under Row Level Security.
- Repository creation and profile updates require an authenticated user.
- The browser uses only the Supabase publishable key. RLS policies enforce access; hiding a repository in the UI is not used as a security boundary.

The profile table includes `bio`, `location`, and `website` fields in addition to username, display name, and avatar URL.
