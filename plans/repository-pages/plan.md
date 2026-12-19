# Plan: Repository Pages

## Goal
Give every repository a dedicated page with GitCore navigation, metadata, and activity context.

## Scope
- Route to a repository using its owner and repository name (for example, `/:owner/:repo`).
- Show repository name, owner, description, visibility, primary language, default branch, and star state.
- Add repository tabs for Code, Issues, Pull requests, and Activity.
- Show a not-found or access-denied state without leaking private repository metadata.
- Add breadcrumbs and responsive navigation back to the workspace.

## Data and architecture
- Use `public.repositories` as the source of repository metadata.
- Resolve repository by owner username and repository name; ensure the query respects existing Row Level Security.
- Join the owner profile only through an RLS-safe query.
- Keep route parsing and rendering separate from Supabase data access.
- Do not trust client-supplied owner IDs for authorization.

## Implementation steps
1. Define a small route resolver for dashboard and repository routes.
2. Add a repository data-loading function with loading, empty, error, and access-denied states.
3. Build the repository header and tab navigation.
4. Wire the Code, Issues, and Pull requests tabs to their respective feature modules as they become available.
5. Add responsive styling, keyboard focus states, and browser back/forward support.
6. Verify public access, owner access, and private-repository denial with separate test accounts.

## Security
- Keep authorization in database RLS policies; UI hiding is not authorization.
- Never expose service-role keys or database credentials in browser code.
- Avoid revealing whether an inaccessible private repository exists.

## Acceptance criteria
- A public repository page loads for a signed-out visitor.
- The owner can view their private repository page while signed in.
- Other users cannot read private repository metadata.
- Tabs and browser history work on desktop and mobile.
- Loading, error, and not-found states are understandable and accessible.

## Dependencies
- Existing Supabase Auth and `public.repositories` table.
- Profile username resolution.
- File browsing and issues/PR modules for full tab functionality.

## Out of scope
- Git transport, repository cloning, branch protection, and external provider OAuth/API synchronization.
