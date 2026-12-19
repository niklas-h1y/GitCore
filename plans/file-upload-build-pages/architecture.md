# Workspace metadata and repository storage architecture

Status: GitHub-backed metadata registry and file backend deployed. Browser end-to-end verification remains outstanding.

## 1. Source of truth

- Supabase Auth is the identity provider only.
- The application UI lives in `niklas-h1y/Github`.
- One private GitHub repository, `niklas-h1y/Github-Storage`, stores all workspace metadata and repository files.
- `.github-workspace/registry.json` is the metadata source of truth. It maps immutable Supabase Auth user UUIDs to unique usernames and stores profile fields, repository records, visibility, default branches, and stars.
- Repository files use `<username>/<repository-name>/<relative-file-path>`.
- Empty directories are implicit; the first committed file creates the path.
- Supabase Postgres profile/repository tables and the earlier repository-content tables/bucket are not used by the app data path.

## 2. Authentication and trusted API

The deployed Supabase Edge Function is `github-storage` (version 6):

- It validates any supplied Supabase bearer token by calling Supabase Auth.
- It uses the server-only `GITHUB_TOKEN` secret for GitHub API calls.
- It reads/writes the private registry and serves metadata actions: `get_profile`, `list_repositories`, `create_repository`, `update_profile`, and `toggle_star`.
- It serves file actions: `list`, `read`, `write`, and `delete`.
- The browser never supplies the owner UUID or username used to form a storage path for file operations. The function resolves both from the repository record and user mapping in the private registry.
- Registry writes include the current GitHub content SHA. GitHub rejects stale SHA updates; the function returns a conflict rather than silently replacing concurrent metadata changes.

## 3. Authorization and privacy

- Anonymous callers can read profiles and repositories that are explicitly public.
- Private repository records and files are only returned to the authenticated owner.
- Profile/repository creation and profile updates require a valid Supabase user.
- Starring requires a valid user and a repository the user can read.
- File writes/deletes require a valid user whose Auth UUID exactly matches the repository owner UUID in the registry.
- Usernames are unique case-insensitively and validated server-side.
- Usernames are immutable in this release because changing a username requires a safe migration of all file paths under that username.
- The GitHub storage repository must remain private. The GitHub token must remain in the Edge Function secret store.

The function keeps `verify_jwt=false` because public repository reads are supported. It manually validates every supplied bearer token and rejects unauthenticated writes.

## 4. File API limits and history trade-offs

- 750 KiB maximum file size per write.
- 1,024 UTF-8 bytes maximum path length.
- Maximum 20 path segments.
- Relative paths only; rejects absolute paths, empty segments, backslashes, control characters, `.`, and `..`.
- Each file change creates a separate commit on the shared storage repository's `main` branch.
- This is not equivalent to independent native Git repositories: histories are shared, branch names are not independently mapped, and multi-file writes are not atomic.
- Metadata writes use GitHub Contents API blob SHA optimistic concurrency. Concurrent registry mutations may receive HTTP 409/422 and should be retried after reloading the registry.

## 5. Migration state and deferred cleanup

The existing account UUID `d8739e55-d640-4ba3-ab94-9ac18e07d5df` is mapped to username `niklas-s2013` in the private registry. The two test repository rows were deleted before migration; the account itself was retained. No repository records were migrated because there were no remaining repositories.

The old Supabase tables and `repository-blobs` bucket are intentionally left in place for now. They are no longer read or written by the frontend/Edge Function. Drop them only in a separately reviewed cleanup after end-to-end verification.

## 6. Build jobs and Pages

Build jobs, build artifacts, and Pages deployments are not implemented. Future workers must fetch immutable repository snapshots and execute builds in isolated, ephemeral, resource-limited environments. Never execute arbitrary repository code in an Edge Function or with privileged backend credentials.
