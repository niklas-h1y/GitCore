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

## Current limitations

This is not yet a complete GitHub API clone. Repository records are stored in Supabase, but Git object storage, file browsing, commits, issues, pull requests, collaborators, and GitHub OAuth/API integration are not implemented yet. Navigation for those areas remains a placeholder.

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
