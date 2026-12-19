const initialRepos = [
  {name:"Github",description:"A GitHub-inspired workspace built with a clean interface.",language:"JavaScript",color:"js",visibility:"Public",updated:"2 hours ago",stars:0},
  {name:"portfolio-site",description:"Personal portfolio and experiments on the web.",language:"TypeScript",color:"ts",visibility:"Public",updated:"Yesterday",stars:24},
  {name:"dashboard-ui",description:"A responsive dashboard component library.",language:"CSS",color:"css",visibility:"Private",updated:"2 days ago",stars:18},
  {name:"api-starter",description:"A lightweight API starter for side projects.",language:"JavaScript",color:"js",visibility:"Public",updated:"4 days ago",stars:31},
  {name:"python-labs",description:"Small Python tools, scripts, and learning projects.",language:"Python",color:"python",visibility:"Private",updated:"1 week ago",stars:12},
  {name:"landing-page",description:"A minimal landing page template.",language:"HTML",color:"html",visibility:"Public",updated:"2 weeks ago",stars:43}
];
let repos = [...initialRepos];
const $ = (selector) => document.querySelector(selector);
const repoList = $("#repo-list");
function renderRepos(query = "") {
  const filtered = repos.filter(repo => (repo.name + " " + repo.description + " " + repo.language).toLowerCase().includes(query.toLowerCase()));
  repoList.innerHTML = filtered.length ? filtered.map((repo,index) => `
    <article class="repo-row">
      <div class="repo-icon">▤</div>
      <div class="repo-info">
        <div class="repo-name-line"><a class="repo-name" href="#" data-repo="${escapeHtml(repo.name)}">${escapeHtml(repo.name)}</a><span class="visibility">${repo.visibility}</span></div>
        <p class="repo-description">${escapeHtml(repo.description || "No description provided.")}</p>
        <div class="repo-meta"><span><i class="language-dot ${repo.color}"></i>${repo.language || "Other"}</span><span>☆ ${repo.stars}</span><span>Updated ${repo.updated}</span></div>
      </div>
      <button class="repo-star ${repo.starred ? "starred" : ""}" data-star="${escapeHtml(repo.name)}" aria-label="Star ${escapeHtml(repo.name)}">${repo.starred ? "★ Starred" : "☆ Star"}</button>
    </article>`).join("") : '<div class="empty-state">No repositories match your search.</div>';
  $("#stat-repos").textContent = repos.length;
  $("#repo-count").textContent = repos.length;
}
function escapeHtml(value) { return String(value).replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[char])); }
function toast(message) {
  const node = $("#toast"); node.textContent = message; node.classList.add("show");
  clearTimeout(toast.timer); toast.timer = setTimeout(() => node.classList.remove("show"), 2600);
}
function showView(view, label) {
  $("#view-overview").classList.toggle("hidden", view !== "overview");
  $("#view-placeholder").classList.toggle("hidden", view === "overview");
  $("#breadcrumb-current").textContent = label;
  document.querySelectorAll(".nav-item").forEach(item => item.classList.toggle("active", item.dataset.view === view));
  if (view !== "overview") {
    $("#placeholder-title").textContent = label;
    $("#placeholder-description").textContent = label + " will become a fully connected part of your workspace. The current build is focused on the dashboard and repository experience.";
  }
  $("#sidebar").classList.remove("open");
}
document.querySelectorAll(".nav-item").forEach(item => item.addEventListener("click", event => {
  event.preventDefault(); showView(item.dataset.view, item.textContent.trim().replace(/\s+\d+$/, ""));
}));
$("#view-all-repos").addEventListener("click", () => showView("repositories","Repositories"));
$("#view-all-mobile").addEventListener("click", () => showView("repositories","Repositories"));
$("#back-overview").addEventListener("click", () => showView("overview","Overview"));
$("#activity-link").addEventListener("click", () => { showView("overview","Overview"); toast("You're viewing the latest workspace activity."); });
$("#learn-more").addEventListener("click", () => toast("More workspace tools are coming soon."));
$("#profile-button").addEventListener("click", () => toast("Signed in as niklas-h1y · Demo profile"));
$("#repo-search").addEventListener("input", event => renderRepos(event.target.value));
$("#global-search").addEventListener("keydown", event => { if(event.key === "Enter"){ $("#repo-search").value = event.target.value; renderRepos(event.target.value); showView("overview","Overview"); } });
$("#language-filter").addEventListener("click", () => {
  const current = $("#language-filter").dataset.filter || "All languages";
  const choices = ["All languages","JavaScript","TypeScript","CSS","HTML","Python"];
  const next = choices[(choices.indexOf(current)+1)%choices.length];
  $("#language-filter").dataset.filter = next; $("#language-filter").innerHTML = next + ' <span>⌄</span>';
  renderRepos(next === "All languages" ? $("#repo-search").value : next);
});
repoList.addEventListener("click", event => {
  const star = event.target.closest("[data-star]");
  if (star) {
    const repo = repos.find(item => item.name === star.dataset.star);
    if(repo){ repo.starred = !repo.starred; repo.stars += repo.starred ? 1 : -1; renderRepos($("#repo-search").value); toast(repo.starred ? "Repository starred." : "Star removed."); }
  }
  const link = event.target.closest("[data-repo]");
  if(link){ event.preventDefault(); toast("Repository view for " + link.dataset.repo + " is next on the roadmap."); }
});
function openModal(){ $("#modal-backdrop").classList.remove("hidden"); $("#repo-name").focus(); }
function closeModal(){ $("#modal-backdrop").classList.add("hidden"); $("#repo-form").reset(); }
$("#new-repo").addEventListener("click",openModal);
$("#close-modal").addEventListener("click",closeModal);
$("#cancel-modal").addEventListener("click",closeModal);
$("#modal-backdrop").addEventListener("click",event=>{if(event.target.id==="modal-backdrop")closeModal();});
$("#repo-form").addEventListener("submit",event=>{
  event.preventDefault();
  const name=$("#repo-name").value.trim();
  if(repos.some(repo=>repo.name.toLowerCase()===name.toLowerCase())){toast("A repository with that name already exists.");return;}
  repos.unshift({name,description:$("#repo-description").value.trim(),language:"Other",color:"",visibility:$("#repo-visibility").value,updated:"just now",stars:0});
  $("#repo-search").value=""; $("#language-filter").dataset.filter="All languages"; $("#language-filter").innerHTML='All languages <span>⌄</span>';
  renderRepos(); closeModal(); showView("overview","Overview"); toast("Repository added in demo mode.");
});
$("#mobile-menu").addEventListener("click",()=>$("#sidebar").classList.toggle("open"));
document.addEventListener("keydown",event=>{
  if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==="k"){event.preventDefault();$("#global-search").focus();}
  if(event.key==="Escape"){closeModal();$("#sidebar").classList.remove("open");}
});
renderRepos();