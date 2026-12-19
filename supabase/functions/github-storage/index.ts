import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const STORAGE_REPOSITORY = "niklas-h1y/Github-Storage";
const GITHUB_API = "https://api.github.com";
const MAX_FILE_BYTES = 750 * 1024;
const MAX_PATH_BYTES = 1024;
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

function response(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

function utf8Size(value: string) {
  return new TextEncoder().encode(value).byteLength;
}

function safePath(value: unknown, allowEmpty = false): string | null {
  if (typeof value !== "string") return null;
  const path = value.trim();
  if (!path && allowEmpty) return "";
  if (!path || path.startsWith("/") || path.endsWith("/") || path.includes("\\") ||
      path.includes("\0") || utf8Size(path) > MAX_PATH_BYTES) return null;
  const parts = path.split("/");
  if (parts.length > 20 || parts.some((part) =>
    !part || part === "." || part === ".." || /^[A-Za-z]:/.test(part) ||
    /[\u0000-\u001f\u007f]/.test(part)
  )) return null;
  return path;
}

function encodePath(path: string) {
  return path.split("/").map(encodeURIComponent).join("/");
}

function base64FromUtf8(value: string) {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

function textFromBase64(value: string): string | null {
  try {
    const binary = atob(value.replace(/\n/g, ""));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

function parseJson(value: string) {
  try { return JSON.parse(value); } catch { return null; }
}

async function githubRequest(token: string, path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers || {});
  headers.set("Accept", "application/vnd.github+json");
  headers.set("Authorization", "Bearer " + token);
  headers.set("X-GitHub-Api-Version", "2022-11-28");
  headers.set("User-Agent", "Github-Clone-Storage");
  if (init.body) headers.set("Content-Type", "application/json");
  const result = await fetch(GITHUB_API + path, { ...init, headers });
  const raw = await result.text();
  const data = raw ? parseJson(raw) : null;
  return { ok: result.ok, status: result.status, data };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return response(405, { error: "Use POST." });

  const githubToken = Deno.env.get("GITHUB_TOKEN");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const publishableKeys = parseJson(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}");
  const apiKey = Deno.env.get("SUPABASE_ANON_KEY") ||
    (publishableKeys && (publishableKeys.default || Object.values(publishableKeys)[0]));
  if (!githubToken || !supabaseUrl || !apiKey) {
    return response(500, { error: "Storage backend is not configured. Check Edge Function secrets." });
  }

  const authHeader = req.headers.get("Authorization") || "";
  const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
  const userToken = bearerMatch?.[1] || null;
  const commonHeaders: Record<string, string> = {
    apikey: String(apiKey),
    "Content-Type": "application/json",
  };
  if (userToken) commonHeaders.Authorization = "Bearer " + userToken;

  let user: { id: string; email?: string } | null = null;
  if (userToken) {
    const authResult = await fetch(supabaseUrl + "/auth/v1/user", {
      headers: { apikey: String(apiKey), Authorization: "Bearer " + userToken },
    });
    if (!authResult.ok) return response(401, { error: "Your session is invalid or expired. Sign in again." });
    user = await authResult.json();
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return response(400, { error: "Invalid JSON request." });
  const action = body.action;
  if (!["list", "read", "write", "delete"].includes(action)) {
    return response(400, { error: "Unsupported file action." });
  }

  const repositoryId = typeof body.repository_id === "string" ? body.repository_id : "";
  if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(repositoryId)) {
    return response(400, { error: "A valid repository_id is required." });
  }

  const repoResponse = await fetch(
    supabaseUrl + "/rest/v1/repositories?id=eq." + encodeURIComponent(repositoryId) +
      "&select=id,owner_id,name,visibility,default_branch",
    { headers: commonHeaders },
  );
  if (!repoResponse.ok) return response(502, { error: "Could not verify repository permissions." });
  const repoRows = await repoResponse.json();
  const repo = Array.isArray(repoRows) ? repoRows[0] : null;
  if (!repo) return response(404, { error: "Repository not found or you do not have permission to access it." });

  const isWrite = action === "write" || action === "delete";
  if (isWrite && !user) return response(401, { error: "Sign in to change repository files." });
  if (isWrite && user.id !== repo.owner_id) return response(403, { error: "Only the repository owner can change files." });

  const profileResponse = await fetch(
    supabaseUrl + "/rest/v1/profiles?id=eq." + encodeURIComponent(repo.owner_id) + "&select=username",
    { headers: commonHeaders },
  );
  if (!profileResponse.ok) return response(502, { error: "Could not resolve repository owner." });
  const profileRows = await profileResponse.json();
  const username = Array.isArray(profileRows) ? profileRows[0]?.username : null;
  if (typeof username !== "string" || !/^[a-zA-Z0-9-]{1,39}$/.test(username)) {
    return response(409, { error: "Repository owner has no valid username." });
  }
  if (typeof repo.name !== "string" || !/^[a-zA-Z0-9._-]{1,100}$/.test(repo.name) ||
      repo.name === "." || repo.name === "..") {
    return response(409, { error: "Repository has an invalid name." });
  }

  // Check that the private storage repository exists and this token can access it.
  const storageCheck = await githubRequest(githubToken, "/repos/" + STORAGE_REPOSITORY);
  if (!storageCheck.ok) {
    return response(424, {
      error: "GitHub storage is not ready. Create a PRIVATE repository named Github-Storage under niklas-h1y and grant GITHUB_TOKEN access to it.",
    });
  }

  const branch = "main"; // Shared storage repository has one branch; app repositories keep their own metadata branches.
  const prefix = username + "/" + repo.name;
  const relativePath = safePath(body.path, action === "list");
  if (relativePath === null) return response(400, { error: "Invalid path. Use relative paths without .., backslashes, or empty segments." });
  const fullPath = prefix + (relativePath ? "/" + relativePath : "");
  const encoded = encodePath(fullPath);
  const ref = "?ref=" + encodeURIComponent(branch);

  if (action === "list") {
    const result = await githubRequest(githubToken, "/repos/" + STORAGE_REPOSITORY + "/contents/" + encoded + ref);
    if (result.status === 404) return response(200, { entries: [] });
    if (!result.ok) return response(result.status === 403 ? 429 : 502, { error: "GitHub could not list this directory." });
    if (!Array.isArray(result.data)) return response(400, { error: "The requested path is a file, not a directory." });
    const entries = result.data.map((entry: Record<string, unknown>) => ({
      name: entry.name,
      path: typeof entry.path === "string" ? entry.path.slice(prefix.length + 1) : "",
      type: entry.type,
      size: entry.size,
      sha: entry.sha,
    }));
    return response(200, { entries, branch });
  }

  if (!relativePath) return response(400, { error: "A file path is required for this action." });

  if (action === "read") {
    const result = await githubRequest(githubToken, "/repos/" + STORAGE_REPOSITORY + "/contents/" + encoded + ref);
    if (!result.ok) return response(result.status === 404 ? 404 : 502, { error: result.status === 404 ? "File not found." : "GitHub could not read this file." });
    if (Array.isArray(result.data) || result.data?.type !== "file") return response(400, { error: "The requested path is not a file." });
    if (result.data.encoding !== "base64" || typeof result.data.content !== "string") {
      return response(413, { error: "This file is too large for the in-app editor. Download it from GitHub instead." });
    }
    const content = textFromBase64(result.data.content);
    return response(200, {
      name: result.data.name,
      path: relativePath,
      content: content,
      binary: content === null,
      content_base64: content === null ? result.data.content : null,
      size: result.data.size,
      sha: result.data.sha,
      download_url: result.data.download_url,
    });
  }

  const message = typeof body.message === "string" && body.message.trim()
    ? body.message.trim().slice(0, 250)
    : (action === "write" ? "Update " : "Delete ") + relativePath;

  if (action === "write") {
    let fileContentBase64 = "";
    let byteSize = 0;
    if (typeof body.content_base64 === "string") {
      if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(body.content_base64)) {
        return response(400, { error: "File content is not valid base64." });
      }
      try {
        byteSize = atob(body.content_base64).length;
      } catch {
        return response(400, { error: "File content is not valid base64." });
      }
      fileContentBase64 = body.content_base64;
    } else if (typeof body.content === "string") {
      byteSize = utf8Size(body.content);
      fileContentBase64 = base64FromUtf8(body.content);
    } else {
      return response(400, { error: "File content is required." });
    }
    if (byteSize > MAX_FILE_BYTES) return response(413, { error: "Files are limited to 750 KiB in this first release." });
    const current = await githubRequest(githubToken, "/repos/" + STORAGE_REPOSITORY + "/contents/" + encoded + ref);
    if (!current.ok && current.status !== 404) return response(502, { error: "Could not check the existing file before saving." });
    if (current.ok && current.data?.type !== "file") return response(409, { error: "A folder already exists at this path." });
    if (current.ok && body.replace !== true) return response(409, { error: "A file already exists at this path. Open it to edit or choose a different filename." });
    const payload: Record<string, unknown> = {
      message,
      content: fileContentBase64,
      branch,
    };
    if (current.ok && typeof current.data?.sha === "string") payload.sha = current.data.sha;
    const saved = await githubRequest(
      githubToken,
      "/repos/" + STORAGE_REPOSITORY + "/contents/" + encoded,
      { method: "PUT", body: JSON.stringify(payload) },
    );
    if (!saved.ok) return response(saved.status === 409 ? 409 : 502, { error: "GitHub could not save the file. Check token permissions and try again." });
    return response(200, {
      path: relativePath,
      sha: saved.data?.content?.sha || null,
      commit_sha: saved.data?.commit?.sha || null,
      message: "File committed successfully.",
    });
  }

  const current = await githubRequest(githubToken, "/repos/" + STORAGE_REPOSITORY + "/contents/" + encoded + ref);
  if (!current.ok) return response(current.status === 404 ? 404 : 502, { error: current.status === 404 ? "File not found." : "Could not load file metadata for deletion." });
  if (current.data?.type !== "file" || typeof current.data?.sha !== "string") {
    return response(400, { error: "Only files can be deleted. Delete files inside a folder first." });
  }
  const deleted = await githubRequest(
    githubToken,
    "/repos/" + STORAGE_REPOSITORY + "/contents/" + encoded,
    { method: "DELETE", body: JSON.stringify({ message, sha: current.data.sha, branch }) },
  );
  if (!deleted.ok) return response(502, { error: "GitHub could not delete the file." });
  return response(200, { path: relativePath, commit_sha: deleted.data?.commit?.sha || null, message: "File deleted." });
});