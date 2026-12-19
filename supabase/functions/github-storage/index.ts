import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const STORAGE_REPOSITORY = "niklas-h1y/Github-Storage";
const REGISTRY_PATH = ".github-workspace/registry.json";
const GITHUB_API = "https://api.github.com";
const MAX_FILE_BYTES = 750 * 1024;
const MAX_PATH_BYTES = 1024;
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
type User = { id: string; email?: string; user_metadata?: Record<string, unknown> };
type Repo = {
  id: string; owner_id: string; name: string; description: string; visibility: "public" | "private";
  default_branch: string; language: string | null; created_at: string; updated_at: string; stars: string[];
};
type RegistryUser = {
  username: string; username_normalized: string;
  profile: { display_name: string; avatar_url: string; bio: string; location: string; website: string };
  created_at: string; updated_at: string; repositories: Repo[]; stars: string[];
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
function publicProfile(id: string, entry: RegistryUser) {
  return { id, username: entry.username, ...entry.profile, created_at: entry.created_at, updated_at: entry.updated_at };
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

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return response(405, { error: "Use POST." });

  const githubToken = Deno.env.get("GITHUB_TOKEN");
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
    return response(200, { profile: publicProfile(pair[0], pair[1]), is_owner: !!user && user.id === pair[0] });
  }

  if (action === "list_repositories") {
    const username = typeof body.username === "string" ? body.username : (user ? registry.users[user.id]?.username : null);
    if (!username) return response(400, { error: "A username is required." });
    const pair = findUserByUsername(registry, username);
    if (!pair) return response(404, { error: "Profile not found." });
    const [ownerId, owner] = pair;
    const rows = owner.repositories.filter((repo) => userCanRead(repo, user)).map((repo) => ({
      ...repo, stars: undefined, stars_count: repo.stars.length, starred: !!user && repo.stars.includes(user.id),
    }));
    rows.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    return response(200, { repositories: rows, owner_id: ownerId });
  }

  if (action === "create_repository") {
    if (!user) return response(401, { error: "Sign in to create a repository." });
    const owner = registry.users[user.id];
    if (!owner) return response(409, { error: "Your workspace profile is not initialized." });
    const name = body.name;
    if (!validRepoName(name)) return response(400, { error: "Repository name must use letters, numbers, dots, underscores, or hyphens." });
    if (owner.repositories.some((repo) => repo.name.toLowerCase() === name.toLowerCase())) return response(409, { error: "You already have a repository with that name." });
    const visibility = body.visibility === "private" ? "private" : "public";
    const now = new Date().toISOString();
    const repo: Repo = {
      id: crypto.randomUUID(), owner_id: user.id, name,
      description: typeof body.description === "string" ? body.description.trim().slice(0, 500) : "",
      visibility, default_branch: "main", language: null, created_at: now, updated_at: now, stars: [],
    };
    owner.repositories.push(repo); owner.updated_at = now;
    const saved = await writeRegistry(githubToken, registry, registrySha);
    if (!saved.ok) return response(saved.conflict ? 409 : 502, { error: saved.conflict ? "Workspace changed at the same time. Reload and retry." : "Could not save repository metadata." });
    return response(200, { repository: { ...repo, stars: undefined, stars_count: 0, starred: false } });
  }

  if (action === "update_profile") {
    if (!user) return response(401, { error: "Sign in to update your profile." });
    const owner = registry.users[user.id];
    if (!owner) return response(404, { error: "Workspace profile not found." });
    const username = typeof body.username === "string" ? body.username.trim() : owner.username;
    if (username.toLowerCase() !== owner.username_normalized) return response(409, { error: "Username changes are temporarily disabled because repository file paths use the username. A safe rename migration is required first." });
    const fields = ["display_name", "avatar_url", "bio", "location", "website"] as const;
    for (const field of fields) if (typeof body[field] === "string") owner.profile[field] = body[field].trim().slice(0, field === "bio" ? 160 : field === "website" ? 200 : 500);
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
    const ref = "?ref=main";

    if (action === "list") {
      const result = await githubRequest(githubToken, "/repos/" + STORAGE_REPOSITORY + "/contents/" + encoded + ref);
      if (result.status === 404) return response(200, { entries: [], branch: repo.default_branch });
      if (!result.ok) return response(result.status === 403 ? 429 : 502, { error: "GitHub could not list this directory." });
      if (!Array.isArray(result.data)) return response(400, { error: "The requested path is a file, not a directory." });
      return response(200, { entries: result.data.map((entry: Record<string, unknown>) => ({
        name: entry.name, path: typeof entry.path === "string" ? entry.path.slice(prefix.length + 1) : "",
        type: entry.type, size: entry.size, sha: entry.sha,
      })), branch: repo.default_branch });
    }
    if (!relativePath) return response(400, { error: "A file path is required for this action." });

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
      if (byteSize > MAX_FILE_BYTES) return response(413, { error: "Files are limited to 750 KiB." });
      const current = await githubRequest(githubToken, "/repos/" + STORAGE_REPOSITORY + "/contents/" + encoded + ref);
      if (!current.ok && current.status !== 404) return response(502, { error: "Could not check the existing file before saving." });
      if (current.ok && current.data?.type !== "file") return response(409, { error: "A folder already exists at this path." });
      if (current.ok && body.replace !== true) return response(409, { error: "A file already exists at this path. Open it to edit or choose another filename." });
      const payload: Record<string, unknown> = { message, content: contentBase64, branch: "main" };
      if (current.ok && typeof current.data?.sha === "string") payload.sha = current.data.sha;
      const saved = await githubRequest(githubToken, "/repos/" + STORAGE_REPOSITORY + "/contents/" + encoded, { method: "PUT", body: JSON.stringify(payload) });
      if (!saved.ok) return response(saved.status === 409 ? 409 : 502, { error: "GitHub could not save the file. Check token permissions and retry." });
      repo.updated_at = new Date().toISOString();
      const metadataSave = await writeRegistry(githubToken, registry, registrySha);
      if (!metadataSave.ok) return response(200, { path: relativePath, commit_sha: saved.data?.commit?.sha || null, metadata_warning: "File saved, but repository activity metadata could not be updated." });
      return response(200, { path: relativePath, sha: saved.data?.content?.sha || null, commit_sha: saved.data?.commit?.sha || null, message: "File committed successfully." });
    }
    const current = await githubRequest(githubToken, "/repos/" + STORAGE_REPOSITORY + "/contents/" + encoded + ref);
    if (!current.ok) return response(current.status === 404 ? 404 : 502, { error: current.status === 404 ? "File not found." : "Could not load file metadata for deletion." });
    if (current.data?.type !== "file" || typeof current.data?.sha !== "string") return response(400, { error: "Only files can be deleted." });
    const deleted = await githubRequest(githubToken, "/repos/" + STORAGE_REPOSITORY + "/contents/" + encoded, { method: "DELETE", body: JSON.stringify({ message, sha: current.data.sha, branch: "main" }) });
    if (!deleted.ok) return response(502, { error: "GitHub could not delete the file." });
    repo.updated_at = new Date().toISOString();
    await writeRegistry(githubToken, registry, registrySha);
    return response(200, { path: relativePath, commit_sha: deleted.data?.commit?.sha || null, message: "File deleted." });
  }

  return response(400, { error: "Unsupported action." });
});
