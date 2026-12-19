# Plan: File Management, Build/Compile, and GitHub Pages

> Work through this plan one checkbox at a time. Implement, verify, and commit each checkbox independently before moving on. Keep this file updated as work is completed.

## Product goal

Turn repository pages into a usable source-code workflow: users can add files in the browser, upload files and folders, browse and edit source files, create commits, run supported build/compile commands safely, and publish eligible repositories as websites through GitHub Pages-style hosting.

## Scope and non-goals

- Support browser-based file creation, editing, upload, download, and deletion.
- Preserve file history through commits rather than overwriting repository history.
- Support static-site publishing and a controlled set of build tools.
- Keep public/private repository permissions enforced by Supabase RLS and server-side authorization.
- Do not execute arbitrary user code in the browser, Supabase database, or an unrestricted server process.
- Full Git clone/push protocol compatibility is a separate future project.

## Architecture decisions

- [x] Define and document the repository content model: repository -> branches -> commits -> immutable tree snapshots -> file blobs. See `architecture.md`.
- [x] Choose blob storage for small text files versus Supabase Storage for larger/binary files; document limits and thresholds. All file bytes use private Supabase Storage; Postgres stores metadata.
- [x] Define maximum upload size, total request size, file count per upload, and directory depth: 50 MiB/file, 100 MiB/batch, 100 files, 20 path segments.
- [x] Define path normalization that rejects absolute paths, traversal, backslashes, control characters, invalid names, paths over 1,024 bytes, and depth over 20.
- [x] Define a shared authorization contract: RLS scopes reads/writes to public repositories or their owner; the commit RPC verifies ownership and branch head server-side.
- [x] Decide how build jobs and deployment artifacts are represented, retained, and cleaned up. See `architecture.md` (implementation remains in later phases).
- [x] Document supported languages/build systems and explicitly list unsupported or unsafe build features. See `architecture.md` (build runner not yet implemented).

## Phase 1 — Repository storage foundation

- [x] Create schema for branches and branch heads, including a default branch for each repository; existing repositories are backfilled and new repositories receive a default branch.
- [x] Create immutable commit metadata with parent commit, tree reference, message, author, and timestamp.
- [x] Create tree/directory-entry records mapping normalized file paths to blobs; directories are implicit from path segments.
- [x] Create blob metadata with content hash, byte size, MIME type, and Storage object location.
- [x] Add indexes, foreign keys, uniqueness constraints, and cascade behavior.
- [x] Enable RLS on every exposed table and add owner-authorized policies; historical commits, trees, entries, and blobs are immutable.
- [x] Add public-read policies only for content belonging to public repositories.
- [x] Verify private repository content is hidden from anonymous and simulated second-account reads; unauthorized writes are rejected.
- [x] Add transactional server-side operations for creating commits and advancing branch heads safely, with branch locking and expected-head concurrency checks.
- [x] Add private-bucket Storage policies for public/private repository visibility and owner-only uploads; no service-role credentials are used by the client.
- [x] Test authorization, duplicate paths, invalid/traversal paths, missing blobs, and cross-repository references.

## Phase 2 — Browse and create files

- [ ] Replace the repository empty-state-only Code view with a branch-aware directory listing.
- [ ] Display folders before files, with stable sorting and file type/size metadata.
- [ ] Add clickable folder navigation and path breadcrumbs.
- [ ] Add an empty-directory/repository onboarding state with a clear first-file action.
- [ ] Add a **Create new file** action available to repository writers.
- [ ] Build a file editor with filename/path, editable content, unsaved-change indication, and validation.
- [ ] Support nested paths such as src/index.js.
- [ ] Add a commit message field and commit action to save a new file as a commit.
- [ ] Add file preview for common text and source formats.
- [ ] Render Markdown safely; never inject repository content as trusted HTML.
- [ ] Add a clear fallback for binary, oversized, and unsupported files.
- [ ] Add file download using an authorized response or short-lived signed URL.
- [ ] Test root files, nested files, empty files, special characters, large files, and missing paths.

## Phase 3 — Upload files and folders

- [ ] Add an **Upload files** action to the repository Code view.
- [ ] Implement drag-and-drop and file-picker upload.
- [ ] Support selecting multiple files in one upload.
- [ ] Preserve relative folder paths when the browser provides directory-upload support.
- [ ] Show a pre-upload list with filename, size, destination path, and validation errors.
- [ ] Validate file count, size, path, MIME metadata, and repository write permission before transfer.
- [ ] Show per-file progress, overall progress, cancel, retry, and partial-failure states.
- [ ] Upload binary data without converting it to lossy text.
- [ ] Prevent overwriting an existing path silently; require an explicit replace/keep-both decision.
- [ ] Stage successful uploads as one logical change set.
- [ ] Require a commit message and create a commit for uploaded files.
- [ ] Clean up abandoned temporary uploads and failed multipart/chunked uploads.
- [ ] Test multi-file uploads, folder structure, duplicate names, interrupted uploads, retries, and unauthorized uploads.

## Phase 4 — Edit, rename, and delete files

- [ ] Add an **Edit file** action for supported text files.
- [ ] Save edits as new commits; do not mutate old commit snapshots.
- [ ] Add rename/move with path validation and collision detection.
- [ ] Add delete with confirmation and a commit message.
- [ ] Add unsaved-change protection when navigating away.
- [ ] Add optimistic concurrency checks so stale edits cannot silently replace newer content.
- [ ] Test edit/rename/delete permissions and history preservation.

## Phase 5 — Commit history and diffs

- [ ] Add a commit history view for the selected branch.
- [ ] Show commit message, author, date, and abbreviated commit ID.
- [ ] Add a commit detail page listing changed files.
- [ ] Generate text diffs with size limits and a binary-file fallback.
- [ ] Link each file view to its version at the selected commit.
- [ ] Add pagination for long histories.
- [ ] Test first commit, subsequent commits, deleted files, renames, and concurrent updates.

## Phase 6 — Build and compile pipeline

- [ ] Define the first supported build targets (start with static HTML/CSS/JavaScript and a small documented set such as Vite).
- [ ] Add repository build settings: build command, install command, output directory, and optional environment configuration.
- [ ] Validate build settings against an allowlist; do not accept arbitrary shell commands by default.
- [ ] Design an isolated, ephemeral build worker with CPU, memory, disk, network, and execution-time limits.
- [ ] Ensure build workers have no Supabase service-role key, database password, deployment secret, or other privileged credentials.
- [ ] Decide dependency-install network policy and defend against dependency/resource abuse.
- [ ] Add a build-job queue and job status model (queued, running, succeeded, failed, cancelled).
- [ ] Add a build log stream with secret redaction and bounded log retention.
- [ ] Add a build trigger from the repository UI.
- [ ] Fetch an immutable commit snapshot as build input so builds are reproducible.
- [ ] Store build artifacts separately from source blobs.
- [ ] Display clear compiler/build errors and link them to relevant log output.
- [ ] Add cancellation, timeout handling, cleanup, and retry rules.
- [ ] Test successful builds, syntax/build failures, timeouts, resource limits, malicious paths, and private repository isolation.
- [ ] Document that unsupported languages/toolchains are not compiled until a safe runner exists.

## Phase 7 — GitHub Pages-style publishing

- [ ] Define Pages eligibility and visibility rules, including how private repositories and private artifacts are handled.
- [ ] Add a Pages settings panel to repository settings.
- [ ] Let the owner choose the source branch and folder or a successful build output directory.
- [ ] Validate that the selected source/output contains an index.html entry point.
- [ ] Add a deployment record model with source commit, artifact ID, URL, status, and timestamps.
- [ ] Build a static artifact publisher that publishes only selected build output, never source secrets.
- [ ] Generate a stable site URL per repository and document its URL format.
- [ ] Serve published files with correct MIME types, cache headers, and safe path handling.
- [ ] Support SPA fallback configuration as an explicit setting.
- [ ] Add deployment progress, success, failure, and logs to the repository UI.
- [ ] Add redeploy and disable/unpublish actions.
- [ ] Trigger optional automatic deployments when the configured branch receives a successful commit/build.
- [ ] Add custom-domain support only after stable hosting works; include domain ownership verification and HTTPS.
- [ ] Test public/private access, missing index files, broken builds, stale deployments, unpublishing, and path traversal.

## Phase 8 — User experience and quality

- [ ] Add responsive layouts for directory listings, editor, upload flow, build logs, and Pages settings.
- [ ] Add accessible keyboard navigation, focus states, labels, and progress announcements.
- [ ] Add loading, empty, permission-denied, offline, and retry states to every new workflow.
- [ ] Add clear success notifications with links to the resulting commit or deployment.
- [ ] Add limits and pagination so large repositories do not freeze the interface.
- [ ] Add end-to-end tests for create -> upload -> commit -> browse -> build -> publish.
- [ ] Verify the complete workflow with both a public repository and a private repository.
- [ ] Verify on desktop and mobile browsers; capture screenshots before calling the UI finished.
- [ ] Update README with setup, storage limits, supported build targets, security model, and Pages deployment instructions.

## Suggested delivery order

1. Storage model and RLS.
2. Browse/create files.
3. Upload files and folders.
4. Edit/rename/delete.
5. Commit history and diffs.
6. Sandboxed build/compile pipeline.
7. Static Pages publishing.
8. End-to-end testing, documentation, and polish.

## Definition of done

A checkbox is complete only when the feature is implemented, its relevant tests pass, security/permission behavior is verified, and the change is committed. Update this plan in the same commit or the immediately following commit. Never mark a step complete based only on UI mockups or placeholder buttons.
