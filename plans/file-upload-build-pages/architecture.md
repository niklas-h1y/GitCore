# Repository content architecture decisions

Status: GitHub-backed file storage backend deployed. The browser file UI and build/Pages workflows remain future steps.

## 1. Source of truth

- Supabase Auth remains the identity provider.
- Supabase Postgres stores profiles, repository metadata, visibility, stars, and authorization-relevant ownership.
- One private GitHub repository, `niklas-h1y/Github-Storage`, stores all repository file bytes and Git trees.
- The storage path for a user's repository is `<username>/<repository-name>/<relative-file-path>`.
- Git does not store empty directories. A username/repository path appears automatically when the first file is committed; no placeholder folders are created for empty repositories.
- The app's repository records remain in Supabase. Creating an empty app repository does not create any file or folder in GitHub storage.

## 2. Storage backend and API

The deployed Supabase Edge Function is `github-storage`:

- `list`: list files and directories at a repository-relative path.
- `read`: read a file.
- `write`: create or replace a file and create a GitHub commit.
- `delete`: delete a file and create a GitHub commit.

The function calls the GitHub REST Contents API. The GitHub fine-grained token is stored only as the Edge Function secret `GITHUB_TOKEN`; it is never sent to the browser or written into the app repository.

Storage repository configuration is currently fixed to `niklas-h1y/Github-Storage` and its `main` branch. The app repository's default branch remains metadata until branch mapping is implemented.

Initial API limits:
- 750 KiB maximum file size per write.
- 1,024 UTF-8 bytes maximum path length.
- Maximum 20 path segments.
- Relative paths only; reject absolute paths, empty segments, backslashes, control characters, `.`, and `..`.
- Writes are sequential; each file write currently creates its own GitHub commit. Multi-file atomic commits and large/binary upload streaming are not implemented yet.

## 3. Authorization and privacy

- The Edge Function validates a supplied Supabase access token against Supabase Auth.
- Repository metadata is queried with the caller's JWT (or the anonymous publishable key for public reads), so Postgres RLS decides whether the repository row is visible.
- Public repository files can be read by visitors because the repository row is visible under public-read RLS.
- Private repository files are only readable when RLS exposes that repository row to its owner.
- Writes and deletes require a valid signed-in Supabase user whose ID exactly matches the repository row's `owner_id`.
- The function derives the owner's username from the Supabase profile row. It does not trust a client-supplied username, owner ID, storage path prefix, or GitHub repository name.
- The storage GitHub repository must remain private. Never expose its token or give browser clients direct access.
- There is no host-admin override in this first backend version; admin access must be added through a server-verified role, not a username supplied by the browser.

The Edge Function gateway has `verify_jwt=false` only because it supports anonymous reads of public repositories. It manually validates any supplied bearer token with Supabase Auth, and rejects unauthenticated writes.

## 4. Git history trade-offs

All user repositories share the storage repository's `main` branch. Each Contents API file write makes a commit in that shared Git history. This is a practical first storage backend, but it is not equivalent to independent native Git repositories:
- Commits from different app repositories share one GitHub history.
- Multi-file changes are not atomic yet.
- App-level branch names are not mapped to separate Git refs yet.
- The UI must filter and present app-level history using repository-scoped metadata in a later phase.

A future Git Data API implementation can batch multiple file changes into one tree/commit and improve app-level commit mapping.

## 5. Supabase Storage schema from the earlier design

The earlier `repository-blobs` bucket and repository blob/tree/commit metadata tables were created during the initial architecture phase, but this GitHub-backed implementation does not upload file contents to that bucket. No user file content has been migrated. Keep the existing schema for now; do not write new content to it. A later cleanup migration can remove unused Storage policies/tables after the new workflow is verified.

## 6. Build jobs and deployment artifacts

Build jobs, build artifacts, and Pages deployments are not implemented by this backend yet. Future workers should fetch a repository snapshot through the authenticated backend and store build output separately from source files. Never execute arbitrary repository code in an Edge Function or with privileged backend credentials.

## 7. Build isolation requirements

Initial supported targets should remain limited to static HTML/CSS/JavaScript and a controlled Vite build. Do not execute arbitrary shell commands, Dockerfiles, native addons, server-side runtimes, or unrestricted network workloads. Build workers must be isolated, ephemeral, resource-limited, and must not receive the GitHub storage token or Supabase secret keys.
