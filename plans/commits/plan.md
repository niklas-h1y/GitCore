# Plan: Commits and History

## Goal
Create immutable commits, show repository history, and connect each commit to a file tree.

## Scope
- Display recent commits for the selected branch.
- Show commit message, author, timestamp, and abbreviated identifier.
- Open a commit detail view with changed-file summary and diff.
- Provide a basic authenticated workflow to create a commit from staged file changes.
- Preserve parent relationships and branch history.

## Data and architecture
- Use immutable commit records referencing a tree snapshot and parent commit(s).
- Proposed fields include repository ID, tree ID, parent commit IDs, author user ID, message, and created timestamp.
- Store file changes as immutable blobs/tree entries; do not overwrite historical content.
- Branch heads point to a commit and are the mutable reference.
- Use a transaction or compare-and-swap update when advancing a branch head to prevent lost updates.

## Implementation steps
1. Finalize the branch/commit/tree/blob schema with foreign keys and indexes.
2. Add RLS policies so only authorized repository writers can create objects or move branch heads.
3. Implement commit history queries with cursor pagination.
4. Build the commit list and commit detail views.
5. Implement a minimal change staging flow and commit form.
6. Generate file diffs between parent and new commit, with a safe fallback for binary/large files.
7. Add concurrency handling when two writes target the same branch head.

## Security and integrity
- Commit objects should be immutable after creation.
- Verify repository write permission for every mutation.
- Validate parent commit and tree belong to the same repository.
- Do not accept author identity from the browser; derive it from the authenticated session.
- Apply limits to diff generation and file sizes.

## Acceptance criteria
- History is ordered and paginated reliably.
- Each commit opens the correct tree snapshot.
- A commit records its parent and authenticated author.
- Concurrent branch updates fail safely rather than silently overwriting one another.
- Users without write permission cannot create commits or change branch heads.

## Dependencies
- File browsing data model, repository pages, and branch management.

## Out of scope
- Complete Git protocol compatibility, signed commits, rebasing, cherry-picking, and advanced merge algorithms.
