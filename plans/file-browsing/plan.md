# Plan: Repository File Browsing

## Goal
Display the contents of a repository by branch and directory, with file previews and navigation.

## Scope
- List files and folders at the selected branch and path.
- Navigate into folders and back through breadcrumbs.
- Preview supported text files with syntax highlighting where practical.
- Show binary/unsupported-file messages and file size metadata.
- Switch branches and display the selected branch in the URL or page state.

## Data and architecture
- Store Git-like content in a normalized model rather than putting file contents in repository metadata.
- Proposed tables: `repository_branches`, `repository_commits`, `repository_trees`, and `repository_blobs` (or an equivalent object-storage design).
- Represent trees as directory entries referencing blobs or subtrees; deduplicate immutable blobs by content hash.
- Keep large/binary objects in Supabase Storage, with metadata in Postgres.
- Use repository ownership and visibility checks consistently with existing repository RLS.
- Treat branch names and paths as untrusted input; normalize paths and reject traversal attempts.

## Implementation steps
1. Decide and document the Git-object representation and maximum supported file size.
2. Add branch, tree-entry, and blob metadata migrations with indexes and RLS.
3. Implement a read API that resolves repository -> branch -> commit/tree -> path.
4. Build directory listing, breadcrumbs, branch selector, and file preview components.
5. Add language detection and safe syntax highlighting for text content.
6. Add pagination or lazy loading for large directories and size limits for previews.
7. Test empty repositories, nested paths, missing paths, binary files, large files, and private access.

## Security and reliability
- Do not render repository content as trusted HTML; escape content and sanitize any Markdown preview.
- Never expose storage service credentials.
- Enforce read permissions server-side/RLS before returning file metadata or signed storage URLs.
- Prevent path traversal and restrict resource-intensive previews.

## Acceptance criteria
- Users can navigate folders and return using breadcrumbs.
- Branch selection changes the displayed tree.
- Text files render safely; unsupported files receive a clear fallback.
- Private files are inaccessible to unauthorized users.
- Large directories and files do not freeze the interface.

## Dependencies
- Repository pages and a defined commit/tree/blob data model.

## Out of scope
- Full Git clone/push protocol, merge conflict resolution, and online IDE editing.
