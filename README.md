# GitCore

GitCore is an independent developer platform for creating, managing, and collaborating on code repositories. It provides repository browsing, file management, branches, issues, pull requests, profiles, GitCore Pages, and an installable progressive web app.

## Run locally

1. Clone this repository.
2. Open `index.html` in a browser or serve the folder with a static file server.
3. The app loads Supabase JS from jsDelivr and uses the project's public publishable key.

## Architecture

- **Application:** this repository contains the GitCore web application and PWA.
- **Identity:** Supabase Auth provides email/password authentication, sessions, and user UUIDs.
- **Trusted API:** the Supabase Edge Function `github-storage` validates users and mediates repository operations.
- **Private persistence:** the private repository `niklas-h1y/Github-Storage` stores workspace metadata and repository files.
- **Metadata index:** `.github-workspace/registry.json` in the private storage repository.
- **File layout:** `<username>/<repository-name>/<relative-file-path>`.
- **Static publishing:** GitCore stages selected root or `/docs` website files in private `Github-Storage`, dispatches a private GitHub Actions workflow, scans the staged payload with ClamAV, and only on a clean scan copies it into `sites/<username>/<repository>/` in `Gitcore-Pages`. The Pages deployment workflow then deploys the collection.

GitCore uses GitHub's REST API as an infrastructure interface to its private storage repository. GitHub is a backend hosting dependency; GitCore is a separate application with its own name, icon, interface, and product identity.

The registry maps immutable Supabase Auth user UUIDs to unique usernames and stores profile fields, repository metadata, visibility, default branches, and stars. Repository file contents live beside those records in the private storage repository.

## Security model

- Browser code contains only the Supabase project URL and publishable key.
- The single GitHub fine-grained token is stored as the Supabase Edge Function secret `GITHUB_TOKEN` and as the `PAGES_DEPLOY_TOKEN` Actions secret in `Github-Storage` (the same token value, not a second token).
- The Supabase Edge Function uses server-side `GITHUB_TOKEN` to stage files privately and dispatch the malware workflow. The same fine-grained token must have repository access to both `Github-Storage` and `Gitcore-Pages`, with Contents read/write, Metadata read-only, and Actions read/write on both. Store that same token value in both required secret locations. Neither credential is exposed to browser code.
- No GitHub token is written to either Git repository, published website, or browser code.
- The Edge Function validates Supabase access tokens and resolves the owner UUID and username from the private registry. It does not trust a client-supplied owner or storage prefix.
- API requests are rate-limited with shared Postgres counters across Edge Function instances: 120 requests/minute per client IP, 120/minute per signed-in account, 30 write operations/minute per account, and 5 Pages publish/unpublish operations/hour per account. Rate-limit keys are SHA-256 hashed, expired buckets are periodically cleaned up, and the API fails closed with HTTP 503 if the limiter is unavailable; exceeded limits return HTTP 429 with `Retry-After`.
- Public repository metadata and files can be read anonymously. Private repository metadata and files are returned only to the authenticated owner.
- Creating repositories, updating profiles, starring, writing/deleting files, and publishing/unpublishing Pages require a valid owner session.
- Only repositories marked public can be published. Published website files are public by design. ClamAV scanning runs on private staged files before publication; an infected or failed scan blocks deployment. This is signature-based antivirus, not a guarantee against unknown, obfuscated, or behaviorally malicious JavaScript. The bridge is one-way: GitCore copies selected files to `Gitcore-Pages`; published sites receive no credentials or API access to GitCore or `Github-Storage`. The publisher rejects common secret-bearing filenames, scans text files for several common credential formats, and excludes symlinks. These checks are best-effort, not a guarantee that content is secret-free. GitHub Pages project sites share the `niklas-h1y.github.io` origin, so path separation is not a browser security boundary; configure a separate custom hostname for Gitcore-Pages before hosting untrusted JavaScript.
- GitHub Pages does not provide configurable response headers for project sites. A strict CSP cannot safely be imposed on arbitrary user websites without potentially breaking their scripts and external resources. Use a separate custom hostname for origin isolation; this requires a domain controlled by the operator and DNS configuration.
- Keep `Github-Storage` private. `GITHUB_TOKEN` needs **Contents: Read and write**, **Metadata: Read-only**, and **Actions: Read and write** on `Github-Storage**. Add a separate `PAGES_DEPLOY_TOKEN` Actions secret in `Github-Storage`, restricted to `Gitcore-Pages` with **Contents: Read and write**, **Metadata: Read-only**, and **Actions: Read and write**. The private workflow runs ClamAV before it can copy files into the public Pages repository. Never put either token in browser code or commit it.

## Current implementation

- Supabase email/password signup, sign-in, session handling, and sign-out.
- Username selection during signup.
- Private registry-backed profiles, repositories, visibility, and stars.
- Repository directory browser, nested folder navigation, text-file create/edit, multiple-file and folder upload, and binary download.
- Branches and app-managed pull requests.
- Issues, comments, and repository description editing.
- GitCore Pages: publish a repository root or `/docs` folder containing `index.html` to `https://niklas-h1y.github.io/Gitcore-Pages/sites/<username>/<repository>/`; update by republishing and unpublish by removing only that site's files.
- Repository Actions: owner-only workflow history and manual artifact-test dispatch through a controlled GitHub Actions workflow in private `Github-Storage`. The built-in artifact test packages repository files as a ZIP and uploads it as a 7-day artifact; it does not execute repository code. Artifacts are scoped to their GitCore repository when displayed in the Actions tab.
- Repository limits: 10 repositories per account, 50 MB per repository, and 750 KiB per individual file. Pages publishing currently limits a site to 250 files and 20 MB.
- PWA manifest, install flow, service worker, and GitCore brand icon.

## Known limitations

The storage backend is a shared Git repository, not one native Git repository per workspace repository. Pull requests are managed by GitCore using isolated refs and registry metadata; they are not GitHub-hosted pull requests. Multi-file merges are not atomic. Pages deployments are manually triggered from the repository's Pages tab; source changes do not automatically redeploy until the owner selects Update published site. Browser end-to-end testing and physical-device PWA installation testing have not yet been completed.

## Project structure

- `index.html` — GitCore application shell and dialogs
- `icon.svg` — GitCore brand icon used by the app and PWA
- `manifest.webmanifest` — installable app metadata
- `styles.css` — responsive visual system
- `app.js` — Supabase Auth client and UI workflows
- `pwa.js` and `service-worker.js` — PWA installation and offline shell
- `supabase/functions/github-storage/index.ts` — trusted storage API and one-way GitHub Pages publishing control plane
- `plans/` — implementation plans and architecture notes


### Repository Actions and artifacts

The repository Actions tab shows artifact-test workflow runs, supports searching and filtering by status, and downloads ZIP artifacts directly through the authenticated `github-storage` Edge Function. Artifact downloads are checked against the selected repository's expected artifact name, are limited to 50 MB, and do not expose the private GitHub token to the browser. The built-in artifact test packages repository files without executing repository code.


### Optional repository workflows

Repositories do not receive a `.workflow/` directory automatically. The owner can add it from the repository Actions tab; it is hidden from the normal root file listing until created. After setup, the owner can create YAML files under `.workflow/` using the file editor. YAML editing is currently a file-management feature; only workflow definitions explicitly supported by the GitCore runner are executable. Arbitrary YAML is not executed as code.
