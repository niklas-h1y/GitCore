# Repository content architecture decisions

Status: decisions for the file/build/Pages workstream. Repository storage foundation is implemented in the Supabase project.

## 1. Source-of-truth model

The canonical content graph is:

`repository -> branches -> immutable commits -> immutable tree snapshots -> path entries -> immutable blobs`

- A branch is a mutable named pointer to its current commit.
- A commit records its repository, branch, parent commit, tree snapshot, message, author, and timestamp.
- Each commit references a complete tree snapshot. Directories are implicit from slash-separated file paths; only files have tree-entry rows.
- A tree entry maps one normalized repository-relative path to one blob.
- A blob is content-addressed by SHA-256 within its repository. Repeated content in the same repository reuses the same blob metadata/object.
- Old commits, trees, entries, and blob objects are not edited in place. New work creates a new tree and commit.
- Full Git object format and clone/push protocol compatibility are explicitly out of scope for this implementation.

## 2. File storage

All file bytes, including small text files, use the private Supabase Storage bucket `repository-blobs`. Postgres stores metadata and references only.

Reason: one binary-safe path for text and binary files, predictable authorization, and no large byte payloads in Postgres rows. The object key is `<repository-uuid>/<sha256>`. The bucket is private; Storage RLS permits reads only when the repository is public or the caller owns it, and permits uploads only to the repository owner.

- Maximum individual file: 50 MiB.
- Maximum files in one commit/upload batch: 100.
- Maximum aggregate upload batch: 100 MiB.
- Blob objects are immutable to clients: no update or delete Storage policy. A later garbage collector must remove only unreferenced objects through a controlled server-side process.
- MIME type is metadata, not a trust signal. Rendered content must be escaped/sanitized and served with safe response headers.
- SHA-256 is the content identity. The upload workflow must calculate/verify the digest before metadata is committed; the database currently validates digest format and object-key correspondence, not the bytes inside Storage.

## 3. Path normalization

Paths are UTF-8 repository-relative paths using forward slashes.

Reject:
- Absolute paths, leading/trailing slash, repeated separators, empty path segments.
- `.` and `..` path segments, Windows drive prefixes, and backslashes.
- NUL/control characters and paths longer than 1,024 UTF-8 bytes.
- More than 20 path segments.
- Duplicate paths in one change set.

Directory names are derived from file paths. A later upload UI must normalize browser-provided relative paths before upload and show validation errors before transfer.

## 4. Authorization contract

- Supabase Auth identifies the caller; never trust a client-supplied owner ID.
- Every content query is scoped to its repository and protected by RLS.
- Public repositories permit anonymous reads of metadata and blob objects. Private repositories permit reads only to their owner; there is no collaborator model yet.
- Only the repository owner may create branches, blobs, trees, entries, and commits or advance branch heads.
- Commit creation uses an invoker-rights Postgres RPC. It resolves the repository, checks ownership, locks the branch row, checks the expected current head, validates changes and uploaded-object existence, writes the new snapshot/commit, and advances the branch head in one transaction.
- Branch head updates are checked against commits in the same repository. Cross-repository tree/blob references are blocked by composite foreign keys.
- No service-role key or database password is shipped to the browser. Future build/deploy workers receive only scoped, short-lived capabilities.

## 5. Build jobs and deployment artifacts

Planned data model (to be added with the build/Pages phases):
- Build job: repository, immutable source commit, requested target/config, status (`queued`, `running`, `succeeded`, `failed`, `cancelled`), bounded logs, timestamps, and failure summary.
- Build artifact: immutable artifact ID, source commit, build job, output manifest, byte size, and Storage location.
- Deployment: repository, source commit, artifact ID, stable site URL, status, and timestamps.
- Build artifacts are separate from source blobs. Keep the current published artifact plus up to 10 previous successful artifacts or 30 days of history, whichever limit is reached first. Failed-job logs are retained for 14 days. The active deployment remains available until replaced or unpublished.
- Temporary build workspaces are ephemeral and deleted after each job. Temporary uploads and unreferenced blobs require a later scheduled cleanup process.

## 6. Supported build targets and isolation

Initial supported targets:
- Static HTML/CSS/JavaScript with no compilation step.
- Vite-based static frontend builds, subject to the restricted dependency/install policy.

Not supported initially:
- Arbitrary shell/build commands, Dockerfiles, server-side Node runtimes, Next.js server rendering, Python/Java/.NET/Go/Rust/native compilation, package lifecycle scripts, native addons, privileged binaries, or workloads requiring unrestricted network access.

Initial worker guardrails (to be enforced when the build worker is implemented):
- Ephemeral isolated worker; 2 vCPU, 2 GiB RAM, 5 GiB temporary disk, and 5-minute wall-clock limit per job.
- No database password, Supabase service-role/secret key, user session token, or deployment secret in the worker.
- Read-only immutable source snapshot and a narrowly scoped write-only artifact destination.
- Dependency downloads restricted to approved package registries; package lifecycle scripts disabled initially. No general outbound network access.
- Build command and output directory are allowlisted/validated. Never run arbitrary repository-provided shell commands.

These are initial product limits, not claims that a build runner is already deployed.
