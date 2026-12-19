const SUPABASE_URL = "https://txabbzuocgukuazwxefv.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_axqMDJNtDaKgkZNssRifkw__4R9yWIk";
const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
let currentUser = null;
let authMode = "signin";
const $ = (selector) => document.querySelector(selector);
const on = (selector, event, handler) => { const node = $(selector); if (node) node.addEventListener(event, handler); };
function toast(message) {
  const node = $("#toast"); if (!node) return;
  node.textContent = message; node.classList.add("show");
  clearTimeout(toast.timer); toast.timer = setTimeout(() => node.classList.remove("show"), 3000);
}
function updateAuthUI() {
  const button = $("#auth-button");
  if (button) button.textContent = currentUser ? "Sign out" : "Sign in";
  const label = currentUser?.email?.split("@")[0] || "N";
  document.querySelectorAll(".top-avatar,.commit-avatar").forEach(node => node.textContent = label.slice(0,1).toUpperCase());
}
function openAuth() { $("#auth-backdrop")?.classList.remove("hidden"); }
function closeAuth() { $("#auth-backdrop")?.classList.add("hidden"); }
function setAuthMode(mode) {
  authMode = mode;
  const signup = mode === "signup";
  if ($("#auth-title")) $("#auth-title").textContent = signup ? "Create your account" : "Sign in to GitHub Workspace";
  if ($("#auth-description")) $("#auth-description").textContent = signup ? "Create an account to save and manage your repositories." : "Sign in to access your repositories across devices.";
  if ($("#auth-submit")) $("#auth-submit").textContent = signup ? "Create account" : "Sign in";
  if ($("#auth-mode")) $("#auth-mode").textContent = signup ? "I already have an account" : "Create account";
  if ($("#auth-password")) $("#auth-password").autocomplete = signup ? "new-password" : "current-password";
}
async function refreshSession() {
  const { data } = await supabaseClient.auth.getSession();
  currentUser = data.session?.user || null; updateAuthUI();
}
async function handleAuth(event) {
  event.preventDefault();
  const email = $("#auth-email").value.trim();
  const password = $("#auth-password").value;
  const button = $("#auth-submit"); button.disabled = true;
  try {
    if (authMode === "signup") {
      const { data, error } = await supabaseClient.auth.signUp({ email, password });
      if (error) throw error;
      if (data.session) { currentUser = data.user; updateAuthUI(); closeAuth(); toast("Account created."); }
      else { toast("Check your email to confirm your account, then sign in."); setAuthMode("signin"); }
    } else {
      const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
      if (error) throw error;
      currentUser = data.user; updateAuthUI(); closeAuth(); toast("Signed in successfully.");
    }
  } catch (error) { toast(error.message || "Authentication failed."); }
  finally { button.disabled = false; }
}
function showView(view) {
  const overview = $("#view-overview"), placeholder = $("#view-placeholder");
  const isOverview = view === "overview";
  overview?.classList.toggle("hidden", !isOverview);
  placeholder?.classList.toggle("hidden", isOverview);
  document.querySelectorAll(".nav-item").forEach(item => item.classList.toggle("active", item.dataset.view === view));
  if (!isOverview) {
    const item = document.querySelector('[data-view="' + view + '"]');
    const label = item?.textContent.trim() || view;
    if ($("#placeholder-title")) $("#placeholder-title").textContent = label;
    if ($("#placeholder-description")) $("#placeholder-description").textContent = label + " will be added in a later feature phase. The repository design is being completed first.";
  }
}
document.querySelectorAll(".nav-item").forEach(item => item.addEventListener("click", event => {
  event.preventDefault(); showView(item.dataset.view);
}));
on("#back-overview","click",() => showView("overview"));
on("#auth-button","click",async () => {
  if (!currentUser) { openAuth(); return; }
  const { error } = await supabaseClient.auth.signOut();
  if (error) { toast(error.message); return; }
  currentUser = null; updateAuthUI(); toast("Signed out.");
});
on("#auth-close","click",closeAuth);
on("#auth-backdrop","click",event => { if (event.target.id === "auth-backdrop") closeAuth(); });
on("#auth-mode","click",() => setAuthMode(authMode === "signin" ? "signup" : "signin"));
on("#auth-form","submit",handleAuth);
function openRepoModal() {
  if (!currentUser) { openAuth(); toast("Sign in before creating a repository."); return; }
  $("#modal-backdrop")?.classList.remove("hidden");
}
function closeRepoModal() { $("#modal-backdrop")?.classList.add("hidden"); $("#repo-form")?.reset(); }
on("#new-repo","click",openRepoModal);
on("#close-modal","click",closeRepoModal);
on("#cancel-modal","click",closeRepoModal);
on("#modal-backdrop","click",event => { if (event.target.id === "modal-backdrop") closeRepoModal(); });
on("#repo-form","submit",async event => {
  event.preventDefault();
  if (!currentUser) { closeRepoModal(); openAuth(); return; }
  const button = event.submitter; button.disabled = true;
  const { error } = await supabaseClient.from("repositories").insert({
    owner_id: currentUser.id,
    name: $("#repo-name").value.trim(),
    description: $("#repo-description").value.trim(),
    visibility: $("#repo-visibility").value.toLowerCase(),
    default_branch: "main"
  });
  button.disabled = false;
  if (error) { toast(error.code === "23505" ? "A repository with that name already exists." : error.message); return; }
  closeRepoModal(); toast("Repository created and saved to Supabase.");
});
on("#global-search","keydown",event => {
  if (event.key === "Enter") toast("Repository search will be connected in the next feature phase.");
});
on("#mobile-menu","click",() => toast("Navigation menu"));
on("#view-all-repos","click",() => toast("Repository file navigation is coming in the next phase."));
on("#language-filter","click",() => toast("Language filters will be connected in a later phase."));
document.addEventListener("keydown",event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") { event.preventDefault(); $("#global-search")?.focus(); }
  if (event.key === "Escape") { closeAuth(); closeRepoModal(); }
});
supabaseClient.auth.onAuthStateChange((_event,session) => { currentUser = session?.user || null; updateAuthUI(); });
refreshSession();
