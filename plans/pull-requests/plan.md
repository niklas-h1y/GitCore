# Plan: Pull Requests

## Goal
Enable users to propose changes from a head branch into a base branch, review diffs, discuss changes, and merge safely.

## Scope
- Create a pull request by selecting head and base branches.
- List open, closed, and merged pull requests.
- Show PR description, branch comparison, changed files, and commit list.
- Add general comments and review comments.
- Support review states (comment, approve, request changes).
- Merge using a safe branch-head check; start with squash or merge-commit strategy.

## Data and architecture
- Proposed tables: `pull_requests`, `pull_request_reviews`, `pull_request_comments`, and optionally `pull_request_review_comments`.
- A PR references a repository, head branch, base branch, and the head/base commit SHAs captured at creation.
- Compute diffs from immutable commit/tree data.
- Track state transitions explicitly: open, closed, merged.
- Merge must validate that the base branch head has not changed unexpectedly and must create a merge commit/tree atomically.

## Implementation steps
1. Define PR schema, constraints, indexes, and RLS policies.
2. Require distinct valid head and base branches in the same repository for the initial version.
3. Build PR creation form and list with state filters.
4. Build PR detail view with commit list, changed files, and diff.
5. Add conversation comments and structured reviews.
6. Implement merge validation and an atomic branch-head update.
7. Add close/reopen actions and status indicators.
8. Test stale base branches, conflicting updates, permission failures, and merged-state consistency.

## Security and integrity
- Only authorized writers may create PRs or merge into protected branches.
- Reviewers must have read access to the repository.
- Never trust branch names, commit IDs, author IDs, or mergeability claims from the client.
- Enforce state transitions and branch ownership/authorization in trusted database or server-side logic.
- Do not use a privileged service key in frontend code.

## Acceptance criteria
- PRs compare the intended head and base snapshots.
- Review comments and review states are persisted and attributed to authenticated users.
- Merge cannot silently overwrite a newer base-branch head.
- Closed and merged states are distinct and accurate.
- Private repository data remains protected by RLS.

## Dependencies
- Repository pages, branches, file trees, immutable commits, and a collaborator permission model.

## Out of scope
- Cross-repository/fork PRs, CI checks, branch protection rules, automatic conflict resolution, and GitHub API compatibility.
