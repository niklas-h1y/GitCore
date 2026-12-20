import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const STORAGE_REPOSITORY = "niklas-h1y/Github-Storage";
const PAGES_REPOSITORY = "niklas-h1y/Gitcore-Pages";
const REGISTRY_PATH = ".github-workspace/registry.json";
const GITHUB_API = "https://api.github.com";
const MAX_FILE_BYTES = 750 * 1024;
const MAX_REPOSITORY_BYTES = 50 * 1024 * 1024;
const MAX_REPOSITORIES_PER_USER = 10;
const MAX_PATH_BYTES = 1024;
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, HEAD, POST, OPTIONS",
  "Content-Type": "application/json",
};
type User = { id: string; email?: string; user_metadata?: Record<string, unknown> };
type IssueComment = { id: string; author_id: string; author_username: string; body: string; created_at: string };
type Issue = { id: string; number: number; title: string; body: string; state: "open" | "closed"; author_id: string; author_username: string; created_at: string; updated_at: string; labels: string[]; comments: IssueComment[] };
type Repo = {
  issues?: Issue[]; next_issue_number?: number;
  pages?: { enabled: boolean; branch: string; folder: "" | "docs"; updated_at: string; provider?: "github-pages"; site_path?: string; deployment_id?: string | null; deployment_url?: string };
  id: string; owner_id: string; name: string; description: string; visibility: "public" | "private";
  default_branch: string; language: string | null; created_at: string; updated_at: string; stars: string[]; branches?: { name: string; ref: string; created_at: string }[]; pull_requests?: any[]; next_pull_number?: number;
};
type RegistryUser = {
  username: string; username_normalized: string;
  profile: { display_name: string; avatar_url: string; bio: string; location: string; website: string };
  created_at: string; updated_at: string; repositories: Repo[]; stars: string[]; achievements?: Record<string, string>;
};
type Registry = { schema_version: number; users: Record<string, RegistryUser> };

function response(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}
function parseJson(value: string) { try { return JSON.parse(value); } catch { return null; } }
function utf8Size(value: string) { return new TextEncoder().encode(value).byteLength; }
function base64FromUtf8(value: string) {
  const bytes = new TextEncoder().encode(value); let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
function textFromBase64(value: string): string | null {
  try {
    const binary = atob(value.replace(/\n/g, ""));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch { return null; }
}
function safePath(value: unknown, allowEmpty = false): string | null {
  if (typeof value !== "string") return null;
  const path = value.trim();
  if (!path && allowEmpty) return "";
  if (!path || path.startsWith("/") || path.endsWith("/") || path.includes("\\") ||
      path.includes("\0") || utf8Size(path) > MAX_PATH_BYTES) return null;
  const parts = path.split("/");
  if (parts.length > 20 || parts.some((part) =>
    !part || part === "." || part === ".." || /^[A-Za-z]:/.test(part) || /[\u0000-\u001f\u007f]/.test(part)
  )) return null;
  return path;
}
function encodePath(path: string) { return path.split("/").map(encodeURIComponent).join("/"); }
function validUsername(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9-]{3,39}$/.test(value) &&
    !["api", "admin", "root", "login", "signup", "settings", "support", "help"].includes(value.toLowerCase());
}
function validRepoName(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9._-]{1,100}$/.test(value) && value !== "." && value !== "..";
}
function emptyRegistry(): Registry { return { schema_version: 1, users: {} }; }
function githubHeaders(token: string, extra?: HeadersInit) {
  const headers = new Headers(extra || {});
  headers.set("Accept", "application/vnd.github+json");
  headers.set("Authorization", "Bearer " + token);
  headers.set("X-GitHub-Api-Version", "2022-11-28");
  headers.set("User-Agent", "Github-Clone-Storage");
  return headers;
}
async function githubRequest(token: string, path: string, init: RequestInit = {}) {
  const headers = githubHeaders(token, init.headers);
  if (init.body) headers.set("Content-Type", "application/json");
  const result = await fetch(GITHUB_API + path, { ...init, headers });
  const raw = await result.text();
  return { ok: result.ok, status: result.status, data: raw ? parseJson(raw) : null };
}

// Counts repository file bytes across its default branch and all workspace branches.
// RepoStats.json is managed metadata and is excluded from the user's storage quota.
async function getRepositoryUsage(token: string, owner: RegistryUser, repo: Repo) {
  const branches = [{ name: repo.default_branch || "main", ref: "main" }, ...(repo.branches || [])];
  const prefix = owner.username + "/" + repo.name + "/";
  let bytes = 0;
  for (const branch of branches) {
    const refResult = await githubRequest(token, "/repos/" + STORAGE_REPOSITORY + "/git/ref/heads/" + encodeURIComponent(branch.ref));
    if (!refResult.ok || typeof refResult.data?.object?.sha !== "string") {
      return { ok: false, error: "Could not calculate repository storage usage." };
    }
    const commitResult = await githubRequest(token, "/repos/" + STORAGE_REPOSITORY + "/git/commits/" + encodeURIComponent(refResult.data.object.sha));
    const treeSha = commitResult.data?.tree?.sha;
    if (!commitResult.ok || typeof treeSha !== "string") {
      return { ok: false, error: "Could not calculate repository storage usage." };
    }
    const treeResult = await githubRequest(token, "/repos/" + STORAGE_REPOSITORY + "/git/trees/" + encodeURIComponent(treeSha) + "?recursive=1");
    if (!treeResult.ok || treeResult.data?.truncated || !Array.isArray(treeResult.data?.tree)) {
      return { ok: false, error: "Could not safely calculate repository storage usage. Try again later." };
    }
    for (const entry of treeResult.data.tree) {
      if (entry.type !== "blob" || typeof entry.path !== "string" || !entry.path.startsWith(prefix)) continue;
      if (entry.path.split("/").pop()?.toLowerCase() === "repostats.json") continue;
      bytes += Number(entry.size) || 0;
    }
  }
  return { ok: true, bytes };
}
async function readRegistry(token: string): Promise<{ registry: Registry; sha: string | null; error?: string }> {
  const result = await githubRequest(token, "/repos/" + STORAGE_REPOSITORY + "/contents/" + REGISTRY_PATH + "?ref=main");
  if (result.status === 404) return { registry: emptyRegistry(), sha: null };
  if (!result.ok) return { registry: emptyRegistry(), sha: null, error: "Could not read the private metadata registry from GitHub." };
  const raw = typeof result.data?.content === "string" ? textFromBase64(result.data.content) : null;
  const registry = raw ? parseJson(raw) : null;
  if (!registry || typeof registry.users !== "object" || !registry.users) {
    return { registry: emptyRegistry(), sha: null, error: "The private metadata registry is malformed. Refusing to overwrite it." };
  }
  return { registry, sha: typeof result.data.sha === "string" ? result.data.sha : null };
}
async function writeRegistry(token: string, registry: Registry, sha: string | null) {
  const payload: Record<string, unknown> = {
    message: "Update workspace metadata registry",
    content: base64FromUtf8(JSON.stringify(registry, null, 2) + "\n"),
    branch: "main",
  };
  if (sha) payload.sha = sha;
  const result = await githubRequest(token, "/repos/" + STORAGE_REPOSITORY + "/contents/" + REGISTRY_PATH, {
    method: "PUT", body: JSON.stringify(payload),
  });
  if (!result.ok) return { ok: false, conflict: result.status === 409 || result.status === 422 };
  return { ok: true, sha: result.data?.content?.sha || null };
}
function repoStatsPath(owner: RegistryUser, repo: Repo) {
  return owner.username + "/" + repo.name + "/RepoStats.json";
}
function repoStatsDefaults(repo: Repo) {
  return {
    schema_version: 1, repository_id: repo.id, name: repo.name,
    description: repo.description || "", visibility: repo.visibility,
    default_branch: repo.default_branch || "main", language: repo.language || null,
    created_at: repo.created_at, updated_at: repo.updated_at,
    stars_count: (repo.stars || []).length, issues_count: (repo.issues || []).length,
    pull_requests_count: (repo.pull_requests || []).length,
  };
}
async function ensureRepoStats(token: string, owner: RegistryUser, repo: Repo) {
  const path = repoStatsPath(owner, repo);
  const url = "/repos/" + STORAGE_REPOSITORY + "/contents/" + encodePath(path);
  const current = await githubRequest(token, url + "?ref=main");
  if (current.status === 404) {
    const stats = repoStatsDefaults(repo);
    const created = await githubRequest(token, url, { method: "PUT", body: JSON.stringify({
      message: "Add managed repository statistics", content: base64FromUtf8(JSON.stringify(stats, null, 2) + "\n"), branch: "main",
    }) });
    if (!created.ok) return { ok: false, error: "Could not create the managed RepoStats.json file for " + repo.name + "." };
    return { ok: true, stats, changed: true };
  }
  if (!current.ok || typeof current.data?.content !== "string") return { ok: false, error: "Could not read RepoStats.json for " + repo.name + "." };
  const raw = textFromBase64(current.data.content);
  const stats = raw ? parseJson(raw) : null;
  if (!stats || typeof stats !== "object" || Array.isArray(stats)) return { ok: false, error: "RepoStats.json is invalid for " + repo.name + "; refusing to overwrite it." };
  const defaults = repoStatsDefaults(repo);
  const merged = { ...stats, ...defaults, schema_version: 1, repository_id: repo.id, name: repo.name,
    description: typeof stats.description === "string" ? stats.description.slice(0, 500) : (repo.description || "") };
  const descriptionChanged = repo.description !== merged.description;
  const normalized = JSON.stringify(merged, null, 2) + "\n";
  const oldNormalized = JSON.stringify(stats, null, 2) + "\n";
  if (normalized !== oldNormalized) {
    const saved = await githubRequest(token, url, { method: "PUT", body: JSON.stringify({
      message: "Refresh managed repository statistics", content: base64FromUtf8(normalized), sha: current.data.sha, branch: "main",
    }) });
    if (!saved.ok) return { ok: false, error: "Could not update RepoStats.json for " + repo.name + "." };
  }
  if (descriptionChanged) repo.description = merged.description.slice(0, 500);
  return { ok: true, stats: merged, changed: descriptionChanged || normalized !== oldNormalized };
}
function publicProfile(id: string, entry: RegistryUser) {
  return { id, username: entry.username, ...entry.profile, created_at: entry.created_at, updated_at: entry.updated_at, achievements: entry.achievements || {} };
}
function makeProfile(username: string, metadata: Record<string, unknown> = {}) {
  return {
    username, username_normalized: username.toLowerCase(),
    profile: {
      display_name: typeof metadata.display_name === "string" ? metadata.display_name.slice(0, 80) : "",
      avatar_url: "", bio: "", location: "", website: "",
    },
    created_at: new Date().toISOString(), updated_at: new Date().toISOString(), repositories: [], stars: [],
  } satisfies RegistryUser;
}
function findUserByUsername(registry: Registry, username: string) {
  const normalized = username.toLowerCase();
  return Object.entries(registry.users).find(([, entry]) => entry.username_normalized === normalized);
}
function userCanRead(repo: Repo, user: User | null) {
  return repo.visibility === "public" || (!!user && user.id === repo.owner_id);
}
function pagesSitePath(username: string, repoName: string) {
  return "sites/" + username + "/" + repoName;
}
function pagesPublicUrl(username: string, repoName: string) {
  return "https://niklas-h1y.github.io/Gitcore-Pages/sites/" +
    encodeURIComponent(username) + "/" + encodeURIComponent(repoName) + "/";
}
function pageMimeType(path: string) {
  const ext = path.split(".").pop()?.toLowerCase() || "";
  const types: Record<string, string> = {
    html: "text/html; charset=utf-8", htm: "text/html; charset=utf-8",
    css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8",
    json: "application/json; charset=utf-8", txt: "text/plain; charset=utf-8", xml: "application/xml; charset=utf-8",
    svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif",
    webp: "image/webp", avif: "image/avif", ico: "image/x-icon", bmp: "image/bmp",
    woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf", otf: "font/otf",
    pdf: "application/pdf", mp4: "video/mp4", webm: "video/webm", mp3: "audio/mpeg",
    wav: "audio/wav", wasm: "application/wasm", map: "application/json",
  };
  return types[ext] || "application/octet-stream";
}
function bytesFromBase64(value: string) {
  const binary = atob(value.replace(/\\s/g, ""));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
function base64FromBytes(bytes: Uint8Array) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
async function publishToGitHubPages(token: string, username: string, repoName: string, files: { path: string; bytes: Uint8Array; contentType: string }[]) {
  const sitePath = pagesSitePath(username, repoName);
  const ref = await githubRequest(token, "/repos/" + PAGES_REPOSITORY + "/git/ref/heads/main");
  const parentSha = ref.data?.object?.sha;
  if (!ref.ok || typeof parentSha !== "string") {
    throw new Error(ref.status === 404
      ? "Gitcore-Pages needs its main branch initialized. Check that the deployment workflow has been committed."
      : "Could not read the Gitcore-Pages branch. Check the GitHub token permissions.");
  }
  const parent = await githubRequest(token, "/repos/" + PAGES_REPOSITORY + "/git/commits/" + encodeURIComponent(parentSha));
  const baseTree = parent.data?.tree?.sha;
  if (!parent.ok || typeof baseTree !== "string") throw new Error("Could not read the current Gitcore-Pages tree.");
  const tree = await githubRequest(token, "/repos/" + PAGES_REPOSITORY + "/git/trees/" + encodeURIComponent(baseTree) + "?recursive=1");
  if (!tree.ok || tree.data?.truncated || !Array.isArray(tree.data?.tree)) throw new Error("Could not safely inspect existing published sites in Gitcore-Pages.");

  const sitePrefix = sitePath + "/";
  const oldPaths = tree.data.tree.filter((entry: any) => entry.type === "blob" &&
    typeof entry.path === "string" && entry.path.startsWith(sitePrefix)).map((entry: any) => entry.path as string);
  const nextPaths = new Set(files.map((file) => sitePrefix + file.path));
  const elements: Record<string, unknown>[] = oldPaths.filter((path: string) => !nextPaths.has(path))
    .map((path: string) => ({ path, mode: "100644", type: "blob", sha: null }));

  for (let offset = 0; offset < files.length; offset += 6) {
    const batch = await Promise.all(files.slice(offset, offset + 6).map(async (file) => {
      const blob = await githubRequest(token, "/repos/" + PAGES_REPOSITORY + "/git/blobs", {
        method: "POST",
        body: JSON.stringify({ content: base64FromBytes(file.bytes), encoding: "base64" }),
      });
      if (!blob.ok || typeof blob.data?.sha !== "string") {
        throw new Error(blob.status === 403
          ? "GitHub denied writing to Gitcore-Pages. Add Contents: read and write permission for that repository to GITHUB_TOKEN."
          : "GitHub could not upload a published website file: " + file.path);
      }
      return { path: sitePrefix + file.path, mode: "100644", type: "blob", sha: blob.data.sha };
    }));
    elements.push(...batch);
  }

  if (elements.length) {
    const nextTree = await githubRequest(token, "/repos/" + PAGES_REPOSITORY + "/git/trees", {
      method: "POST", body: JSON.stringify({ base_tree: baseTree, tree: elements }),
    });
    if (!nextTree.ok || typeof nextTree.data?.sha !== "string") throw new Error("GitHub could not assemble the published site tree.");
    const commit = await githubRequest(token, "/repos/" + PAGES_REPOSITORY + "/git/commits", {
      method: "POST",
      body: JSON.stringify({ message: (files.length ? "Publish " : "Unpublish ") + username + "/" + repoName, tree: nextTree.data.sha, parents: [parentSha] }),
    });
    if (!commit.ok || typeof commit.data?.sha !== "string") throw new Error("GitHub could not commit the published site.");
    const updated = await githubRequest(token, "/repos/" + PAGES_REPOSITORY + "/git/refs/heads/main", {
      method: "PATCH", body: JSON.stringify({ sha: commit.data.sha, force: false }),
    });
    if (!updated.ok) throw new Error(updated.status === 403
      ? "GitHub denied updating Gitcore-Pages. Check Contents: read and write permission."
      : "Gitcore-Pages changed concurrently. Retry the publish operation.");
  }

  const dispatched = await githubRequest(token, "/repos/" + PAGES_REPOSITORY + "/actions/workflows/deploy-pages.yml/dispatches", {
    method: "POST", body: JSON.stringify({ ref: "main" }),
  });
  if (!dispatched.ok) {
    throw new Error(dispatched.status === 403
      ? "The files were copied, but GitHub could not start deployment. Add Actions: read and write permission for Gitcore-Pages and enable GitHub Actions."
      : "The files were copied, but GitHub could not start the Pages deployment (HTTP " + dispatched.status + ").");
  }
  return { url: pagesPublicUrl(username, repoName), site_path: sitePath };
}

async function queuePagesScan(token: string, username: string, repoName: string, files: { path: string; bytes: Uint8Array; contentType: string }[], operation: "publish" | "unpublish") {
  const queueId = crypto.randomUUID();
  const queuePrefix = ".github-workspace/publish-queue/" + queueId;
  const ref = await githubRequest(token, "/repos/" + STORAGE_REPOSITORY + "/git/ref/heads/main");
  const parentSha = ref.data?.object?.sha;
  if (!ref.ok || typeof parentSha !== "string") throw new Error("Could not stage files in private storage for malware scanning.");
  const parent = await githubRequest(token, "/repos/" + STORAGE_REPOSITORY + "/git/commits/" + encodeURIComponent(parentSha));
  const baseTree = parent.data?.tree?.sha;
  if (!parent.ok || typeof baseTree !== "string") throw new Error("Could not read the private staging branch.");
  const treeEntries: Record<string, unknown>[] = [];
  const manifest = { username, repository: repoName, operation, files: files.map((file) => file.path), created_at: new Date().toISOString() };
  const manifestBlob = await githubRequest(token, "/repos/" + STORAGE_REPOSITORY + "/git/blobs", {
    method: "POST", body: JSON.stringify({ content: base64FromUtf8(JSON.stringify(manifest)), encoding: "base64" }),
  });
  if (!manifestBlob.ok || typeof manifestBlob.data?.sha !== "string") throw new Error("Could not create private scan manifest.");
  treeEntries.push({ path: queuePrefix + "/manifest.json", mode: "100644", type: "blob", sha: manifestBlob.data.sha });
  for (const file of files) {
    const blob = await githubRequest(token, "/repos/" + STORAGE_REPOSITORY + "/git/blobs", {
      method: "POST", body: JSON.stringify({ content: base64FromBytes(file.bytes), encoding: "base64" }),
    });
    if (!blob.ok || typeof blob.data?.sha !== "string") throw new Error("Could not stage website file for scanning: " + file.path);
    treeEntries.push({ path: queuePrefix + "/payload/" + file.path, mode: "100644", type: "blob", sha: blob.data.sha });
  }
  const tree = await githubRequest(token, "/repos/" + STORAGE_REPOSITORY + "/git/trees", {
    method: "POST", body: JSON.stringify({ base_tree: baseTree, tree: treeEntries }),
  });
  if (!tree.ok || typeof tree.data?.sha !== "string") throw new Error("Could not assemble the private scan queue.");
  const commit = await githubRequest(token, "/repos/" + STORAGE_REPOSITORY + "/git/commits", {
    method: "POST", body: JSON.stringify({ message: "Stage private GitCore Pages security scan " + queueId, tree: tree.data.sha, parents: [parentSha] }),
  });
  if (!commit.ok || typeof commit.data?.sha !== "string") throw new Error("Could not commit the private scan queue.");
  const updated = await githubRequest(token, "/repos/" + STORAGE_REPOSITORY + "/git/refs/heads/main", {
    method: "PATCH", body: JSON.stringify({ sha: commit.data.sha, force: false }),
  });
  if (!updated.ok) throw new Error("Private storage changed concurrently while staging the scan. Retry publishing.");
  const dispatched = await githubRequest(token, "/repos/" + STORAGE_REPOSITORY + "/actions/workflows/security-scan-publish.yml/dispatches", {
    method: "POST",
    body: JSON.stringify({ ref: "main", inputs: { queue_id: queueId, username, repository: repoName, operation } }),
  });
  if (!dispatched.ok) throw new Error(dispatched.status === 403
    ? "Private files were staged, but GitHub could not start the antivirus workflow. Grant Actions: read and write on Github-Storage to GITHUB_TOKEN."
    : "Private files were staged, but the antivirus workflow could not start (HTTP " + dispatched.status + ").");
  return { queue_id: queueId };
}
function isBlockedPublishPath(path: string) {
  const lower = path.toLowerCase();
  const parts = lower.split("/");
  const base = parts[parts.length - 1] || "";
  return parts.some((part) => part === ".git" || part === ".github" || part === "node_modules") ||
    base === ".env" || base.startsWith(".env.") || base === ".npmrc" || base === ".pypirc" ||
    base === "credentials" || base === "credentials.json" || base === "secrets.json" ||
    base === "id_rsa" || base === "id_ed25519" || /\.(pem|key|p12|pfx)$/i.test(base);
}
function containsCredentialMaterial(bytes: Uint8Array) {
  let value = "";
  try { value = new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { return false; }
  const patterns = [
    /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i,
    /\bgh[pousr]_[A-Za-z0-9_]{20,}\b/,
    /\bgithub_pat_[A-Za-z0-9_]{20,}\b/,
    /\bsb_secret_[A-Za-z0-9_]{20,}\b/,
    /\bAKIA[0-9A-Z]{16}\b/,
    /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
  ];
  return patterns.some((pattern) => pattern.test(value));
}
async function collectPagesFiles(token: string, owner: RegistryUser, repo: Repo, storageRef: string, folder: "" | "docs") {
  const prefix = owner.username + "/" + repo.name + "/" + (folder ? folder + "/" : "");
  const ref = await githubRequest(token, "/repos/" + STORAGE_REPOSITORY + "/git/ref/heads/" + encodeURIComponent(storageRef));
  const commitSha = ref.data?.object?.sha;
  if (!ref.ok || typeof commitSha !== "string") throw new Error("Could not read the selected source branch.");
  const commit = await githubRequest(token, "/repos/" + STORAGE_REPOSITORY + "/git/commits/" + encodeURIComponent(commitSha));
  const treeSha = commit.data?.tree?.sha;
  if (!commit.ok || typeof treeSha !== "string") throw new Error("Could not read the selected source tree.");
  const tree = await githubRequest(token, "/repos/" + STORAGE_REPOSITORY + "/git/trees/" + encodeURIComponent(treeSha) + "?recursive=1");
  if (!tree.ok || tree.data?.truncated || !Array.isArray(tree.data?.tree)) throw new Error("Could not safely list the selected website files. Try a smaller source folder.");
  const entries = tree.data.tree.filter((entry: any) => entry.type === "blob" &&
    (entry.mode === "100644" || entry.mode === "100755") &&
    typeof entry.path === "string" && entry.path.startsWith(prefix) &&
    entry.path.split("/").pop()?.toLowerCase() !== "repostats.json");
  if (entries.length > 250) throw new Error("This site has more than 250 files. Reduce the selected folder before publishing.");
  if (!entries.some((entry: any) => entry.path === prefix + "index.html")) throw new Error("GitCore Pages needs an index.html file in the selected source folder.");
  const totalBytes = entries.reduce((sum: number, entry: any) => sum + (Number(entry.size) || 0), 0);
  if (totalBytes > 20 * 1024 * 1024) throw new Error("This website is larger than the 20 MB GitCore Pages publishing limit.");
  const files: { path: string; bytes: Uint8Array; contentType: string }[] = [];
  for (let offset = 0; offset < entries.length; offset += 8) {
    const batch = await Promise.all(entries.slice(offset, offset + 8).map(async (entry: any) => {
      const relative = entry.path.slice(prefix.length);
      if (!safePath(relative) || isBlockedPublishPath(relative)) {
        throw new Error("Publishing blocked a potentially sensitive or unsafe path: " + relative);
      }
      const file = await githubRequest(token, "/repos/" + STORAGE_REPOSITORY + "/contents/" + encodePath(entry.path) + "?ref=" + encodeURIComponent(storageRef));
      if (!file.ok || typeof file.data?.content !== "string" || file.data?.encoding !== "base64") throw new Error("Could not download website file: " + relative);
      const bytes = bytesFromBase64(file.data.content);
      if (bytes.byteLength > 750 * 1024) throw new Error("Website file exceeds the 750 KiB per-file limit: " + relative);
      if (containsCredentialMaterial(bytes)) throw new Error("Publishing blocked because a file appears to contain a private key or access token: " + relative);
      return { path: relative, bytes, contentType: pageMimeType(relative) };
    }));
    files.push(...batch.filter((item): item is { path: string; bytes: Uint8Array; contentType: string } => item !== null));
  }
  return files;
}


async function rateLimitKey(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function consumeRateLimit(supabaseUrl: string, apiKey: string, bearer: string | null, rawKey: string, limit: number, windowSeconds: number) {
  const bucketKey = await rateLimitKey("gitcore-rate-limit-v1:" + rawKey);
  const result = await fetch(supabaseUrl + "/rest/v1/rpc/consume_github_storage_rate_limit", {
    method: "POST",
    headers: {
      apikey: apiKey,
      Authorization: bearer ? "Bearer " + bearer : "Bearer " + apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ p_bucket_key: bucketKey, p_limit: limit, p_window_seconds: windowSeconds }),
  });
  if (!result.ok) throw new Error("Rate-limit service unavailable (" + result.status + ").");
  const data = await result.json();
  if (typeof data?.allowed !== "boolean") throw new Error("Rate-limit service returned an invalid response.");
  return data as { allowed: boolean; remaining: number; retry_after: number };
}
function rateLimitedResponse(retryAfter: number, scope: string) {
  return new Response(JSON.stringify({ error: "Rate limit exceeded. Please wait before trying again.", scope, retry_after: retryAfter }), {
    status: 429,
    headers: { ...corsHeaders, "Retry-After": String(Math.max(1, retryAfter)), "Cache-Control": "no-store" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const githubToken = Deno.env.get("GITHUB_TOKEN");
  if (req.method !== "POST") return response(405, { error: "Use POST." });

  
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const publishableKeys = parseJson(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}");
  const apiKey = Deno.env.get("SUPABASE_ANON_KEY") ||
    (publishableKeys && (publishableKeys.default || Object.values(publishableKeys)[0]));
  if (!githubToken || !supabaseUrl || !apiKey) return response(500, { error: "Storage backend is not configured." });

  let user: User | null = null;
  const bearer = (req.headers.get("Authorization") || "").match(/^Bearer\s+(.+)$/i)?.[1] || null;
  if (bearer) {
    const authResult = await fetch(supabaseUrl + "/auth/v1/user", {
      headers: { apikey: String(apiKey), Authorization: "Bearer " + bearer },
    });
    if (!authResult.ok) return response(401, { error: "Your session is invalid or expired. Sign in again." });
    user = await authResult.json();
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || typeof body.action !== "string") return response(400, { error: "Invalid JSON request." });
  const action = body.action;

  // Distributed limits are stored in Postgres so concurrent Edge Function instances share counters.
  const forwarded = req.headers.get("x-real-ip") || req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown-client";
  try {
    const ipLimit = await consumeRateLimit(supabaseUrl, String(apiKey), bearer, "ip:" + forwarded, 120, 60);
    if (!ipLimit.allowed) return rateLimitedResponse(ipLimit.retry_after, "client");
    if (user?.id) {
      const accountLimit = await consumeRateLimit(supabaseUrl, String(apiKey), bearer, "user:" + user.id, 120, 60);
      if (!accountLimit.allowed) return rateLimitedResponse(accountLimit.retry_after, "account");
      const writeActions = new Set(["create_repository", "update_profile", "toggle_star", "write", "delete", "rename", "create_issue", "update_issue", "add_issue_comment", "create_branch", "create_pull_request", "merge_pull_request", "close_pull_request", "publish_pages", "unpublish_pages", "dispatch_artifact_test"]);
      if (writeActions.has(action)) {
        const writeLimit = await consumeRateLimit(supabaseUrl, String(apiKey), bearer, "write:" + user.id, 30, 60);
        if (!writeLimit.allowed) return rateLimitedResponse(writeLimit.retry_after, "write");
      }
      if (action === "publish_pages" || action === "unpublish_pages") {
        const publishLimit = await consumeRateLimit(supabaseUrl, String(apiKey), bearer, "publish:" + user.id, 5, 3600);
        if (!publishLimit.allowed) return rateLimitedResponse(publishLimit.retry_after, "publishing");
      }
    }
  } catch (error) {
    console.error("Rate limiting failed closed", error);
    return response(503, { error: "Rate-limit protection is temporarily unavailable. Please retry shortly." });
  }
  const storageCheck = await githubRequest(githubToken, "/repos/" + STORAGE_REPOSITORY);
  if (!storageCheck.ok) {
    const githubMessage = typeof storageCheck.data?.message === "string" ? storageCheck.data.message : "No error message returned.";
    console.error("GitHub storage repository check failed", { status: storageCheck.status, message: githubMessage });
    return response(424, {
      error: "GitHub storage access failed.",
      github_status: storageCheck.status,
      github_message: githubMessage,
      hint: storageCheck.status === 404
        ? "The fine-grained token cannot see Github-Storage. Select that exact private repository under Repository access."
        : storageCheck.status === 401
          ? "GITHUB_TOKEN is invalid, expired, or revoked. Replace the Supabase secret with a valid token."
          : "Check the token's repository permissions: Contents read/write and Metadata read-only."
    });
  }
  const loaded = await readRegistry(githubToken);
  if (loaded.error) return response(500, { error: loaded.error });
  const registry = loaded.registry;
  let registrySha = loaded.sha;

  // A signed-in user is provisioned on first authenticated request. Existing accounts keep their registered username.
  if (user && !registry.users[user.id] && action !== "get_profile") {
    return response(409, { error: "Your workspace profile is not initialized. Reload the page to initialize it." });
  }
  if (user && !registry.users[user.id] && action === "get_profile") {
    const metadata = user.user_metadata || {};
    const emailName = (user.email || "developer").split("@")[0].toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, "").slice(0, 39);
    if (metadata.username !== undefined && !validUsername(metadata.username)) return response(400, { error: "Choose a username with 3-39 letters, numbers, or hyphens; reserved names are unavailable." });
    let username = validUsername(metadata.username) ? metadata.username : emailName;
    if (!validUsername(username)) username = "user-" + user.id.slice(0, 8);
    if (findUserByUsername(registry, username)) username = username.slice(0, 29) + "-" + user.id.slice(0, 8);
    registry.users[user.id] = makeProfile(username, metadata);
    const saved = await writeRegistry(githubToken, registry, registrySha);
    if (!saved.ok) return response(saved.conflict ? 409 : 502, { error: "Could not initialize your workspace profile. Please retry." });
    registrySha = saved.sha;
  }

  if (action === "get_profile") {
    let pair: [string, RegistryUser] | undefined;
    if (user && (!body.username || body.username === registry.users[user.id]?.username)) {
      const own = registry.users[user.id];
      if (own) pair = [user.id, own];
    }
    if (!pair && typeof body.username === "string") pair = findUserByUsername(registry, body.username);
    if (!pair) return response(404, { error: "Profile not found." });
    const [profileId, profileOwner] = pair;
    const achievementUpdates: Record<string, string> = { ...(profileOwner.achievements || {}) };
    if (profileOwner.repositories.length && !achievementUpdates.first_repo) achievementUpdates.first_repo = profileOwner.repositories[0].created_at || new Date().toISOString();
    for (const candidate of profileOwner.repositories.filter((item) => item.pages?.enabled)) {
      const published = await githubRequest(githubToken, "/repos/niklas-h1y/Gitcore-Pages/contents/" + encodePath(pagesSitePath(profileOwner.username, candidate.name) + "/index.html"));
      if (published.ok) {
        const stamp = candidate.pages?.updated_at || new Date().toISOString();
        if (!achievementUpdates.pages_live) achievementUpdates.pages_live = stamp;
        if (!achievementUpdates.clean_scan) achievementUpdates.clean_scan = stamp;
      }
    }
    const achievementsChanged = JSON.stringify(achievementUpdates) !== JSON.stringify(profileOwner.achievements || {});
    if (achievementsChanged) {
      profileOwner.achievements = achievementUpdates;
      const saved = await writeRegistry(githubToken, registry, registrySha);
      if (!saved.ok) return response(409, { error: "Could not save achievement progress. Please reload and retry." });
    }
    return response(200, { profile: publicProfile(profileId, profileOwner), is_owner: !!user && user.id === profileId });
  }

  if (action === "list_repositories") {
    const username = typeof body.username === "string" ? body.username : (user ? registry.users[user.id]?.username : null);
    if (!username) return response(400, { error: "A username is required." });
    const pair = findUserByUsername(registry, username);
    if (!pair) return response(404, { error: "Profile not found." });
    const [ownerId, owner] = pair;
    let registryChanged = false;
    for (const repo of owner.repositories) {
      const managed = await ensureRepoStats(githubToken, owner, repo);
      if (!managed.ok) return response(502, { error: managed.error || "Could not synchronize repository metadata." });
      if (managed.changed) registryChanged = true;
    }
    if (registryChanged) {
      const saved = await writeRegistry(githubToken, registry, registrySha);
      if (!saved.ok) return response(saved.conflict ? 409 : 502, { error: "Repository metadata was synchronized, but the workspace registry could not be updated. Reload and retry." });
      registrySha = saved.sha;
    }
    const rows = owner.repositories.filter((repo) => userCanRead(repo, user)).map((repo) => ({
      ...repo, stars: undefined, stars_count: repo.stars.length, starred: !!user && repo.stars.includes(user.id),
    }));
    rows.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    return response(200, { repositories: rows, owner_id: ownerId });
  }

  if (["get_pages_status", "publish_pages", "unpublish_pages"].includes(action)) {
    const repositoryId = typeof body.repository_id === "string" ? body.repository_id : "";
    const pair = Object.entries(registry.users).find(([, entry]) => entry.repositories.some((item) => item.id === repositoryId));
    const ownerId = pair?.[0], owner = pair?.[1];
    const repo = owner?.repositories.find((item) => item.id === repositoryId);
    if (!repo || !ownerId || !userCanRead(repo, user)) return response(404, { error: "Repository not found or you do not have permission to access it." });
    const isOwner = !!user && user.id === ownerId;
    const sitePath = pagesSitePath(owner!.username, repo.name);
    if (action === "get_pages_status") {
      const enabled = !!repo.pages?.enabled;
      return response(200, {
        enabled, branch: repo.pages?.branch || repo.default_branch, folder: repo.pages?.folder || "",
        updated_at: repo.pages?.updated_at || null,
        url: enabled ? pagesPublicUrl(owner!.username, repo.name) : null,
        site_path: enabled ? sitePath : null, is_owner: isOwner, provider: repo.pages?.provider || null,
      });
    }
    if (!isOwner) return response(user ? 403 : 401, { error: "Only the repository owner can manage GitCore Pages. Sign in as the owner." });
    if (action === "publish_pages" && repo.visibility !== "public") {
      return response(403, { error: "Only public repositories can be published to GitCore Pages. Make the repository public first; private repository files cannot be published." });
    }
    const branchName = typeof body.branch === "string" ? body.branch : (repo.pages?.branch || repo.default_branch);
    const branch = branchName === repo.default_branch ? { ref: "main" } : (repo.branches || []).find((item) => item.name === branchName);
    if (action === "publish_pages" && !branch) return response(404, { error: "Choose an existing repository branch." });
    const folder = action === "publish_pages" && body.folder === "docs" ? "docs" : (repo.pages?.folder || "");
    try {
      let files: { path: string; bytes: Uint8Array; contentType: string }[] = [];
      if (action === "publish_pages") {
        files = await collectPagesFiles(githubToken, owner!, repo, branch!.ref, folder);
      }
      const queued = await queuePagesScan(githubToken, owner!.username, repo.name, files, action === "publish_pages" ? "publish" : "unpublish");
      const deployment = { url: pagesPublicUrl(owner!.username, repo.name), site_path: sitePath };
      const now = new Date().toISOString();
      repo.pages = {
        enabled: action === "publish_pages", branch: action === "publish_pages" ? branchName : branchName,
        folder, updated_at: now, provider: "github-pages", site_path: sitePath,
      };
      repo.updated_at = now;
      const saved = await writeRegistry(githubToken, registry, registrySha);
      if (!saved.ok) return response(saved.conflict ? 409 : 502, {
        error: "The files were " + (files.length ? "published" : "removed") + ", but workspace status could not be saved. Reload to verify.",
      });
      return response(200, {
        enabled: action === "publish_pages", branch: branchName, folder,
        url: action === "publish_pages" ? deployment.url : null,
        site_path: sitePath, updated_at: now, files: files.length,
        deployment: "security_scan_queued", scan_status: "pending", scan_queue_id: queued.queue_id,
      });
    } catch (error) {
      console.error("GitCore Pages deployment failed", error);
      return response(502, { error: error instanceof Error ? error.message : "Could not publish this website." });
    }
  }

  if (action === "create_repository") {
    if (!user) return response(401, { error: "Sign in to create a repository." });
    const owner = registry.users[user.id];
    if (!owner) return response(409, { error: "Your workspace profile is not initialized." });
    if (owner.repositories.length >= MAX_REPOSITORIES_PER_USER) {
      return response(403, { error: "Repository limit reached. Each account can create up to 10 repositories." });
    }
    const name = body.name;
    if (!validRepoName(name)) return response(400, { error: "Repository name must use letters, numbers, dots, underscores, or hyphens." });
    if (owner.repositories.some((repo) => repo.name.toLowerCase() === name.toLowerCase())) return response(409, { error: "You already have a repository with that name." });
    const visibility = body.visibility === "private" ? "private" : "public";
    const now = new Date().toISOString();
    const repo: Repo = {
      id: crypto.randomUUID(), owner_id: user.id, name,
      description: typeof body.description === "string" ? body.description.trim().slice(0, 500) : "",
      visibility, default_branch: "main", language: null, created_at: now, updated_at: now, stars: [], issues: [], next_issue_number: 1,
    };
    owner.repositories.push(repo); owner.updated_at = now; owner.achievements = { ...(owner.achievements || {}), first_repo: owner.achievements?.first_repo || now };
    const stats = repoStatsDefaults(repo);
    const statsPath = repoStatsPath(owner, repo);
    const statsCreated = await githubRequest(githubToken, "/repos/" + STORAGE_REPOSITORY + "/contents/" + encodePath(statsPath), {
      method: "PUT", body: JSON.stringify({ message: "Add managed repository statistics", content: base64FromUtf8(JSON.stringify(stats, null, 2) + "\n"), branch: "main" }),
    });
    if (!statsCreated.ok) { owner.repositories.pop(); return response(502, { error: "Could not create RepoStats.json for this repository. No repository was created." }); }
    const saved = await writeRegistry(githubToken, registry, registrySha);
    if (!saved.ok) return response(saved.conflict ? 409 : 502, { error: saved.conflict ? "Workspace changed at the same time. Reload and retry. RepoStats.json was created; reload before trying again." : "Could not save repository metadata. RepoStats.json was created; reload before trying again." });
    return response(200, { repository: { ...repo, stars: undefined, stars_count: 0, starred: false } });
  }

  if (action === "update_repository") {
    if (!user) return response(401, { error: "Sign in to edit repository details." });
    const repositoryId = typeof body.repository_id === "string" ? body.repository_id : "";
    const { ownerId, owner, repo } = (() => {
      const pair = Object.entries(registry.users).find(([, entry]) => entry.repositories.some((item) => item.id === repositoryId));
      return { ownerId: pair?.[0], owner: pair?.[1], repo: pair?.[1]?.repositories.find((item) => item.id === repositoryId) };
    })();
    if (!repo || !owner || ownerId !== user.id) return response(404, { error: "Repository not found or you do not have permission to edit it." });
    const description = typeof body.description === "string" ? body.description.trim().slice(0, 500) : repo.description;
    const statsPath = repoStatsPath(owner, repo);
    const statsUrl = "/repos/" + STORAGE_REPOSITORY + "/contents/" + encodePath(statsPath);
    const current = await githubRequest(githubToken, statsUrl + "?ref=main");
    if (!current.ok || typeof current.data?.sha !== "string" || typeof current.data?.content !== "string") return response(502, { error: "Could not load the managed RepoStats.json file." });
    const raw = textFromBase64(current.data.content);
    const stats = raw ? parseJson(raw) : null;
    if (!stats || typeof stats !== "object" || Array.isArray(stats)) return response(502, { error: "RepoStats.json is invalid; refusing to overwrite it." });
    const nextStats = { ...stats, ...repoStatsDefaults(repo), description, updated_at: new Date().toISOString() };
    const savedStats = await githubRequest(githubToken, statsUrl, { method: "PUT", body: JSON.stringify({
      message: "Update repository description", content: base64FromUtf8(JSON.stringify(nextStats, null, 2) + "\n"),
      sha: current.data.sha, branch: "main",
    }) });
    if (!savedStats.ok) return response(savedStats.status === 409 ? 409 : 502, { error: "Could not save RepoStats.json. Reload and retry." });
    repo.description = description; repo.updated_at = nextStats.updated_at; owner.updated_at = repo.updated_at;
    const savedRegistry = await writeRegistry(githubToken, registry, registrySha);
    if (!savedRegistry.ok) return response(savedRegistry.conflict ? 409 : 502, { error: "RepoStats.json was updated, but the workspace registry did not save. Reload to synchronize repository details." });
    return response(200, { repository: { ...repo, stars: undefined, stars_count: repo.stars.length, starred: false } });
  }

  if (action === "update_profile") {
    if (!user) return response(401, { error: "Sign in to update your profile." });
    const owner = registry.users[user.id];
    if (!owner) return response(404, { error: "Workspace profile not found." });
    const username = typeof body.username === "string" ? body.username.trim() : owner.username;
    if (username.toLowerCase() !== owner.username_normalized) return response(409, { error: "Username changes are temporarily disabled because repository file paths use the username. A safe rename migration is required first." });
    if (typeof body.avatar_png_base64 === "string" && body.avatar_png_base64.length) {
      const encoded = body.avatar_png_base64;
      if (encoded.length > 350000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) return response(400, { error: "Profile PNG is invalid or too large." });
      const path = owner.username + "/profile.png";
      const current = await githubRequest(githubToken, "/repos/" + STORAGE_REPOSITORY + "/contents/" + encodePath(path) + "?ref=main");
      const payload: Record<string, unknown> = { message: "Update profile picture", content: encoded, branch: "main" };
      if (current.ok && typeof current.data?.sha === "string") payload.sha = current.data.sha;
      else if (current.status !== 404) return response(502, { error: "Could not check the existing profile picture." });
      const savedAvatar = await githubRequest(githubToken, "/repos/" + STORAGE_REPOSITORY + "/contents/" + encodePath(path), { method: "PUT", body: JSON.stringify(payload) });
      if (!savedAvatar.ok) return response(502, { error: "Could not save profile.png in your private user folder." });
      owner.profile.avatar_url = "data:image/png;base64," + encoded;
    }
    const fields = ["display_name", "avatar_url", "bio", "location", "website"] as const;
    for (const field of fields) {
      if (typeof body[field] !== "string") continue;
      if (field === "avatar_url" && typeof body.avatar_png_base64 === "string" && body.avatar_png_base64.length) continue;
      const maxLength = field === "bio" ? 160 : field === "website" ? 200 : field === "avatar_url" ? 350000 : 500;
      owner.profile[field] = body[field].trim().slice(0, maxLength);
    }
    owner.updated_at = new Date().toISOString();
    const saved = await writeRegistry(githubToken, registry, registrySha);
    if (!saved.ok) return response(saved.conflict ? 409 : 502, { error: "Workspace changed while saving. Reload and retry." });
    return response(200, { profile: publicProfile(user.id, owner) });
  }

  if (action === "toggle_star") {
    if (!user) return response(401, { error: "Sign in to star repositories." });
    const repositoryId = typeof body.repository_id === "string" ? body.repository_id : "";
    const ownerPair = Object.entries(registry.users).find(([, entry]) => entry.repositories.some((repo) => repo.id === repositoryId));
    const repo = ownerPair?.[1].repositories.find((item) => item.id === repositoryId);
    if (!repo || !userCanRead(repo, user)) return response(404, { error: "Repository not found." });
    const index = repo.stars.indexOf(user.id);
    if (index >= 0) repo.stars.splice(index, 1); else repo.stars.push(user.id);
    const saved = await writeRegistry(githubToken, registry, registrySha);
    if (!saved.ok) return response(saved.conflict ? 409 : 502, { error: "Workspace changed while starring. Reload and retry." });
    return response(200, { starred: index < 0, stars_count: repo.stars.length });
  }


  const locateRepo = (repositoryId: string) => {
    const pair = Object.entries(registry.users).find(([, entry]) => entry.repositories.some((item) => item.id === repositoryId));
    return { ownerId: pair?.[0], owner: pair?.[1], repo: pair?.[1]?.repositories.find((item) => item.id === repositoryId) };
  };
  const getBranch = (repo: Repo, name: string) => {
    if (name === repo.default_branch) return { name: repo.default_branch, ref: "main" };
    return (repo.branches || []).find((item) => item.name === name) || null;
  };
  if (["list_branches", "list_commits", "get_commit", "create_branch", "list_pull_requests", "create_pull_request", "merge_pull_request", "close_pull_request", "get_pull_request_diff"].includes(action)) {
    const repositoryId = typeof body.repository_id === "string" ? body.repository_id : "";
    const { ownerId, owner, repo } = locateRepo(repositoryId);
    if (!repo || !ownerId || !userCanRead(repo, user)) return response(404, { error: "Repository not found or you do not have permission to access it." });
    if (action === "list_branches") return response(200, { branches: [{ name: repo.default_branch, protected: true }, ...(repo.branches || []).map(({ name }) => ({ name, protected: false }))] });
    if (action === "list_commits" || action === "get_commit") {
      const branchName = typeof body.branch === "string" ? body.branch : repo.default_branch;
      const branch = getBranch(repo, branchName);
      if (!branch) return response(404, { error: "The selected branch does not exist." });
      const prefix = owner!.username + "/" + repo.name + "/";
      if (action === "list_commits") {
        const query = "?sha=" + encodeURIComponent(branch.ref) + "&path=" + encodeURIComponent(prefix.slice(0, -1)) + "&per_page=30";
        const result = await githubRequest(githubToken, "/repos/" + STORAGE_REPOSITORY + "/commits" + query);
        if (!result.ok || !Array.isArray(result.data)) return response(502, { error: "Could not load commit history from storage." });
        const commits = result.data.map((item: any) => ({
          sha: item.sha,
          message: String(item.commit?.message || "").split("\n")[0].slice(0, 500),
          author_name: item.commit?.author?.name || item.author?.login || "Unknown",
          author_email: item.commit?.author?.email || "",
          author_avatar: item.author?.avatar_url || "",
          date: item.commit?.author?.date || item.commit?.committer?.date || null,
          url: item.html_url || null,
        }));
        return response(200, { commits, branch: branchName, has_more: commits.length === 30 });
      }
      const sha = typeof body.sha === "string" ? body.sha.trim() : "";
      if (!/^[a-f0-9]{7,40}$/i.test(sha)) return response(400, { error: "A valid commit SHA is required." });
      const result = await githubRequest(githubToken, "/repos/" + STORAGE_REPOSITORY + "/commits/" + encodeURIComponent(sha));
      if (!result.ok || !result.data?.commit) return response(result.status === 404 ? 404 : 502, { error: "Could not load commit details." });
      const files = (Array.isArray(result.data.files) ? result.data.files : []).filter((file: any) =>
        typeof file.filename === "string" && file.filename.startsWith(prefix)
      ).map((file: any) => ({
        path: file.filename.slice(prefix.length),
        status: file.status,
        additions: Number(file.additions) || 0,
        deletions: Number(file.deletions) || 0,
        changes: Number(file.changes) || 0,
        patch: typeof file.patch === "string" ? file.patch.slice(0, 12000) : null,
      }));
      return response(200, { commit: {
        sha: result.data.sha,
        message: result.data.commit.message || "",
        author_name: result.data.commit.author?.name || result.data.author?.login || "Unknown",
        author_email: result.data.commit.author?.email || "",
        date: result.data.commit.author?.date || result.data.commit.committer?.date || null,
        parents: (result.data.parents || []).map((parent: any) => parent.sha),
        files,
        additions: files.reduce((sum: number, file: any) => sum + file.additions, 0),
        deletions: files.reduce((sum: number, file: any) => sum + file.deletions, 0),
      } });
    }
    if (action === "create_branch") {
      if (!user || user.id !== ownerId) return response(403, { error: "Only the repository owner can create branches." });
      const name = typeof body.name === "string" ? body.name.trim() : "";
      if (!/^[A-Za-z0-9][A-Za-z0-9._/-]{0,80}$/.test(name) || name.includes("..") || name.endsWith("/") || name.includes("//") || name === repo.default_branch) return response(400, { error: "Enter a valid branch name." });
      repo.branches ||= [];
      if (repo.branches.some((branch) => branch.name.toLowerCase() === name.toLowerCase())) return response(409, { error: "That branch already exists." });
      const source = getBranch(repo, typeof body.from === "string" ? body.from : repo.default_branch);
      if (!source) return response(404, { error: "The source branch does not exist." });
      const sourceCommit = await githubRequest(githubToken, "/repos/" + STORAGE_REPOSITORY + "/git/ref/heads/" + encodeURIComponent(source.ref));
      if (!sourceCommit.ok || typeof sourceCommit.data?.object?.sha !== "string") return response(502, { error: "Could not read the source branch commit." });
      const internalRef = "workspace/" + repo.id + "/" + name;
      const created = await githubRequest(githubToken, "/repos/" + STORAGE_REPOSITORY + "/git/refs", { method: "POST", body: JSON.stringify({ ref: "refs/heads/" + internalRef, sha: sourceCommit.data.object.sha }) });
      if (!created.ok) return response(created.status === 422 ? 409 : 502, { error: "GitHub could not create the branch." });
      repo.branches.push({ name, ref: internalRef, created_at: new Date().toISOString() });
      const saved = await writeRegistry(githubToken, registry, registrySha);
      if (!saved.ok) return response(saved.conflict ? 409 : 502, { error: "Branch created, but metadata could not be saved. Reload before retrying." });
      return response(200, { branch: { name } });
    }
    if (action === "list_pull_requests") {
      const pulls = (repo.pull_requests || []).map((pull: any) => ({ ...pull, can_merge: !!user && user.id === ownerId && pull.state === "open" }));
      return response(200, { pull_requests: pulls, open_count: pulls.filter((pull: any) => pull.state === "open").length, closed_count: pulls.filter((pull: any) => pull.state !== "open").length });
    }
    if (action === "create_pull_request") {
      if (!user) return response(401, { error: "Sign in to open a pull request." });
      if (user.id !== ownerId) return response(403, { error: "Only the repository owner can open pull requests in this repository." });
      const title = typeof body.title === "string" ? body.title.trim().slice(0, 200) : "";
      const description = typeof body.body === "string" ? body.body.trim().slice(0, 20000) : "";
      const head = getBranch(repo, typeof body.head === "string" ? body.head : "");
      const base = getBranch(repo, typeof body.base === "string" ? body.base : repo.default_branch);
      if (!title) return response(400, { error: "A pull request title is required." });
      if (!head || !base || head.ref === base.ref) return response(400, { error: "Choose two different existing branches." });
      repo.pull_requests ||= []; repo.next_pull_number ||= 1;
      if (repo.pull_requests.some((pull: any) => pull.state === "open" && pull.head.ref === head.ref && pull.base.ref === base.ref)) return response(409, { error: "An open pull request already exists for these branches." });
      const compare = await githubRequest(githubToken, "/repos/" + STORAGE_REPOSITORY + "/compare/" + encodeURIComponent(base.ref) + "..." + encodeURIComponent(head.ref));
      if (!compare.ok || !Array.isArray(compare.data?.files)) return response(502, { error: "Could not compare the selected branches." });
      const prefix = owner!.username + "/" + repo.name + "/";
      const files = compare.data.files.filter((file: any) => typeof file.filename === "string" && file.filename.startsWith(prefix)).map((file: any) => ({
        path: file.filename.slice(prefix.length), status: file.status, additions: file.additions, deletions: file.deletions,
        changes: file.changes, patch: typeof file.patch === "string" ? file.patch.slice(0, 4000) : null,
      }));
      if (!files.length) return response(409, { error: "There are no file changes between these branches to review." });
      if (files.length > 20) return response(413, { error: "A pull request can currently include up to 20 changed files." });
      const now = new Date().toISOString();
      const pull = { id: crypto.randomUUID(), number: repo.next_pull_number++, title, body: description, state: "open", author_id: user.id, author_username: registry.users[user.id].username, head: { name: head.name, ref: head.ref }, base: { name: base.name, ref: base.ref }, created_at: now, updated_at: now, merged_at: null, files };
      repo.pull_requests.push(pull);
      const saved = await writeRegistry(githubToken, registry, registrySha);
      if (!saved.ok) return response(saved.conflict ? 409 : 502, { error: "Could not save the pull request. Reload and retry." });
      return response(200, { pull_request: pull });
    }
    const pullId = typeof body.pull_request_id === "string" ? body.pull_request_id : "";
    const pull = (repo.pull_requests || []).find((item: any) => item.id === pullId || String(item.number) === pullId);
    if (!pull) return response(404, { error: "Pull request not found." });
    if (action === "get_pull_request_diff") return response(200, { pull_request: pull, files: pull.files || [] });
    if (!user || user.id !== ownerId) return response(403, { error: "Only the repository owner can update or merge pull requests." });
    if (pull.state !== "open") return response(409, { error: "This pull request is no longer open." });
    if (action === "close_pull_request") {
      pull.state = "closed"; pull.updated_at = new Date().toISOString();
    } else {
      const compare = await githubRequest(githubToken, "/repos/" + STORAGE_REPOSITORY + "/compare/" + encodeURIComponent(pull.base.ref) + "..." + encodeURIComponent(pull.head.ref));
      if (!compare.ok || !Array.isArray(compare.data?.files)) return response(502, { error: "Could not calculate the merge changes." });
      const prefix = owner!.username + "/" + repo.name + "/";
      const changed = compare.data.files.filter((file: any) => typeof file.filename === "string" && file.filename.startsWith(prefix));
      if (changed.length > 20) return response(413, { error: "This pull request exceeds the 20-file merge limit." });
      for (const file of changed) {
        const path = file.filename;
        const contentsUrl = "/repos/" + STORAGE_REPOSITORY + "/contents/" + encodePath(path);
        const baseFile = await githubRequest(githubToken, contentsUrl + "?ref=" + encodeURIComponent(pull.base.ref));
        if (file.status === "removed") {
          if (baseFile.ok && typeof baseFile.data?.sha === "string") {
            const deleted = await githubRequest(githubToken, contentsUrl, { method: "DELETE", body: JSON.stringify({ message: "Merge pull request #" + pull.number + ": " + pull.title, sha: baseFile.data.sha, branch: pull.base.ref }) });
            if (!deleted.ok) return response(502, { error: "Merge stopped while deleting " + file.filename + ". Review the target branch before retrying." });
          }
        } else {
          const headFile = await githubRequest(githubToken, contentsUrl + "?ref=" + encodeURIComponent(pull.head.ref));
          if (!headFile.ok || typeof headFile.data?.content !== "string") return response(502, { error: "Could not read changed file " + file.filename + " from the source branch." });
          const payload: Record<string, unknown> = { message: "Merge pull request #" + pull.number + ": " + pull.title, content: headFile.data.content.replace(/\n/g, ""), branch: pull.base.ref };
          if (baseFile.ok && typeof baseFile.data?.sha === "string") payload.sha = baseFile.data.sha;
          const updated = await githubRequest(githubToken, contentsUrl, { method: "PUT", body: JSON.stringify(payload) });
          if (!updated.ok) return response(502, { error: "Merge stopped while updating " + file.filename + ". Review the target branch before retrying." });
        }
      }
      pull.state = "merged"; pull.merged_at = new Date().toISOString(); pull.updated_at = pull.merged_at;
    }
    const saved = await writeRegistry(githubToken, registry, registrySha);
    if (!saved.ok) return response(saved.conflict ? 409 : 502, { error: "Pull request updated, but metadata save failed. Reload to verify its state." });
    return response(200, { pull_request: pull });
  }

  if (["list", "read", "write", "delete"].includes(action)) {
    const repositoryId = typeof body.repository_id === "string" ? body.repository_id : "";
    const ownerPair = Object.entries(registry.users).find(([, entry]) => entry.repositories.some((repo) => repo.id === repositoryId));
    const ownerId = ownerPair?.[0];
    const owner = ownerPair?.[1];
    const repo = owner?.repositories.find((item) => item.id === repositoryId);
    if (!repo || !ownerId || !userCanRead(repo, user)) return response(404, { error: "Repository not found or you do not have permission to access it." });
    const isWrite = action === "write" || action === "delete";
    if (isWrite && !user) return response(401, { error: "Sign in to change repository files." });
    if (isWrite && user?.id !== ownerId) return response(403, { error: "Only the repository owner can change files." });
    const relativePath = safePath(body.path, action === "list");
    if (relativePath === null) return response(400, { error: "Invalid path. Use relative paths without .., backslashes, or empty segments." });
    const prefix = owner.username + "/" + repo.name;
    const fullPath = prefix + (relativePath ? "/" + relativePath : "");
    const encoded = encodePath(fullPath);
    const requestedBranch = typeof body.branch === "string" ? body.branch : repo.default_branch;
    const selectedBranch = (repo.branches || []).find((item) => item.name === requestedBranch);
    if (requestedBranch !== repo.default_branch && !selectedBranch) return response(404, { error: "Branch not found." });
    const storageRef = selectedBranch?.ref || "main";
    const ref = "?ref=" + encodeURIComponent(storageRef);

    if (action === "list") {
      const result = await githubRequest(githubToken, "/repos/" + STORAGE_REPOSITORY + "/contents/" + encoded + ref);
      if (result.status === 404) return response(200, { entries: [], branch: repo.default_branch });
      if (!result.ok) return response(result.status === 403 ? 429 : 502, { error: "GitHub could not list this directory." });
      if (!Array.isArray(result.data)) return response(400, { error: "The requested path is a file, not a directory." });
      return response(200, { entries: result.data.filter((entry: Record<string, unknown>) =>
        !(relativePath === "" && [ "repostats.json", ".workflow" ].includes(String(entry.name).toLowerCase()))
      ).map((entry: Record<string, unknown>) => ({
        name: entry.name, path: typeof entry.path === "string" ? entry.path.slice(prefix.length + 1) : "",
        type: entry.type, size: entry.size, sha: entry.sha,
      })), branch: repo.default_branch });
    }
    if (!relativePath) return response(400, { error: "A file path is required for this action." });
    if (relativePath.split("/").pop()?.toLowerCase() === "repostats.json") return response(403, { error: "RepoStats.json is a reserved system file and cannot be viewed or changed manually." });

    if (action === "read") {
      const result = await githubRequest(githubToken, "/repos/" + STORAGE_REPOSITORY + "/contents/" + encoded + ref);
      if (!result.ok) return response(result.status === 404 ? 404 : 502, { error: result.status === 404 ? "File not found." : "GitHub could not read this file." });
      if (Array.isArray(result.data) || result.data?.type !== "file") return response(400, { error: "The requested path is not a file." });
      if (result.data.encoding !== "base64" || typeof result.data.content !== "string") return response(413, { error: "This file is too large for the in-app editor." });
      const content = textFromBase64(result.data.content);
      return response(200, {
        name: result.data.name, path: relativePath, content, binary: content === null,
        content_base64: content === null ? result.data.content : null, size: result.data.size,
        sha: result.data.sha, download_url: result.data.download_url,
      });
    }

    const message = typeof body.message === "string" && body.message.trim()
      ? body.message.trim().slice(0, 250) : (action === "write" ? "Update " : "Delete ") + relativePath;
    if (action === "write") {
      let contentBase64 = ""; let byteSize = 0;
      if (typeof body.content_base64 === "string") {
        if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(body.content_base64)) return response(400, { error: "File content is not valid base64." });
        try { byteSize = atob(body.content_base64).length; } catch { return response(400, { error: "File content is not valid base64." }); }
        contentBase64 = body.content_base64;
      } else if (typeof body.content === "string") {
        byteSize = utf8Size(body.content); contentBase64 = base64FromUtf8(body.content);
      } else return response(400, { error: "File content is required." });
      if (byteSize > MAX_FILE_BYTES) return response(413, { error: "Each individual file is limited to 750 KiB." });
      const current = await githubRequest(githubToken, "/repos/" + STORAGE_REPOSITORY + "/contents/" + encoded + ref);
      if (!current.ok && current.status !== 404) return response(502, { error: "Could not check the existing file before saving." });
      if (current.ok && current.data?.type !== "file") return response(409, { error: "A folder already exists at this path." });
      if (current.ok && body.replace !== true) return response(409, { error: "A file already exists at this path. Open it to edit or choose another filename." });
      const usage = await getRepositoryUsage(githubToken, owner, repo);
      if (!usage.ok) return response(503, { error: usage.error || "Could not verify repository storage usage." });
      const currentSize = current.ok ? Number(current.data?.size) || 0 : 0;
      const nextUsage = usage.bytes - currentSize + byteSize;
      if (nextUsage > MAX_REPOSITORY_BYTES) {
        const usedMb = (usage.bytes / (1024 * 1024)).toFixed(2);
        return response(413, { error: "This repository has a 50 MB storage limit. Current usage is " + usedMb + " MB; delete files or reduce their size before uploading." });
      }
      const payload: Record<string, unknown> = { message, content: contentBase64, branch: storageRef };
      if (current.ok && typeof current.data?.sha === "string") payload.sha = current.data.sha;
      const saved = await githubRequest(githubToken, "/repos/" + STORAGE_REPOSITORY + "/contents/" + encoded, { method: "PUT", body: JSON.stringify(payload) });
      if (!saved.ok) return response(saved.status === 409 ? 409 : 502, { error: "GitHub could not save the file. Check token permissions and retry." });
      repo.updated_at = new Date().toISOString();
      let workflowStatsWarning: string | null = null;
      if (relativePath === ".workflow/.keep" && storageRef === "main") {
        const statsPath = repoStatsPath(owner, repo);
        const statsUrl = "/repos/" + STORAGE_REPOSITORY + "/contents/" + encodePath(statsPath);
        const statsFile = await githubRequest(githubToken, statsUrl + "?ref=main");
        if (statsFile.ok && typeof statsFile.data?.content === "string" && typeof statsFile.data?.sha === "string") {
          const existingStats = parseJson(textFromBase64(statsFile.data.content));
          if (existingStats && typeof existingStats === "object" && !Array.isArray(existingStats)) {
            const updatedStats = { ...existingStats, workflows: { enabled: true, enabled_at: new Date().toISOString() } };
            const statsSaved = await githubRequest(githubToken, statsUrl, { method: "PUT", body: JSON.stringify({
              message: "Record repository workflow folder activation",
              content: base64FromUtf8(JSON.stringify(updatedStats, null, 2) + "\\n"),
              sha: statsFile.data.sha, branch: "main",
            }) });
            if (!statsSaved.ok) workflowStatsWarning = "Workflow folder was created, but RepoStats.json could not be updated.";
          } else workflowStatsWarning = "Workflow folder was created, but RepoStats.json contains invalid JSON.";
        } else workflowStatsWarning = "Workflow folder was created, but RepoStats.json could not be read.";
      }
      const metadataSave = await writeRegistry(githubToken, registry, registrySha);
      if (!metadataSave.ok) return response(200, { path: relativePath, commit_sha: saved.data?.commit?.sha || null, metadata_warning: "File saved, but repository activity metadata could not be updated." });
      return response(200, { path: relativePath, sha: saved.data?.content?.sha || null, commit_sha: saved.data?.commit?.sha || null, message: "File committed successfully.", ...(workflowStatsWarning ? { metadata_warning: workflowStatsWarning } : {}) });
    }
    const current = await githubRequest(githubToken, "/repos/" + STORAGE_REPOSITORY + "/contents/" + encoded + ref);
    if (!current.ok) return response(current.status === 404 ? 404 : 502, { error: current.status === 404 ? "File not found." : "Could not load file metadata for deletion." });
    if (current.data?.type !== "file" || typeof current.data?.sha !== "string") return response(400, { error: "Only files can be deleted." });
    const deleted = await githubRequest(githubToken, "/repos/" + STORAGE_REPOSITORY + "/contents/" + encoded, { method: "DELETE", body: JSON.stringify({ message, sha: current.data.sha, branch: storageRef }) });
    if (!deleted.ok) return response(502, { error: "GitHub could not delete the file." });
    repo.updated_at = new Date().toISOString();
    await writeRegistry(githubToken, registry, registrySha);
    return response(200, { path: relativePath, commit_sha: deleted.data?.commit?.sha || null, message: "File deleted." });
  }


  if (["list_issues", "create_issue", "update_issue", "add_issue_comment"].includes(action)) {
    const repositoryId = typeof body.repository_id === "string" ? body.repository_id : "";
    const ownerPair = Object.entries(registry.users).find(([, entry]) => entry.repositories.some((repo) => repo.id === repositoryId));
    const ownerId = ownerPair?.[0]; const owner = ownerPair?.[1];
    const repo = owner?.repositories.find((item) => item.id === repositoryId);
    if (!repo || !ownerId || !userCanRead(repo, user)) return response(404, { error: "Repository not found or you do not have permission to access it." });
    if (!Array.isArray(repo.issues)) repo.issues = [];
    if (action === "list_issues") {
      const state = body.state === "closed" ? "closed" : body.state === "all" ? "all" : "open";
      const issues = repo.issues.filter((issue) => state === "all" || issue.state === state).sort((a, b) => b.number - a.number);
      return response(200, { issues, open_count: repo.issues.filter((issue) => issue.state === "open").length, closed_count: repo.issues.filter((issue) => issue.state === "closed").length });
    }
    if (!user) return response(401, { error: "Sign in to participate in issues." });
    if (repo.visibility === "private" && user.id !== ownerId) return response(403, { error: "Only the repository owner can access issues in this private repository." });
    const username = registry.users[user.id]?.username || (user.email || "user").split("@")[0];
    if (action === "create_issue") {
      const title = typeof body.title === "string" ? body.title.trim().slice(0, 200) : "";
      const description = typeof body.body === "string" ? body.body.trim().slice(0, 20000) : "";
      if (!title) return response(400, { error: "An issue title is required." });
      const nextNumber = Math.max(Number(repo.next_issue_number) || 1, ...repo.issues.map((item) => item.number + 1));
      const now = new Date().toISOString();
      const labels = Array.isArray(body.labels) ? body.labels.filter((v: unknown) => typeof v === "string").map((v: string) => v.trim().slice(0, 40)).filter(Boolean).slice(0, 10) : [];
      const issue: Issue = { id: crypto.randomUUID(), number: nextNumber, title, body: description, state: "open", author_id: user.id, author_username: username, created_at: now, updated_at: now, labels, comments: [] };
      repo.issues.push(issue); repo.next_issue_number = nextNumber + 1; repo.updated_at = now; owner.updated_at = now;
      const saved = await writeRegistry(githubToken, registry, registrySha);
      if (!saved.ok) return response(saved.conflict ? 409 : 502, { error: "Could not save this issue. Reload and retry." });
      return response(200, { issue });
    }
    const issueId = typeof body.issue_id === "string" ? body.issue_id : "";
    const issue = repo.issues.find((item) => item.id === issueId);
    if (!issue) return response(404, { error: "Issue not found." });
    if (action === "update_issue") {
      if (user.id !== ownerId && user.id !== issue.author_id) return response(403, { error: "Only the issue author or repository owner can edit or close this issue." });
      if (typeof body.title === "string") { const title = body.title.trim().slice(0, 200); if (!title) return response(400, { error: "Issue title cannot be empty." }); issue.title = title; }
      if (typeof body.body === "string") issue.body = body.body.trim().slice(0, 20000);
      if (body.state === "open" || body.state === "closed") issue.state = body.state;
      issue.updated_at = new Date().toISOString(); repo.updated_at = issue.updated_at;
      const saved = await writeRegistry(githubToken, registry, registrySha);
      if (!saved.ok) return response(saved.conflict ? 409 : 502, { error: "Could not update this issue. Reload and retry." });
      return response(200, { issue });
    }
    const commentBody = typeof body.body === "string" ? body.body.trim().slice(0, 10000) : "";
    if (!commentBody) return response(400, { error: "A comment cannot be empty." });
    const comment: IssueComment = { id: crypto.randomUUID(), author_id: user.id, author_username: username, body: commentBody, created_at: new Date().toISOString() };
    issue.comments.push(comment); issue.updated_at = comment.created_at; repo.updated_at = comment.created_at;
    const saved = await writeRegistry(githubToken, registry, registrySha);
    if (!saved.ok) return response(saved.conflict ? 409 : 502, { error: "Could not save your comment. Reload and retry." });
    return response(200, { comment, issue });
  }

  if (["list_actions_runs", "dispatch_artifact_test", "download_actions_artifact", "get_actions_run_details", "rerun_actions_run"].includes(action)) {
    const repositoryId = typeof body.repository_id === "string" ? body.repository_id : "";
    const ownerPair = Object.entries(registry.users).find(([, entry]) => entry.repositories.some((repo) => repo.id === repositoryId));
    const ownerId = ownerPair?.[0]; const owner = ownerPair?.[1];
    const repo = owner?.repositories.find((item) => item.id === repositoryId);
    if (!repo || !ownerId || !userCanRead(repo, user)) return response(404, { error: "Repository not found or inaccessible." });
    if (user?.id !== ownerId) return response(403, { error: "Only the repository owner can access Actions for this repository." });
    const workflowPath = "/repos/" + STORAGE_REPOSITORY + "/actions/workflows/gitcore-artifact-test.yml";
    if (action === "rerun_actions_run") {
      const runId = Number(body.run_id);
      if (!Number.isSafeInteger(runId) || runId <= 0) return response(400, { error: "Invalid workflow run ID." });
      const runInfo = await githubRequest(githubToken, "/repos/" + STORAGE_REPOSITORY + "/actions/runs/" + runId);
      if (!runInfo.ok || typeof runInfo.data?.display_title !== "string" || !runInfo.data.display_title.includes(owner.username + "/" + repo.name)) return response(404, { error: "Workflow run not found for this repository." });
      if (runInfo.data.status !== "completed") return response(409, { error: "Only completed workflow runs can be re-run." });
      const rerun = await githubRequest(githubToken, "/repos/" + STORAGE_REPOSITORY + "/actions/runs/" + runId + "/rerun", { method: "POST" });
      if (!rerun.ok) return response(502, { error: "Could not re-run this workflow." });
      return response(200, { queued: true, run_id: runId });
    }
    if (action === "get_actions_run_details") {
      const runId = Number(body.run_id);
      if (!Number.isSafeInteger(runId) || runId <= 0) return response(400, { error: "Invalid workflow run ID." });
      const runInfo = await githubRequest(githubToken, "/repos/" + STORAGE_REPOSITORY + "/actions/runs/" + runId);
      if (!runInfo.ok || typeof runInfo.data?.display_title !== "string" || !runInfo.data.display_title.includes(owner.username + "/" + repo.name)) return response(404, { error: "Workflow run not found for this repository." });
      const jobsResult = await githubRequest(githubToken, "/repos/" + STORAGE_REPOSITORY + "/actions/runs/" + runId + "/jobs?per_page=50");
      if (!jobsResult.ok) return response(502, { error: "Could not load workflow job details." });
      const jobs = Array.isArray(jobsResult.data?.jobs) ? jobsResult.data.jobs.map((job: Record<string, unknown>) => ({
        id: job.id, name: job.name, status: job.status, conclusion: job.conclusion, started_at: job.started_at, completed_at: job.completed_at,
        steps: Array.isArray(job.steps) ? job.steps.map((step: Record<string, unknown>) => ({ name: step.name, status: step.status, conclusion: step.conclusion, number: step.number })) : [],
      })) : [];
      const artifactsResult = await githubRequest(githubToken, "/repos/" + STORAGE_REPOSITORY + "/actions/runs/" + runId + "/artifacts?per_page=50");
      const expectedArtifact = "gitcore-" + owner.username + "-" + repo.name;
      const artifacts = artifactsResult.ok && Array.isArray(artifactsResult.data?.artifacts)
        ? artifactsResult.data.artifacts.filter((item: Record<string, unknown>) => item.name === expectedArtifact).map((item: Record<string, unknown>) => ({
            id: item.id, name: item.name, size_in_bytes: item.size_in_bytes, expired: item.expired, digest: item.digest,
          }))
        : [];
      const run = {
        id: runInfo.data.id, name: runInfo.data.name, display_title: runInfo.data.display_title, run_number: runInfo.data.run_number,
        status: runInfo.data.status, conclusion: runInfo.data.conclusion, event: runInfo.data.event, head_branch: runInfo.data.head_branch,
        head_sha: runInfo.data.head_sha, created_at: runInfo.data.created_at, run_started_at: runInfo.data.run_started_at,
        updated_at: runInfo.data.updated_at, actor: { login: runInfo.data.actor?.login }, workflow_name: runInfo.data.name,
      };
      if (run.status === "completed" && run.conclusion === "success" && user && ownerId === user.id) {
        owner.achievements = { ...(owner.achievements || {}), action_hero: owner.achievements?.action_hero || new Date().toISOString() };
        const saved = await writeRegistry(githubToken, registry, registrySha);
        if (!saved.ok) console.warn("Could not persist Automator achievement");
      }
      return response(200, { run, jobs, artifacts });
    }
    if (action === "download_actions_artifact") {
      const artifactId = Number(body.artifact_id);
      if (!Number.isSafeInteger(artifactId) || artifactId <= 0) return response(400, { error: "Invalid artifact ID." });
      const expectedName = "gitcore-" + owner.username + "-" + repo.name;
      const artifactMeta = await githubRequest(githubToken, "/repos/" + STORAGE_REPOSITORY + "/actions/artifacts/" + artifactId);
      if (!artifactMeta.ok || artifactMeta.data?.name !== expectedName) return response(404, { error: "Artifact not found for this repository." });
      if (artifactMeta.data?.expired) return response(410, { error: "This artifact has expired." });
      const download = await fetch(GITHUB_API + "/repos/" + STORAGE_REPOSITORY + "/actions/artifacts/" + artifactId + "/zip", { headers: githubHeaders(githubToken) });
      if (!download.ok) return response(download.status === 404 ? 404 : 502, { error: "GitHub could not download this artifact." });
      const bytes = await download.arrayBuffer();
      if (bytes.byteLength > 50 * 1024 * 1024) return response(413, { error: "Artifact exceeds the 50 MB in-app download limit." });
      return new Response(bytes, { status: 200, headers: { ...corsHeaders, "Content-Type": "application/octet-stream", "Content-Disposition": 'attachment; filename="' + expectedName + '-artifact.zip"', "Cache-Control": "private, no-store", "Content-Length": String(bytes.byteLength) } });
    }
    if (action === "dispatch_artifact_test") {
      const workflowFile = typeof body.workflow_file === "string" ? body.workflow_file.trim() : "";
      if (!/^[A-Za-z0-9._-]{1,80}\.ya?ml$/i.test(workflowFile)) return response(400, { error: "Choose a YAML workflow from the .workflow folder." });
      const workflowConfig = await githubRequest(githubToken, "/repos/" + STORAGE_REPOSITORY + "/contents/" + encodePath(owner.username + "/" + repo.name + "/.workflow/" + workflowFile) + "?ref=main");
      if (!workflowConfig.ok || workflowConfig.data?.type !== "file") return response(404, { error: "Workflow file not found." });
      const dispatched = await githubRequest(githubToken, workflowPath + "/dispatches", { method: "POST", body: JSON.stringify({ ref: "main", inputs: { username: owner.username, repository: repo.name, workflow_file: workflowFile } }) });
      if (!dispatched.ok) return response(dispatched.status === 404 ? 503 : 502, { error: "Could not queue this GitCore workflow. Check Actions permissions and runner availability." });
      return response(200, { queued: true, workflow_file: workflowFile, message: "Workflow queued in GitCore Actions." });
    }
    const result = await githubRequest(githubToken, workflowPath + "/runs?per_page=20");
    if (!result.ok) return response(502, { error: "Could not load GitCore Actions runs." });
    const runs = Array.isArray(result.data?.workflow_runs) ? result.data.workflow_runs : [];
    const enriched = await Promise.all(runs.slice(0, 20).map(async (run: Record<string, unknown>) => {
      const artifacts = await githubRequest(githubToken, "/repos/" + STORAGE_REPOSITORY + "/actions/runs/" + Number(run.id) + "/artifacts?per_page=20");
      const items = artifacts.ok && Array.isArray(artifacts.data?.artifacts) ? artifacts.data.artifacts : [];
      const owned = items.filter((item: Record<string, unknown>) => item.name === "gitcore-" + owner.username + "-" + repo.name);
      const belongsToRepository = typeof run.display_title === "string" && run.display_title.includes(owner.username + "/" + repo.name);
      if (!owned.length && !belongsToRepository) return null;
      return { id: run.id, name: run.name, display_title: run.display_title, run_number: run.run_number, status: run.status, conclusion: run.conclusion, event: run.event, head_branch: run.head_branch, created_at: run.created_at, html_url: run.html_url, artifacts: owned.map((item: Record<string, unknown>) => ({ id: item.id, name: item.name, size_in_bytes: item.size_in_bytes, expired: item.expired })) };
    }));
    const workflowFolder = await githubRequest(githubToken, "/repos/" + STORAGE_REPOSITORY + "/contents/" + encodePath(owner.username + "/" + repo.name + "/.workflow") + "?ref=main");
    const workflows = workflowFolder.ok && Array.isArray(workflowFolder.data)
      ? workflowFolder.data.filter((entry: Record<string, unknown>) => entry.type === "file" && typeof entry.name === "string" && /\.ya?ml$/i.test(entry.name)).map((entry: Record<string, unknown>) => ({ name: entry.name, path: ".workflow/" + entry.name, size: entry.size }))
      : [];
    return response(200, { workflow_folder_exists: workflowFolder.ok && Array.isArray(workflowFolder.data), workflows, runs: enriched.filter(Boolean).slice(0, 10) });
  }

  return response(400, { error: "Unsupported action." });
});
