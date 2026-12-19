const SUPABASE_URL = "https://txabbzuocgukuazwxefv.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_axqMDJNtDaKgkZNssRifkw__4R9yWIk";
const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

let currentUser = null;
let repos = [];
let starredIds = new Set();
let authMode = "signin";
let activeLanguage = "All languages";

const $ = (selector) => document.querySelector(selector);
const repoList = $("#repo-list");

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  }[char]));
}
function toast(message) {
  const node = $("#toast");
  node.textContent = message;
  node.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => node.classList.remove("show"), 3200);
}
function formatUpdated(value) {
  if (!value) return "recently";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "recently";
  const days = Math.max(0, Math.floor((Date.now() - date.getTime()) / 86400000));
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return days + " days ago";
  return date.toLocaleDateString();
}
function renderRepos(query = "") {
  const filtered = repos.filter(repo => {
    const matchesQuery = (repo.name + " " + (repo.description || "") + " " + (repo.language || "")).toLowerCase().includes(query.toLowerCase());
    const matchesLanguage = activeLanguage === "All languages" || (repo.language || "Other") === activeLanguage;
    return matchesQuery && matchesLanguage;
  });
  repoList.innerHTML = filtered.length ? filtered.map(repo => {
    const starred = starredIds.has(repo.id);
    const color = ({JavaScript:"js", TypeScript:"ts", CSS:"css", HTML:"html", Python:"python"})[repo.language] || "";
    return `
      <article class="repo-row">
        <div class="repo-icon">▤</div>
        <div class="repo-info">
          <div class="repo-name-line"><a class="repo-name" href="#repository/${encodeURIComponent(repo.name)}" data-repo="${escapeHtml(repo.id)}">${escapeHtml(repo.name)}</a><span class="visibility">${repo.visibility === "private" ? "Private" : "Public"}</span></div>
          <p class="repo-description">${escapeHtml(repo.description || "No description provided.")}</p>
          <div class="repo-meta"><span><i class="language-dot ${color}"></i>${escapeHtml(repo.language || "Other")}</span><span>Updated ${formatUpdated(repo.updated_at)}</span></div>
        </div>
        <button class="repo-star ${starred ? "starred" : ""}" data-star="${escapeHtml(repo.id)}" aria-label="Star ${escapeHtml(repo.name)}">${starred ? "★ Starred" : "☆ Star"}</button>
      </article>`;
  }).join("") : '<div class="empty-state">No repositories yet. Sign in and create your first repository.</div>';
  $("#stat-repos").textContent = repos.length;
  $("#repo-count").textContent = repos.length;
}
async function loadRepositories() {
  const { data, error } = await supabaseClient
    .from("repositories")
    .select("id, owner_id, name, description, visibility, language, updated_at")
    .order("updated_at", { ascending: false });
  if (error) {
    toast("Could not load repositories: " + error.message);
    return;
  }
  repos = data || [];
  starredIds = new Set();
  if (currentUser) {
    const { data: stars, error: starError } = await supabaseClient
      .from("repository_stars").select("repository_id").eq("user_id", currentUser.id);
    if (!starError) starredIds = new Set((stars || []).map(row => row.repository_id));
  }
  renderRepos($("#repo-search").value);
}
function updateAuthUI() {
  $("#auth-button").textContent = currentUser ? "Sign out" : "Sign in";
  const display = currentUser?.user_metadata?.display_name || currentUser?.email?.split("@")[0] || "Guest";
  document.querySelectorAll(".workspace-copy strong, .profile-row strong").forEach(node => node.textContent = display);
  document.querySelectorAll(".profile-row small").forEach(node => node.textContent = currentUser ? "Signed-in account" : "Not signed in");
  document.querySelectorAll(".avatar").forEach(node => {
    const initial = display.slice(0, 1).toUpperCase();
    node.textContent = initial;
  });
}
function openAuth() {
  $("#auth-backdrop").classList.remove("hidden");
  $("#auth-email").focus();
}
function closeAuth() { $("#auth-backdrop").classList.add("hidden"); }
function setAuthMode(mode) {
  authMode = mode;
  const signup = mode === "signup";
  $("#auth-title").textContent = signup ? "Create your account" : "Sign in to GitHub Workspace";
  $("#auth-description").textContent = signup ? "Create an account to save and manage your repositories." : "Sign in to access your repositories across devices.";
  $("#auth-submit").textContent = signup ? "Create account" : "Sign in";
  $("#auth-mode").textContent = signup ? "I already have an account" : "Create account";
  $("#auth-password").autocomplete = signup ? "new-password" : "current-password";
}
async function syncAuth() {
  const { data } = await supabaseClient.auth.getSession();
  currentUser = data.session?.user || null;
  updateAuthUI();
  await loadRepositories();
}
async function handleAuth(event) {
  event.preventDefault();
  const email = $("#auth-email").value.trim();
  const password = $("#auth-password").value;
  const submit = $("#auth-submit");
  submit.disabled = true;
  try {
    if (authMode === "signup") {
      const { data, error } = await supabaseClient.auth.signUp({ email, password });
      if (error) throw error;
      if (data.session) {
        currentUser = data.session.user;
        toast("Account created. You're signed in.");
        closeAuth();
        updateAuthUI();
        await loadRepositories();
      } else {
        toast("Check your email to confirm your account, then sign in.");
        setAuthMode("signin");
      }
    } else {
      const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
      if (error) throw error;
      currentUser = data.user;
      closeAuth();
      updateAuthUI();
      await loadRepositories();
      toast("Welcome back.");
    }
  } catch (error) {
    toast(error.message || "Authentication failed.");
  } finally {
    submit.disabled = false;
  }
}
function showView(view, label) {
  $("#view-overview").classList.toggle("hidden", view !== "overview" && view !== "repositories");
  $("#view-placeholder").classList.toggle("hidden", view === "overview" || view === "repositories");
  $("#breadcrumb-current").textContent = label;
  document.querySelectorAll(".nav-item").forEach(item => item.classList.toggle("active", item.dataset.view === view));
  if (view !== "overview" && view !== "repositories") {
    $("#placeholder-title").textContent = label;
    $("#placeholder-description").textContent = label + " is not connected yet. Repository storage and account authentication are now backed by Supabase.";
  }
  if (view === "repositories") $("#repo-search").focus();
  $("#sidebar").classList.remove("open");
}

document.querySelectorAll(".nav-item").forEach(item => item.addEventListener("click", event => {
  event.preventDefault();
  showView(item.dataset.view, item.textContent.trim().replace(/\s+\d+$/, ""));
}));
$("#view-all-repos").addEventListener("click", () => showView("repositories", "Repositories"));
$("#view-all-mobile").addEventListener("click", () => showView("repositories", "Repositories"));
$("#back-overview").addEventListener("click", () => showView("overview", "Overview"));
$("#activity-link").addEventListener("click", () => toast("Activity feed is the next feature to connect."));
$("#learn-more").addEventListener("click", () => toast("More workspace tools are coming soon."));
$("#profile-button").addEventListener("click", () => currentUser ? toast("Signed in as " + currentUser.email) : openAuth());
$("#repo-search").addEventListener("input", event => renderRepos(event.target.value));
$("#global-search").addEventListener("keydown", event => {
  if (event.key === "Enter") {
    $("#repo-search").value = event.target.value;
    renderRepos(event.target.value);
    showView("repositories", "Repositories");
  }
});
$("#language-filter").addEventListener("click", () => {
  const choices = ["All languages", "JavaScript", "TypeScript", "CSS", "HTML", "Python", "Other"];
  activeLanguage = choices[(choices.indexOf(activeLanguage) + 1) % choices.length];
  $("#language-filter").innerHTML = escapeHtml(activeLanguage) + " <span>⌄</span>";
  renderRepos($("#repo-search").value);
});
repoList.addEventListener("click", async event => {
  const star = event.target.closest("[data-star]");
  if (star) {
    if (!currentUser) { openAuth(); toast("Sign in to star repositories."); return; }
    const id = star.dataset.star;
    const exists = starredIds.has(id);
    const result = exists
      ? await supabaseClient.from("repository_stars").delete().eq("repository_id", id).eq("user_id", currentUser.id)
      : await supabaseClient.from("repository_stars").insert({ repository_id: id, user_id: currentUser.id });
    if (result.error) { toast(result.error.message); return; }
    if (exists) starredIds.delete(id); else starredIds.add(id);
    renderRepos($("#repo-search").value);
  }
  const link = event.target.closest("[data-repo]");
  if (link) {
    event.preventDefault();
    const repo = repos.find(item => item.id === link.dataset.repo);
    if (repo) toast(repo.name + " · default branch: main. File browsing is coming next.");
  }
});
function openRepoModal() {
  if (!currentUser) { openAuth(); toast("Sign in before creating a repository."); return; }
  $("#modal-backdrop").classList.remove("hidden");
  $("#repo-name").focus();
}
function closeRepoModal() {
  $("#modal-backdrop").classList.add("hidden");
  $("#repo-form").reset();
}
$("#new-repo").addEventListener("click", openRepoModal);
$("#close-modal").addEventListener("click", closeRepoModal);
$("#cancel-modal").addEventListener("click", closeRepoModal);
$("#modal-backdrop").addEventListener("click", event => { if (event.target.id === "modal-backdrop") closeRepoModal(); });
$("#repo-form").addEventListener("submit", async event => {
  event.preventDefault();
  if (!currentUser) { closeRepoModal(); openAuth(); return; }
  const name = $("#repo-name").value.trim();
  const description = $("#repo-description").value.trim();
  const visibility = $("#repo-visibility").value.toLowerCase();
  const button = event.submitter;
  button.disabled = true;
  const { data, error } = await supabaseClient.from("repositories").insert({
    owner_id: currentUser.id, name, description, visibility, default_branch: "main"
  }).select("id").single();
  button.disabled = false;
  if (error) { toast(error.code === "23505" ? "You already have a repository with that name." : error.message); return; }
  closeRepoModal();
  activeLanguage = "All languages";
  $("#language-filter").innerHTML = 'All languages <span>⌄</span>';
  $("#repo-search").value = "";
  await loadRepositories();
  showView("repositories", "Repositories");
  toast("Repository saved to Supabase.");
});

$("#auth-button").addEventListener("click", async () => {
  if (currentUser) {
    const { error } = await supabaseClient.auth.signOut();
    if (error) { toast(error.message); return; }
    currentUser = null;
    updateAuthUI();
    await loadRepositories();
    toast("Signed out.");
  } else openAuth();
});
$("#auth-close").addEventListener("click", closeAuth);
$("#auth-backdrop").addEventListener("click", event => { if (event.target.id === "auth-backdrop") closeAuth(); });
$("#auth-mode").addEventListener("click", () => setAuthMode(authMode === "signin" ? "signup" : "signin"));
$("#auth-form").addEventListener("submit", handleAuth);
$("#mobile-menu").addEventListener("click", () => $("#sidebar").classList.toggle("open"));
document.addEventListener("keydown", event => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") { event.preventDefault(); $("#global-search").focus(); }
  if (event.key === "Escape") { closeRepoModal(); closeAuth(); $("#sidebar").classList.remove("open"); }
});
supabaseClient.auth.onAuthStateChange((_event, session) => {
  currentUser = session?.user || null;
  updateAuthUI();
  loadRepositories();
});
syncAuth();
