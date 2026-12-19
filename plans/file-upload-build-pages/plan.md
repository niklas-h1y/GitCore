# Plan: File Management, Build/Compile, and GitHub Pages

> Work through this plan one checkbox at a time. Implement, verify, and commit each checkbox independently before moving on. Keep this file updated as work is completed.

## Product goal

Turn repository pages into a usable source-code workflow: users can add files in the browser, upload files and folders, browse and edit source files, create commits, run supported builds safely, and publish eligible repositories as websites.

## Architecture decisions

- [x] Choose one private GitHub storage repository, `niklas-h1y/Github-Storage`, as the source-file backend.
- [x] Define the storage path as `<username>/<repository>/<relative-path>`; folders are implicit and are created only when the first file is committed.
- [x] Keep Supabase Auth, profiles, repository metadata, visibility, and ownership in Supabase Postgres.
- [x] Store the GitHub fine-grained token only in the Supabase Edge Function secret `GITHUB_TOKEN`.
- [x] Define server authorization: query repository metadata under the caller's RLS context; derive username from the profile row; require owner ID match for writes/deletes.
- [x] Define initial path limits and traversal protection (1,024 UTF-8 bytes, 20 segments, relative paths only).
- [x] Document the shared Git history trade-off and the future need for app-level commit mapping and atomic multi-file commits.
- [x] Deploy the `github-storage` Edge Function with list/read/write/delete actions.
- [ ] Create the private `Github-Storage` repository and grant the `GITHUB_TOKEN` access to it.
- [ ] Exercise the deployed function with one public repository and one private repository after storage provisioning.

## Current implementation status (pending storage provisioning)

The `github-storage` Edge Function is deployed (version 4). The repository page now contains the directory browser, folder navigation, create/edit text editor, multi-file upload, folder upload, binary upload, and binary download UI. The function enforces Supabase RLS visibility, owner-only writes, path traversal checks, and explicit overwrite confirmation. These items remain unchecked below until the private storage repository is provisioned and end-to-end tests pass.

## Phase 1 — Browse and create files

- [ ] Replace the repository empty-state-only Code view with a branch-aware directory listing.
- [ ] Display folders before files, with stable sorting and file type/size metadata.
- [ ] Add clickable folder navigation and path breadcrumbs.
- [ ] Add an empty-repository onboarding state with a clear first-file action.
- [ ] Add a **Create new file** action available to repository writers.
- [ ] Build a file editor with filename/path, editable content, unsaved-change indication, and validation.
- [ ] Support nested paths such as `src/index.js`.
- [ ] Add a commit message field and commit action to save a file.
- [ ] Add safe Markdown and text previews; never inject repository content as trusted HTML.
- [ ] Add download behavior for binary files.
- [ ] Test root files, nested files, empty files, special characters, size limits, and missing paths.

## Phase 2 — Upload files and folders

- [ ] Add an **Upload files** action to the repository Code view.
- [ ] Implement drag-and-drop and file-picker upload.
- [ ] Support selecting multiple files in one upload.
- [ ] Preserve relative folder paths when browser directory-upload support is available.
- [ ] Show a pre-upload list with filename, size, destination path, and validation errors.
- [ ] Add binary-safe, size-bounded upload handling.
- [ ] Show per-file progress, retry, and partial-failure states.
- [ ] Prevent overwriting existing paths silently; require explicit replacement.
- [ ] Implement multi-file batch commits using Git Data API trees so a batch is atomic.
- [ ] Test multi-file uploads, folder structure, duplicate names, retries, and unauthorized uploads.

## Phase 3 — Edit, rename, and delete files

- [ ] Add an **Edit file** action for supported text files.
- [ ] Save edits as new commits; preserve previous versions.
- [ ] Add rename/move with path validation and collision detection.
- [ ] Add delete with confirmation and a commit message.
- [ ] Add unsaved-change protection and optimistic concurrency.
- [ ] Test edit/rename/delete permissions and history preservation.

## Phase 4 — Commit history and diffs

- [ ] Add repository-scoped commit metadata mapping app repositories to GitHub storage commits.
- [ ] Add a commit history view filtered to the selected app repository.
- [ ] Show commit message, author, date, and abbreviated commit ID.
- [ ] Add commit detail and text diff views.
- [ ] Link each file view to its version at the selected commit.
- [ ] Add pagination and tests for concurrent updates.

## Phase 5 — Build and compile pipeline

- [ ] Define supported targets (static HTML/CSS/JavaScript first, then a restricted Vite target).
- [ ] Add allowlisted build settings and validate output directories.
- [ ] Design an isolated, ephemeral worker with CPU, memory, disk, network, and execution-time limits.
- [ ] Ensure build workers never receive the GitHub storage token or Supabase secret keys.
- [ ] Add build-job queue, status, bounded logs, cancellation, timeout, and cleanup.
- [ ] Fetch an immutable repository snapshot as build input.
- [ ] Store build artifacts separately from source files.
- [ ] Test successful builds, failures, timeouts, resource limits, and private repository isolation.

## Phase 6 — GitHub Pages-style publishing

- [ ] Define Pages eligibility and visibility rules.
- [ ] Add Pages settings and source branch/output selection.
- [ ] Require a valid `index.html` entry point.
- [ ] Add deployment records with source commit, artifact, URL, status, and timestamps.
- [ ] Publish only selected build output, never source secrets.
- [ ] Serve published files with correct MIME types, cache headers, and safe path handling.
- [ ] Add redeploy, disable/unpublish, and deployment logs.
- [ ] Test public/private access, missing index files, stale deployments, and path traversal.

## Phase 7 — User experience and quality

- [ ] Add responsive directory, editor, upload, build-log, and Pages layouts.
- [ ] Add keyboard accessibility, focus states, and progress announcements.
- [ ] Add loading, empty, permission-denied, offline, and retry states.
- [ ] Add end-to-end tests for create -> upload -> commit -> browse -> build -> publish.
- [ ] Verify public and private repositories on desktop and mobile browsers.
- [ ] Capture screenshots before calling the UI finished.
- [ ] Update README with setup, limits, storage architecture, security model, and Pages instructions.

## Definition of done

A checkbox is complete only when implemented, relevant tests pass, security/permission behavior is verified, and the change is committed. Never mark UI mockups or unverified behavior complete.
