# Plan: Issues

## Goal
Provide repository-scoped issue tracking with creation, discussion, labels, assignment, and lifecycle management.

## Scope
- List open and closed issues with search and filters.
- Create an issue with title and Markdown description.
- Show issue detail with comments, labels, assignees, and timestamps.
- Add comments and edit or close/reopen issues according to permissions.
- Support basic labels and optional milestones in a later increment.

## Data and architecture
- Proposed tables: `issues`, `issue_comments`, `issue_labels`, and join tables for issue-label and issue-assignee relationships.
- Every issue and comment belongs to a repository.
- Use authenticated user IDs as author/actor references.
- Use database constraints for valid states and foreign keys.
- Add indexes for repository, state, creation time, and relationships.

## Implementation steps
1. Create migrations for issue and comment data, constraints, indexes, and RLS.
2. Define permissions: public read for public repositories; private read for repository members/owners; write limited to authorized collaborators.
3. Build issue list, filter/search, and pagination.
4. Build issue creation and detail pages.
5. Add comments, edit, close, and reopen actions.
6. Add labels and assignees; add milestones after core issue flows are stable.
7. Test permission boundaries, validation, and concurrent updates.

## Security
- RLS must enforce repository visibility and write permissions for every table.
- Derive the author from `auth.uid()`; never trust a client-provided author ID.
- Sanitize rendered Markdown and escape HTML.
- Validate title/body lengths and rate-limit abuse-prone writes where possible.

## Acceptance criteria
- Users can list and create issues where permitted.
- Comments appear in chronological order and identify their authenticated author.
- Filters and open/closed state work.
- Unauthorized users cannot read private-repository issues or write to repositories they do not control.
- Markdown is rendered safely.

## Dependencies
- Repository pages and a repository collaborator/permission model (initially owner-only writes are acceptable).

## Out of scope
- GitHub issue import/export, advanced automation, project boards, and complex notification rules.
