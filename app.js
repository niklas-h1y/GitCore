const SUPABASE_URL="https://txabbzuocgukuazwxefv.supabase.co";
const SUPABASE_PUBLISHABLE_KEY="sb_publishable_axqMDJNtDaKgkZNssRifkw__4R9yWIk";
const db=window.supabase.createClient(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY);
const $=s=>document.querySelector(s);
const on=(s,e,fn)=>$(s)?.addEventListener(e,fn);
let user=null,profile=null,profileOwnerId=null,viewingProfileUsername=null,repositories=[],starredIds=new Set(),authMode="signin",appReady=false,currentRepository=null,currentRepositoryPath="",editingRepositoryFile=false,currentIssueState="open",currentIssue=null,currentRepositoryBranch="main",repoDetailsPagesConfig={enabled:false,branch:null,folder:""};
const fallbackUsername=new URLSearchParams(location.search).get("user")||"niklas-s2013";
function escapeHtml(value=""){return String(value).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
async function functionErrorMessage(error,fallback="Request failed."){
 if(error?.context&&typeof error.context.json==="function"){
  try{const body=await error.context.clone().json();if(body?.github_status)return (body.error||"GitHub storage access failed.")+" (GitHub "+body.github_status+": "+(body.github_message||"No details")+") "+(body.hint||"");if(body?.error)return body.error;}catch{}
 }
 return error?.message||fallback;
}
function toast(message){const el=$("#toast");if(!el)return;el.textContent=message;el.classList.add("show");clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.classList.remove("show"),3200);}
function initials(name){return (name||"N").trim().split(/\s+/).slice(0,2).map(x=>x[0]||"").join("").toUpperCase()||"N";}
function openModal(id){$("#"+id)?.classList.remove("hidden");}
function closeModal(id){$("#"+id)?.classList.add("hidden");}
document.querySelectorAll("[data-close]").forEach(b=>b.addEventListener("click",()=>closeModal(b.dataset.close)));
document.querySelectorAll(".modal-backdrop").forEach(m=>m.addEventListener("click",e=>{if(e.target===m)closeModal(m.id);}));
function setAvatar(node,src,label){if(!node)return;node.innerHTML=src?'<img src="'+escapeHtml(src)+'" alt="Profile avatar">':escapeHtml(initials(label));}
function updateAuthUI(){const button=$("#auth-button");if(button)button.textContent=user?"Sign out":"Sign in";setAvatar($("#top-avatar"),profile?.avatar_url,profile?.display_name||profile?.username||user?.email||"N");}
function profileFallback(){return {username:user?.email?.split("@")[0]?.toLowerCase().replace(/[^a-z0-9-]/g,"").slice(0,39)||fallbackUsername,display_name:"",avatar_url:"",bio:"",location:"",website:""};}
async function ensureProfile(){
 if(!user)return null;
 const {data,error}=await db.functions.invoke("github-storage",{body:{action:"get_profile"}});
 if(error||data?.error)throw new Error(data?.error||await functionErrorMessage(error,"Could not load workspace profile."));
 profileOwnerId=data.profile.id;return data.profile;
}
async function profileImageToPngBase64(file){if(file.size>8*1024*1024)throw new Error("Choose an image smaller than 8 MB.");const image=new Image(),url=URL.createObjectURL(file);try{await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(new Error("Could not read this image."));image.src=url;});const scale=Math.min(1,256/Math.max(image.naturalWidth,image.naturalHeight)),canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));canvas.getContext("2d").drawImage(image,0,0,canvas.width,canvas.height);const data=canvas.toDataURL("image/png").split(",")[1];if(data.length>350000)throw new Error("Image is too detailed. Choose a smaller image.");return data;}finally{URL.revokeObjectURL(url);}}
const ACHIEVEMENTS = {
 first_repo: { title: "First Seed", color: "#2ea043", desc: "Created your first repository", icon: "✦" },
 pages_live: { title: "Web Publisher", color: "#1f6feb", desc: "Published a GitCore Pages site", icon: "◈" },
 action_hero: { title: "Automator", color: "#a371f7", desc: "Completed a GitCore Action run", icon: "⚙" },
 clean_scan: { title: "Verified Safe", color: "#d29922", desc: "Passed ClamAV security check", icon: "✓" }
};
function renderAchievements(unlocked={}) {
 const icons=$("#achievement-icons"),list=$("#achievement-list");if(!icons||!list)return;
 const entries=Object.entries(ACHIEVEMENTS);
 icons.innerHTML=entries.map(([key,item])=>'<span class="achievement-icon '+(unlocked[key]?'unlocked':'locked')+'" title="'+escapeHtml(item.title)+'" style="--achievement-color:'+item.color+'">'+item.icon+'</span>').join("");
 list.innerHTML=entries.map(([key,item])=>'<div class="achievement-row '+(unlocked[key]?'unlocked':'locked')+'"><span class="achievement-row-icon" style="color:'+item.color+'">'+item.icon+'</span><span><strong>'+escapeHtml(item.title)+'</strong><small>'+escapeHtml(item.desc)+'</small></span><span class="achievement-earned">'+(unlocked[key]?'Earned':'Locked')+'</span></div>').join("");
}

function renderProfile(){
 const p=profile||profileFallback(),name=p.display_name||p.username||fallbackUsername;
 $("#global-username").textContent=$("#profile-view")?.classList.contains("hidden")?"Dashboard":(p.username||fallbackUsername);
 $("#profile-display-name").textContent=name;
 $("#profile-username").textContent=p.username||fallbackUsername;
 $("#profile-bio").textContent=p.bio||"";
 $("#profile-bio").classList.toggle("hidden",!p.bio);
 setAvatar($("#profile-avatar"),p.avatar_url,name);updateAuthUI();
 const details=[];
 if(p.location)details.push('<span>⌖ &nbsp;'+escapeHtml(p.location)+'</span>');
 if(p.website)details.push('<a href="'+escapeHtml(p.website)+'" target="_blank" rel="noopener noreferrer">↗ &nbsp;'+escapeHtml(p.website.replace(/^https?:\/\//,""))+'</a>');
 $("#profile-details").innerHTML=details.join("");
 renderAchievements(p.achievements||{});
 $("#repo-owner").value=p.username||fallbackUsername;
 $("#edit-profile")?.classList.toggle("hidden",!user||profileOwnerId!==user.id);
 $("#edit-display-name").value=p.display_name||"";
 $("#edit-username").value=p.username||"";
 $("#edit-bio").value=p.bio||"";
 $("#edit-location").value=p.location||"";
 $("#edit-website").value=p.website||"";
 $("#edit-avatar-url").value=p.avatar_url||"";
}
function timeAgo(date){const seconds=Math.max(0,Math.floor((Date.now()-new Date(date).getTime())/1000));if(seconds<60)return "Updated just now";if(seconds<3600)return "Updated "+Math.floor(seconds/60)+" minutes ago";if(seconds<86400)return "Updated "+Math.floor(seconds/3600)+" hours ago";if(seconds<2592000)return "Updated "+Math.floor(seconds/86400)+" days ago";return "Updated "+Math.floor(seconds/2592000)+" months ago";}
function languageColor(language){const map={JavaScript:"#f1e05a",TypeScript:"#3178c6",HTML:"#e34c26",CSS:"#563d7c",Python:"#3572A5",Java:"#b07219",Rust:"#dea584",Go:"#00ADD8",Ruby:"#701516",C:"#555555"};return map[language]||"#8b949e";}
function populateLanguages(){
 const select=$("#language-filter"),selected=select.value;
 const langs=[...new Set(repositories.map(r=>r.language).filter(Boolean))].sort();
 select.innerHTML='<option value="all">Language</option>'+langs.map(l=>'<option value="'+escapeHtml(l)+'">'+escapeHtml(l)+'</option>').join("");
 if(langs.includes(selected))select.value=selected;
}
function renderRepositories(){
 const query=$("#repo-search").value.trim().toLowerCase(),type=$("#type-filter").value,language=$("#language-filter").value,sort=$("#sort-filter").value;
 let rows=repositories.filter(r=>(!query||r.name.toLowerCase().includes(query)||(r.description||"").toLowerCase().includes(query))&&(type==="all"||r.visibility===type)&&(language==="all"||r.language===language));
 rows.sort((a,b)=>sort==="name"?a.name.localeCompare(b.name):sort==="created"?new Date(b.created_at)-new Date(a.created_at):new Date(b.updated_at)-new Date(a.updated_at));
 $("#repo-count").textContent=repositories.length;
 const atRepoLimit=repositories.length>=10;
 const createButton=$("#new-repo");if(createButton){createButton.disabled=atRepoLimit;createButton.title=atRepoLimit?"10 repository maximum reached":"";}
 const repositoryOwner=profile?.username||fallbackUsername;
 $("#repository-list").innerHTML=rows.map(r=>'<article class="repository-item"><div><a class="repository-name" href="#repo/'+encodeURIComponent(repositoryOwner)+'/'+encodeURIComponent(r.name)+'">'+escapeHtml(r.name)+'</a><span class="visibility-badge">'+(r.visibility==="private"?"Private":"Public")+'</span>'+(r.description?'<p class="repository-description">'+escapeHtml(r.description)+'</p>':'')+'<div class="repository-meta">'+(r.language?'<span><i class="language-dot" style="background:'+languageColor(r.language)+'"></i>'+escapeHtml(r.language)+'</span>':'')+'<span>'+timeAgo(r.updated_at)+'</span></div></div><button class="repo-star-button" data-star="'+r.id+'">'+(starredIds.has(r.id)?"★ Starred":"☆ Star")+'</button></article>').join("");
 $("#empty-state").classList.toggle("hidden",rows.length!==0);
 $("#repository-list").classList.toggle("hidden",rows.length===0);
 document.querySelectorAll("[data-star]").forEach(btn=>btn.addEventListener("click",()=>toggleStar(btn.dataset.star)));
}
async function loadRepositories(){
 $("#repository-list").innerHTML='<div class="repo-loading">Loading repositories...</div>';
 const {data,error}=await db.functions.invoke("github-storage",{body:{action:"list_repositories",username:profile?.username||fallbackUsername}});
 if(error||data?.error){repositories=[];$("#repository-list").innerHTML='<div class="repo-loading">Could not load repositories: '+escapeHtml(data?.error||await functionErrorMessage(error,"Unknown error"))+'</div>';return;}
 profileOwnerId=data.owner_id||profileOwnerId;repositories=data.repositories||[];
 starredIds=new Set(repositories.filter(r=>r.starred).map(r=>r.id));
 populateLanguages();renderRepositories();renderDashboard();
}
async function loadPage(){
 appReady=false;
 try{
  if(user){profile=await ensureProfile();profileOwnerId=user.id;}
  else {
   const {data,error}=await db.functions.invoke("github-storage",{body:{action:"get_profile",username:fallbackUsername}});
   if(error||data?.error)throw new Error(data?.error||await functionErrorMessage(error,"Profile not found."));
   profile=data.profile;profileOwnerId=profile.id;
  }
  renderProfile();await loadRepositories();appReady=true;routeFromHash();
 }catch(error){appReady=true;toast(error.message||"Unable to load profile.");if(/^#repo\//.test(location.hash)){const message=$("#repo-page-description");if(message)message.textContent="Could not load your profile: "+(error.message||"Unknown error");}}
}
async function toggleStar(id){
 if(!user){openModal("auth-modal");toast("Sign in to star repositories.");return;}
 const {data,error}=await db.functions.invoke("github-storage",{body:{action:"toggle_star",repository_id:id}});
 if(error||data?.error){toast(data?.error||await functionErrorMessage(error,"Could not update star."));return;}
 if(data.starred)starredIds.add(id);else starredIds.delete(id);
 const repo=repositories.find(r=>r.id===id);if(repo){repo.starred=!!data.starred;repo.stars_count=data.stars_count;}
 renderRepositories();
}
function setAuthMode(mode){authMode=mode;const signup=mode==="signup";$("#auth-title").textContent=signup?"Create your account":"Sign in to GitCore";$("#auth-description").textContent=signup?"Choose a username and create your account.":"Sign in to manage your profile and repositories.";$("#auth-submit").textContent=signup?"Create account":"Sign in";$("#auth-mode").textContent=signup?"I already have an account":"Create account";$("#auth-password").autocomplete=signup?"new-password":"current-password";$("#auth-username-field")?.classList.toggle("hidden",!signup);$("#auth-username")?.toggleAttribute("required",signup);}
on("#auth-button","click",async()=>{
 if(!user){openModal("auth-modal");return;}
 const {error}=await db.auth.signOut();if(error){toast(error.message);return;}user=null;profile=null;profileOwnerId=null;repositories=[];renderProfile();await loadRepositories();updateAuthUI();toast("Signed out.");
});
on("#auth-mode","click",()=>setAuthMode(authMode==="signin"?"signup":"signin"));
on("#auth-form","submit",async e=>{
 e.preventDefault();const button=$("#auth-submit");button.disabled=true;
 try{
  const email=$("#auth-email").value.trim(),password=$("#auth-password").value;
  const username=$("#auth-username")?.value.trim();
  if(authMode==="signup"&&!/^[A-Za-z0-9-]{3,39}$/.test(username||""))throw new Error("Choose a username with 3–39 letters, numbers, or hyphens.");
  const result=authMode==="signup"?await db.auth.signUp({email,password,options:{data:{username}}}):await db.auth.signInWithPassword({email,password});
  if(result.error)throw result.error;
  if(authMode==="signup"&&!result.data.session){toast("Check your email to confirm your account, then sign in.");setAuthMode("signin");}
  else{user=result.data.user;closeModal("auth-modal");await loadPage();toast(authMode==="signup"?"Account created.":"Signed in.");}
 }catch(error){toast(error.message||"Authentication failed.");}
 finally{button.disabled=false;}
});
on("#new-repo","click",()=>{if(!user){openModal("auth-modal");toast("Sign in to create a repository.");return;}if(repositories.length>=10){toast("Repository limit reached: 10 repositories per account.");return;}$("#repo-owner").value=profile?.username||fallbackUsername;openModal("repo-modal");});
on("#empty-new-repo","click",()=>$("#new-repo").click());
on("#global-create","click",()=>$("#new-repo").click());
on("#repo-form","submit",async e=>{
 e.preventDefault();if(!user){toast("Sign in first.");return;}
 const button=$("#create-repo-submit");button.disabled=true;
 if(repositories.length>=10){button.disabled=false;toast("Repository limit reached: 10 repositories per account.");return;}
 const repoName=$("#repo-name").value.trim();
 if(!/^[A-Za-z0-9._-]{1,100}$/.test(repoName)||repoName==="."||repoName===".."){button.disabled=false;toast("Use only letters, numbers, dots, underscores, and hyphens in repository names.");return;}
 const payload={name:repoName,description:$("#repo-description").value.trim(),visibility:document.querySelector('input[name="visibility"]:checked').value};
 const {data,error}=await db.functions.invoke("github-storage",{body:{action:"create_repository",...payload}});
 button.disabled=false;
 if(error||data?.error){toast(data?.error||await functionErrorMessage(error,"Could not create repository."));return;}
 closeModal("repo-modal");$("#repo-form").reset();await loadRepositories();toast("Repository created as "+payload.visibility+".");
});
on("#repo-edit-pages-enabled","change",e=>{const field=$("#repo-edit-pages-url");if(!field||!currentRepository)return;if(e.target.checked){const owner=profile?.username||fallbackUsername;field.value="";}else if(!repoDetailsPagesConfig.enabled){field.value="";}else{field.value="";}});
on("#repo-about-edit-details","click",()=>$("#repo-edit-details")?.click());
on("#repo-edit-details","click",async()=>{if(!currentRepository||!user||user.id!==currentRepository.owner_id){toast("Only the repository owner can edit repository details.");return;}$("#repo-edit-description").value=currentRepository.description||"";$("#repo-edit-pages-url").value="";$("#repo-edit-pages-enabled").checked=false;const {data,error}=await db.functions.invoke("github-storage",{body:{action:"get_pages_status",repository_id:currentRepository.id}});if(error||data?.error){toast(data?.error||"Could not load GitCore Pages settings.");return;}repoDetailsPagesConfig={enabled:!!data.enabled,branch:data.branch||currentRepository.default_branch||"main",folder:data.folder||""};$("#repo-edit-pages-enabled").checked=repoDetailsPagesConfig.enabled;$("#repo-edit-pages-enabled").disabled=currentRepository.visibility!=="public";$("#repo-edit-pages-url").value=data.url||"";openModal("repo-details-modal");});
on("#repo-details-form","submit",async e=>{
 e.preventDefault();if(!currentRepository||!user||user.id!==currentRepository.owner_id)return;
 const button=$("#repo-details-save");button.disabled=true;
 const {data,error}=await db.functions.invoke("github-storage",{body:{action:"update_repository",repository_id:currentRepository.id,description:$("#repo-edit-description").value.trim()}});
 if(error||data?.error){button.disabled=false;toast(data?.error||await functionErrorMessage(error,"Could not update repository details."));return;}
 currentRepository=data.repository;
 const shouldEnable=$("#repo-edit-pages-enabled").checked;
 let pagesQueued=false;
 if(currentRepository.visibility==="public"&&shouldEnable){const result=await db.functions.invoke("github-storage",{body:{action:"publish_pages",repository_id:currentRepository.id,branch:repoDetailsPagesConfig.branch||currentRepository.default_branch||"main",folder:repoDetailsPagesConfig.folder||""}});if(result.error||result.data?.error){button.disabled=false;toast(result.data?.error||await functionErrorMessage(result.error,"Could not publish GitCore Pages. Add an index.html file and try again."));return;}repoDetailsPagesConfig.enabled=true;pagesQueued=true;$("#repo-edit-pages-url").value=result.data.url||"";}
 else if(currentRepository.visibility==="public"&&repoDetailsPagesConfig.enabled){const result=await db.functions.invoke("github-storage",{body:{action:"unpublish_pages",repository_id:currentRepository.id}});if(result.error||result.data?.error){button.disabled=false;toast(result.data?.error||"Could not unpublish GitCore Pages.");return;}repoDetailsPagesConfig.enabled=false;pagesQueued=true;$("#repo-edit-pages-url").value="";}
 const index=repositories.findIndex(repo=>repo.id===currentRepository.id);if(index>=0)repositories[index]={...repositories[index],...currentRepository};
 $("#repo-page-description").textContent=currentRepository.description||"";
 $("#repo-about-description").textContent=currentRepository.description||"No description provided.";
 $("#repo-about-updated").textContent=formatRepoDate(currentRepository.updated_at);
 await refreshRepositoryAboutPages(currentRepository);
 button.disabled=false;closeModal("repo-details-modal");renderRepositories();renderDashboard();if($("#repo-pages-view")&&!$("#repo-pages-view").classList.contains("hidden"))loadRepositoryPages(currentRepository);toast(pagesQueued?"Website files queued for private ClamAV scanning. The site changes only after the scan succeeds.":"Repository details saved.");
});
on("#edit-profile","click",()=>{if(!user){openModal("auth-modal");toast("Sign in to edit your profile.");return;}openModal("profile-modal");});
on("#profile-form","submit",async e=>{
 e.preventDefault();if(!user)return;
 const button=$("#save-profile");button.disabled=true;
 let avatar_png_base64=null;const avatarFile=$("#edit-avatar-file")?.files?.[0];if(avatarFile){try{avatar_png_base64=await profileImageToPngBase64(avatarFile);}catch(error){button.disabled=false;toast(error.message||"Could not process profile image.");return;}}
 const payload={username:profile.username,display_name:$("#edit-display-name").value.trim(),bio:$("#edit-bio").value.trim(),location:$("#edit-location").value.trim(),website:$("#edit-website").value.trim(),avatar_url:$("#edit-avatar-url").value.trim(),...(avatar_png_base64?{avatar_png_base64}:{})};
 const {data,error}=await db.functions.invoke("github-storage",{body:{action:"update_profile",...payload}});
 button.disabled=false;
 if(error||data?.error){toast(data?.error||await functionErrorMessage(error,"Could not update profile."));return;}
 profile=data.profile;renderProfile();closeModal("profile-modal");toast("Profile updated.");
});
["#repo-search","#type-filter","#language-filter","#sort-filter"].forEach(s=>on(s,"input",renderRepositories));
document.querySelectorAll(".profile-tab").forEach(tab=>tab.addEventListener("click",e=>{
 e.preventDefault();document.querySelectorAll(".profile-tab").forEach(t=>t.classList.toggle("active",t===tab));
 const isRepos=tab.dataset.tab==="repositories";$("#repositories-view").classList.toggle("hidden",!isRepos);$("#profile-placeholder").classList.toggle("hidden",isRepos);$("#placeholder-heading").textContent=tab.querySelector("span").textContent;
}));
on("#mobile-menu","click",()=>document.querySelector(".dashboard-sidebar")?.classList.toggle("sidebar-collapsed"));
on("#global-search","keydown",e=>{if(e.key==="Enter"){const q=e.target.value.toLowerCase();$("#repo-search").value=q;renderRepositories();$("#repo-search").focus();}});
on("#status-button","click",()=>toast("Status messages are not supported yet. Use Edit profile to change your name, bio, location, website, or picture."));
document.addEventListener("keydown",e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k"){e.preventDefault();$("#global-search").focus();}if(e.key==="Escape")document.querySelectorAll(".modal-backdrop").forEach(m=>m.classList.add("hidden"));});
db.auth.onAuthStateChange((_event,session)=>{if(_event==="INITIAL_SESSION")return;const next=session?.user||null;if(next?.id!==user?.id){user=next;loadPage();}else updateAuthUI();});
(async()=>{const {data}=await db.auth.getSession();user=data.session?.user||null;await loadPage();})();

function renderDashboard(){
 const list=$("#dashboard-repo-list"),recent=$("#recent-repositories");
 if(!list||!recent)return;
 const sorted=[...repositories].sort((a,b)=>new Date(b.updated_at)-new Date(a.updated_at));
 list.innerHTML=sorted.slice(0,8).map(r=>'<a class="dashboard-repo-link" href="#repo/'+encodeURIComponent(profile?.username||fallbackUsername)+'/'+encodeURIComponent(r.name)+'"><span class="dashboard-repo-avatar">'+escapeHtml(initials(profile?.username||fallbackUsername))+'</span><span>' +escapeHtml(profile?.username||fallbackUsername)+'/'+escapeHtml(r.name)+'</span></a>').join("")||'<div class="sidebar-loading">No repositories yet.</div>';
 recent.innerHTML=sorted.slice(0,4).map(r=>'<article class="recent-repo-card"><a href="#repo/'+encodeURIComponent(profile?.username||fallbackUsername)+'/'+encodeURIComponent(r.name)+'">'+escapeHtml(r.name)+'</a><p>'+escapeHtml(r.description||"No description provided.")+'</p><small>'+(r.visibility==="private"?"🔒 Private":"◉ Public")+(r.language?" · "+escapeHtml(r.language):"")+'</small></article>').join("")||'<div class="recent-repo-card"><p>Create a repository to see it here.</p></div>';
}
function showDashboard(){
 $("#dashboard-view")?.classList.remove("hidden");
 $("#profile-view")?.classList.add("hidden");
 $(".profile-tabs")?.classList.add("hidden");
 $("#global-username").textContent="Dashboard";
}
async function showUserProfile(username){
 const requested=String(username||"").trim();
 if(!/^[A-Za-z0-9-]{3,39}$/.test(requested)){toast("Invalid username in profile URL.");return;}
 const normalized=requested.toLowerCase();
 if(viewingProfileUsername===normalized&&profile?.username?.toLowerCase()===normalized){showProfile();return;}
 viewingProfileUsername=normalized;
 const isOwnProfile=!!user&&profile?.id===user.id&&profile?.username?.toLowerCase()===normalized;
 if(!isOwnProfile){
  const {data,error}=await db.functions.invoke("github-storage",{body:{action:"get_profile",username:requested}});
  if(viewingProfileUsername!==normalized)return;
  if(error||data?.error){showDashboard();toast(data?.error||await functionErrorMessage(error,"Profile not found."));return;}
  profile=data.profile;profileOwnerId=profile.id;
 }
 renderProfile();
 $("#dashboard-view")?.classList.add("hidden");$("#repo-page")?.classList.add("hidden");
 $("#profile-view")?.classList.remove("hidden");$(".profile-tabs")?.classList.remove("hidden");
 $("#global-username").textContent=profile?.username||requested;
 document.querySelectorAll(".profile-tab").forEach(t=>t.classList.toggle("active",t.dataset.tab==="repositories"));
 $("#repositories-view").classList.remove("hidden");$("#profile-placeholder").classList.add("hidden");
 await loadRepositories();
}
function showProfile(){
 $("#dashboard-view")?.classList.add("hidden");
 $("#profile-view")?.classList.remove("hidden");
 $(".profile-tabs")?.classList.remove("hidden");
 $("#global-username").textContent=profile?.username||fallbackUsername;
 document.querySelectorAll(".profile-tab").forEach(t=>t.classList.toggle("active",t.dataset.tab==="repositories"));
 $("#repositories-view").classList.remove("hidden");
 $("#profile-placeholder").classList.add("hidden");
}
on("#top-avatar","click",()=>{if(profile?.username)location.hash="#/"+encodeURIComponent(profile.username);});
on("#sidebar-profile-link","click",e=>{e.preventDefault();if(profile?.username)location.hash="#/"+encodeURIComponent(profile.username);});
on("#gitcore-home","click",e=>{e.preventDefault();showDashboard();});
on("#dashboard-create-repo","click",()=>$("#new-repo").click());
on("#sidebar-new-repo","click",()=>$("#new-repo").click());
on("#dashboard-all-repos","click",e=>{e.preventDefault();showProfile();});
on("#dismiss-pin-tip","click",()=>$("#pin-tip").classList.add("hidden"));
on("#sidebar-repo-search","click",()=>{showProfile();$("#repo-search").focus();});
document.querySelectorAll("[data-dashboard-tab]").forEach(tab=>tab.addEventListener("click",e=>{
 e.preventDefault();document.querySelectorAll("[data-dashboard-tab]").forEach(t=>t.classList.toggle("selected",t===tab));
 $("#dashboard-section-title").textContent=tab.dataset.dashboardTab==="feed"?"Feed":"Pull requests";
 if(tab.dataset.dashboardTab==="feed")$("#dashboard-activity").innerHTML='<div class="dashboard-empty-card"><div class="empty-card-icon">◎</div><h2>Your feed is quiet</h2><p>Activity from repositories and people you follow will appear here.</p></div>';
 else $("#dashboard-activity").innerHTML='<div class="dashboard-empty-card"><div class="empty-card-icon">⑂</div><h2>Your work starts here</h2><p>When you create or participate in pull requests, they will appear here.</p><button id="dashboard-create-repo">Create a repository</button></div>';
 on("#dashboard-create-repo","click",()=>$("#new-repo").click());
}));



function showRepositoryTab(tab){
 document.querySelectorAll("[data-repo-tab]").forEach(link=>link.classList.toggle("active",link.dataset.repoTab===tab));
 $("#repo-code-view").classList.toggle("hidden",tab!=="code");
 $("#repo-issues-view").classList.toggle("hidden",tab!=="issues");
 $("#repo-pulls-placeholder").classList.toggle("hidden",tab!=="pull-requests");
 $("#repo-commits-view").classList.toggle("hidden",tab!=="commits");
 $("#repo-pages-view").classList.toggle("hidden",tab!=="pages");
 $("#repo-actions-view").classList.toggle("hidden",tab!=="actions");
 if(tab==="commits"&&currentRepository)loadRepositoryCommits(currentRepository);
 if(tab==="pages"&&currentRepository)loadRepositoryPages(currentRepository);
 if(tab==="actions"&&currentRepository)loadRepositoryActions(currentRepository);
 if(tab==="issues"&&currentRepository)loadRepositoryIssues(currentRepository);
 if(tab==="pull-requests"&&currentRepository)loadPullRequests(currentRepository);
}
document.querySelectorAll("[data-repo-tab]").forEach(link=>link.addEventListener("click",e=>{e.preventDefault();showRepositoryTab(link.dataset.repoTab);}));

async function loadRepositoryActions(repo){
 const status=$("#actions-run-status"),list=$("#actions-runs-list");if(!status||!list)return;
 status.textContent="Loading workflow runs…";list.innerHTML='<div class="repo-file-loading">Loading workflow runs…</div>';
 const {data,error}=await db.functions.invoke("github-storage",{body:{action:"list_actions_runs",repository_id:repo.id}});
 if(error||data?.error){status.textContent=data?.error||await functionErrorMessage(error,"Could not load Actions.");list.innerHTML='<div class="repo-file-loading">'+escapeHtml(status.textContent)+'</div>';return;}
 const runs=data.runs||[],workflows=data.workflows||[];const hasWorkflowFolder=data.workflow_folder_exists===true;$("#actions-add-workflow-folder")?.classList.toggle("hidden",hasWorkflowFolder||!canEditCurrentRepository());$("#actions-new-workflow-file")?.classList.toggle("hidden",!hasWorkflowFolder||!canEditCurrentRepository());const selector=$("#actions-workflow-select");if(selector){const previous=selector.value;selector.innerHTML=workflows.map(w=>'<option value="'+escapeHtml(w.name)+'">'+escapeHtml(w.name)+'</option>').join("")||'<option value="">No YAML workflows found</option>';if(workflows.some(w=>w.name===previous))selector.value=previous;}const sidebar=$("#actions-workflow-list");if(sidebar)sidebar.innerHTML=workflows.map(w=>'<button class="actions-workflow-filter" type="button" data-workflow-choice="'+escapeHtml(w.name)+'">'+escapeHtml(w.name)+'</button>').join("")||'<span class="actions-empty-workflows">No workflows yet</span>';sidebar?.querySelectorAll("[data-workflow-choice]").forEach(b=>b.addEventListener("click",()=>{if(selector)selector.value=b.dataset.workflowChoice;$("#actions-workflow-select")?.dispatchEvent(new Event("change"));}));status.textContent="Showing "+workflows.length+" workflow(s) and "+runs.length+" recent run(s).";
 $("#actions-run-count").textContent=runs.length+" workflow run"+(runs.length===1?"":"s");
 const render=()=>{
  const q=($("#actions-search")?.value||"").trim().toLowerCase(),filter=$("#actions-status-filter")?.value||"all";
  const filtered=runs.filter(run=>{const state=run.status==="completed"?(run.conclusion||"completed"):run.status||"queued";return(filter==="all"||state===filter)&&(!q||(run.name+" "+run.display_title+" "+run.run_number+" "+state).toLowerCase().includes(q));});
  list.innerHTML=filtered.length?filtered.map(run=>{
   const state=run.status==="completed"?(run.conclusion||"completed"):run.status||"queued",ok=state==="success",bad=state==="failure"||state==="cancelled";
   const artifacts=(run.artifacts||[]).map(item=>'<div class="actions-artifact-row"><span class="actions-artifact-symbol">▧</span><div class="actions-artifact-meta"><strong>'+escapeHtml(item.name)+'</strong><span>'+escapeHtml((Number(item.size_in_bytes||0)/1024).toFixed(1))+' KB · '+(item.expired?"Expired":"Available for download")+'</span></div><button class="actions-download-button" data-artifact-download="'+escapeHtml(String(item.id))+'" data-artifact-name="'+escapeHtml(item.name)+'" '+(item.expired?"disabled":"")+' type="button">↓ Download</button></div>').join("");
   return '<article class="actions-run-card" data-run-card="'+escapeHtml(String(run.id))+'"><div class="actions-run-heading"><span class="actions-run-icon '+(ok?"success":bad?"failure":"pending")+'">'+(ok?"✓":bad?"!":"●")+'</span><div class="actions-run-title"><strong>'+escapeHtml(run.name||"GitCore workflow")+'</strong><span>'+escapeHtml(run.display_title||"Workflow run")+' · #'+escapeHtml(String(run.run_number||run.id))+' · '+escapeHtml(new Date(run.created_at).toLocaleString())+'</span></div><span class="actions-status-pill '+(ok?"success":bad?"failure":"pending")+'">'+escapeHtml(state.replace("_"," "))+'</span></div><div class="actions-run-details"><span>Branch <b>'+escapeHtml(run.head_branch||"main")+'</b></span><span>Event <b>'+escapeHtml(run.event||"workflow_dispatch")+'</b></span><button class="actions-view-steps" type="button" data-run-details="'+escapeHtml(String(run.id))+'">View run</button></div><div class="actions-run-expanded hidden" id="actions-run-expanded-'+escapeHtml(String(run.id))+'"></div>'+(artifacts?'<div class="actions-artifacts"><h3>Artifacts</h3>'+artifacts+'</div>':'<div class="actions-no-artifacts">No artifacts were uploaded for this run.</div>')+'</article>';
  }).join(""):'<div class="repo-file-loading">No workflow runs match this filter.</div>';
  list.querySelectorAll("[data-artifact-download]").forEach(button=>button.addEventListener("click",async()=>{const id=button.dataset.artifactDownload,name=button.dataset.artifactName;button.disabled=true;button.textContent="Preparing…";try{const {data,error}=await db.functions.invoke("github-storage",{body:{action:"download_actions_artifact",repository_id:repo.id,artifact_id:id}});if(error)throw new Error(await functionErrorMessage(error,"Artifact download failed."));if(!(data instanceof Blob))throw new Error(data?.error||"The artifact download did not return a ZIP file.");const url=URL.createObjectURL(data),anchor=document.createElement("a");anchor.href=url;anchor.download=name+".zip";document.body.appendChild(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);button.textContent="Downloaded";}catch(err){toast(err.message||"Artifact download failed.");button.disabled=false;button.textContent="↓ Download";} }));
 list.querySelectorAll("[data-run-details]").forEach(button=>button.addEventListener("click",()=>openActionsRunDetail(repo,button.dataset.runDetails)));
 };
 render();$("#actions-search")?.addEventListener("input",render);$("#actions-status-filter")?.addEventListener("change",render);
}

let activeActionsRunId=null,activeActionsRunRepository=null;
function closeActionsRunDetail(){ $("#actions-run-detail")?.classList.add("hidden");$("#repo-page")?.classList.remove("hidden");activeActionsRunId=null;activeActionsRunRepository=null;}
async function openActionsRunDetail(repo,runId){
 activeActionsRunId=String(runId);activeActionsRunRepository=repo;$("#repo-page")?.classList.add("hidden");$("#actions-run-detail")?.classList.remove("hidden");
 $("#run-detail-title").textContent="Loading workflow run…";$("#run-detail-job-graph").innerHTML="Loading jobs…";$("#run-detail-artifacts").innerHTML="Loading artifacts…";
 const {data,error}=await db.functions.invoke("github-storage",{body:{action:"get_actions_run_details",repository_id:repo.id,run_id:runId}});
 if(error||data?.error){toast(data?.error||await functionErrorMessage(error,"Could not load run details."));closeActionsRunDetail();return;}
 const run=data.run||{},jobs=data.jobs||[],artifacts=data.artifacts||[],state=run.status==="completed"?(run.conclusion||"completed"):(run.status||"queued"),ok=state==="success",bad=["failure","cancelled","timed_out"].includes(state);
 $("#run-detail-title").textContent=(run.name||"GitCore workflow")+" #"+(run.run_number||run.id||runId);$("#run-detail-subtitle").textContent=(run.display_title||"Workflow run")+" · "+new Date(run.created_at||Date.now()).toLocaleString();
 const icon=$("#run-detail-status-icon");icon.textContent=ok?"✓":bad?"×":"●";icon.className="run-detail-status-icon "+(ok?"success":bad?"failure":"pending");
 $("#run-detail-trigger").textContent=run.event||"workflow_dispatch";$("#run-detail-actor").textContent=(run.actor?.login||"GitCore")+" · "+(run.head_branch||"main")+" · "+String(run.head_sha||"").slice(0,7);$("#run-detail-state").textContent=state.replaceAll("_"," ");$("#run-detail-state").className=ok?"run-state-success":bad?"run-state-failure":"";
 const st=Date.parse(run.run_started_at||run.created_at||""),en=Date.parse(run.updated_at||"");$("#run-detail-duration").textContent=st&&en&&en>=st?Math.max(1,Math.round((en-st)/1000))+"s":"—";$("#run-detail-artifact-count").textContent=String(artifacts.length);$("#run-detail-workflow-file").textContent=run.workflow_name||run.name||"GitCore workflow";$("#run-detail-workflow-event").textContent="on: "+(run.event||"workflow_dispatch");
 $("#run-detail-job-nav").innerHTML=jobs.map((j,i)=>'<button class="run-nav-item run-job-nav" data-job-scroll="'+i+'"><span class="run-job-nav-dot '+(j.conclusion||"pending")+'">'+(j.conclusion==="success"?"✓":j.conclusion==="failure"?"!":"●")+'</span>'+escapeHtml(j.name||"Job")+'</button>').join("")||"No jobs yet";
 $("#run-detail-job-graph").innerHTML=jobs.map(j=>'<article class="run-job-card"><header><span class="run-job-card-icon '+(j.conclusion||"pending")+'">'+(j.conclusion==="success"?"✓":j.conclusion==="failure"?"!":"●")+'</span><strong>'+escapeHtml(j.name||"Job")+'</strong><span class="actions-status-pill '+(j.conclusion||"pending")+'">'+escapeHtml(j.conclusion||j.status||"queued")+'</span></header><ol class="run-step-list">'+(j.steps||[]).map(s=>'<li><span class="run-step-icon '+(s.conclusion||"pending")+'">'+(s.conclusion==="success"?"✓":s.conclusion==="failure"?"×":"·")+'</span><span>'+escapeHtml(s.name||"Step")+'</span><b>'+escapeHtml(s.conclusion||s.status||"pending")+'</b></li>').join("")+'</ol></article>').join("")||"No job details are available yet.";
 const failures=jobs.flatMap(j=>(j.steps||[]).filter(s=>s.conclusion==="failure").map(s=>({job:j.name,step:s.name})));$("#run-detail-annotations").classList.toggle("hidden",!failures.length);$("#run-detail-annotation-copy").textContent=failures.length+" failed step annotation(s)";$("#run-detail-annotation-list").innerHTML=failures.map(x=>'<div class="run-annotation"><strong>'+escapeHtml(x.job)+'</strong><span>'+escapeHtml(x.step)+'</span></div>').join("");
 $("#run-detail-artifacts").innerHTML=artifacts.length?'<div class="run-artifact-head"><span>Name</span><span>Size</span><span>Digest</span><span></span></div>'+artifacts.map(x=>'<div class="run-artifact-row"><span class="run-artifact-name">⬡ '+escapeHtml(x.name)+'</span><span>'+escapeHtml((Number(x.size_in_bytes||0)/1024).toFixed(2))+' KB</span><code>'+escapeHtml(x.digest||"—")+'</code><button class="actions-download-button" data-run-artifact="'+x.id+'" data-run-artifact-name="'+escapeHtml(x.name)+'" '+(x.expired?"disabled":"")+' type="button">↓</button></div>').join(""):'<div class="run-artifact-empty">No artifacts were uploaded for this run.</div>';
 $("#run-detail-job-nav").querySelectorAll("[data-job-scroll]").forEach(b=>b.addEventListener("click",()=>$("#run-detail-job-graph").children[Number(b.dataset.jobScroll)]?.scrollIntoView({behavior:"smooth",block:"center"})));
 $("#run-detail-artifacts").querySelectorAll("[data-run-artifact]").forEach(b=>b.addEventListener("click",async()=>{b.disabled=true;const {data,error}=await db.functions.invoke("github-storage",{body:{action:"download_actions_artifact",repository_id:repo.id,artifact_id:b.dataset.runArtifact}});if(error||!(data instanceof Blob)){toast(data?.error||"Artifact download failed.");b.disabled=false;return;}const url=URL.createObjectURL(data),a=document.createElement("a");a.href=url;a.download=b.dataset.runArtifactName+".zip";a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);b.textContent="✓";}));
 $("#actions-run-rerun").disabled=run.status!=="completed";
}
on("#actions-run-back","click",closeActionsRunDetail);
on("#actions-run-rerun","click",async()=>{if(!activeActionsRunRepository||!activeActionsRunId)return;const b=$("#actions-run-rerun");b.disabled=true;b.textContent="Queueing…";const {data,error}=await db.functions.invoke("github-storage",{body:{action:"rerun_actions_run",repository_id:activeActionsRunRepository.id,run_id:activeActionsRunId}});b.textContent="↻ Re-run all jobs";b.disabled=false;if(error||data?.error){toast(data?.error||await functionErrorMessage(error,"Could not re-run workflow."));return;}toast("Workflow re-run queued.");});

on("#actions-refresh","click",()=>currentRepository&&loadRepositoryActions(currentRepository));
async function addRepositoryWorkflowFolder(){
 if(!currentRepository||!canEditCurrentRepository()){toast("Only the repository owner can add workflows.");return;}
 const button=$("#actions-add-workflow-folder");button.disabled=true;
 const {data,error}=await db.functions.invoke("github-storage",{body:{action:"write",repository_id:currentRepository.id,path:".workflow/.keep",content:"GitCore repository workflows. Add your own YAML workflow files in this folder.\n",message:"Add .workflow directory"}});
 button.disabled=false;
 if(error||data?.error){toast(data?.error||await functionErrorMessage(error,"Could not add .workflow folder."));return;}
 button.classList.add("hidden");$("#actions-new-workflow-file")?.classList.remove("hidden");toast(".workflow folder added. You can now create YAML files.");await loadRepositoryActions(currentRepository);
}
on("#actions-add-workflow-folder","click",addRepositoryWorkflowFolder);
on("#actions-new-workflow-file","click",()=>{if(!currentRepository||!canEditCurrentRepository())return;openRepositoryFileModal(".workflow/main.yml","name: My workflow\n\non:\n  manual: true\n\njobs:\n  package:\n    runner: gitcore/isolated-artifact-runner@v1\n    steps:\n      - uses: gitcore/checkout-repository@v1\n      - uses: gitcore/upload-artifact@v1\n        with:\n          name: build-output\n          include:\n            - README.md\n",false);});

on("#actions-run-artifact-test","click",async()=>{if(!currentRepository||!user||user.id!==currentRepository.owner_id){toast("Only the repository owner can run workflows.");return;}const workflowFile=$("#actions-workflow-select")?.value;if(!workflowFile){toast("Add a YAML workflow in .workflow first.");return;}const button=$("#actions-run-artifact-test");button.disabled=true;button.textContent="Queueing…";const {data,error}=await db.functions.invoke("github-storage",{body:{action:"dispatch_artifact_test",repository_id:currentRepository.id,workflow_file:workflowFile}});button.disabled=false;button.textContent="Run workflow";if(error||data?.error){toast(data?.error||await functionErrorMessage(error,"Could not queue workflow."));return;}toast("Workflow queued in GitCore Actions.");setTimeout(()=>currentRepository&&loadRepositoryActions(currentRepository),2500);});
async function loadRepositoryPages(repo){
 const status=$("#pages-status"),controls=$("#pages-controls"),publish=$("#pages-publish"),unpublish=$("#pages-unpublish"),panel=$("#pages-url-panel");
 status.textContent="Checking publishing status…";
 const {data,error}=await db.functions.invoke("github-storage",{body:{action:"get_pages_status",repository_id:repo.id}});
 if(error||data?.error){status.textContent=data?.error||error?.message||"Could not load Pages status.";return;}
 const isOwner=!!user&&user.id===repo.owner_id;
 const isPublic=repo.visibility==="public";
 controls.classList.toggle("hidden",!isOwner||!isPublic);publish.classList.toggle("hidden",!isOwner||!isPublic);
 const branchSelect=$("#pages-branch");
 branchSelect.innerHTML=[...$("#repo-branch-select").options].map(option=>'<option value="'+escapeHtml(option.value)+'">'+escapeHtml(option.value)+'</option>').join("");
 branchSelect.value=data.branch||repo.default_branch||"main";
 $("#pages-folder").value=data.folder||"";
 if(data.enabled){
  status.textContent="Your site is published.";
  panel.classList.remove("hidden");
  $("#pages-url").href=data.url;$("#pages-url").textContent=data.url;
  publish.textContent="Update published site";
  unpublish.classList.toggle("hidden",!isOwner);
 }else{
  status.textContent=isPublic?"This repository does not have a published website yet.":"Only public repositories can be published to GitCore Pages.";
  panel.classList.add("hidden");unpublish.classList.add("hidden");publish.textContent="Publish site";
 }
}
on("#pages-publish","click",async()=>{
 if(!currentRepository||!user||user.id!==currentRepository.owner_id){toast("Sign in as the repository owner to publish a site.");return;}
 const button=$("#pages-publish");button.disabled=true;
 const {data,error}=await db.functions.invoke("github-storage",{body:{action:"publish_pages",repository_id:currentRepository.id,branch:$("#pages-branch").value,folder:$("#pages-folder").value}});
 button.disabled=false;
 if(error||data?.error){toast(data?.error||error?.message||"Could not publish site.");return;}
 toast("GitCore Pages published.");await loadRepositoryPages(currentRepository);
});
on("#pages-unpublish","click",async()=>{
 if(!currentRepository||!user||user.id!==currentRepository.owner_id)return;
 const button=$("#pages-unpublish");button.disabled=true;
 const {data,error}=await db.functions.invoke("github-storage",{body:{action:"unpublish_pages",repository_id:currentRepository.id}});
 button.disabled=false;
 if(error||data?.error){toast(data?.error||error?.message||"Could not unpublish site.");return;}
 toast("GitCore Pages unpublished.");await loadRepositoryPages(currentRepository);
});
on("#pages-copy","click",async()=>{
 const url=$("#pages-url").href;if(!url||url==="#")return;
 try{await navigator.clipboard.writeText(url);toast("Pages URL copied.");}
 catch{toast("Copy unavailable. Select and copy the URL above.");}
});

async function loadRepositoryCommits(repo){
 const list=$("#repo-commits-list"),detail=$("#repo-commit-detail");
 if(!list||!detail)return;
 detail.classList.add("hidden");list.classList.remove("hidden");
 list.innerHTML='<div class="repo-file-loading">Loading commit history...</div>';
 const {data,error}=await db.functions.invoke("github-storage",{body:{action:"list_commits",repository_id:repo.id,branch:currentRepositoryBranch}});
 if(error||data?.error){list.innerHTML='<div class="repo-file-error">'+escapeHtml(data?.error||error?.message||"Could not load commit history.")+'</div>';return;}
 const commits=data.commits||[];
 list.innerHTML=commits.length?commits.map(c=>'<button class="commit-list-row" data-commit-sha="'+escapeHtml(c.sha)+'"><span class="commit-avatar">'+escapeHtml(initials(c.author_name))+'</span><span class="commit-main"><strong>'+escapeHtml(c.message||"No commit message")+'</strong><small>'+escapeHtml(c.author_name)+' committed '+escapeHtml(c.date?new Date(c.date).toLocaleString():"at an unknown time")+'</small></span><code>'+escapeHtml(String(c.sha).slice(0,7))+'</code></button>').join(""):'<div class="issues-empty"><h3>No commits found</h3><p>File changes create commits in this repository.</p></div>';
 list.querySelectorAll("[data-commit-sha]").forEach(button=>button.addEventListener("click",()=>openRepositoryCommit(repo,button.dataset.commitSha)));
}
async function openRepositoryCommit(repo,sha){
 const list=$("#repo-commits-list"),detail=$("#repo-commit-detail");
 list.classList.add("hidden");detail.classList.remove("hidden");
 detail.innerHTML='<div class="repo-file-loading">Loading commit details...</div>';
 const {data,error}=await db.functions.invoke("github-storage",{body:{action:"get_commit",repository_id:repo.id,branch:currentRepositoryBranch,sha}});
 if(error||data?.error){detail.innerHTML='<div class="repo-file-error">'+escapeHtml(data?.error||error?.message||"Could not load commit.")+'</div><button class="secondary-button" id="commit-back">← Back to history</button>';$("#commit-back").onclick=()=>loadRepositoryCommits(repo);return;}
 const c=data.commit;
 detail.innerHTML='<div class="commit-detail-header"><button class="repo-path-crumb" id="commit-back">← Back to history</button><h2>'+escapeHtml((c.message||"Commit").split("\n")[0])+'</h2><p>'+escapeHtml(c.author_name)+' committed '+escapeHtml(c.date?new Date(c.date).toLocaleString():"at an unknown time")+'</p><div class="commit-summary"><span>'+escapeHtml(c.sha)+'</span><b>+'+c.additions+'</b><i>−'+c.deletions+'</i></div></div>'+(c.files||[]).map(file=>'<article class="commit-file"><div class="commit-file-heading"><strong>'+escapeHtml(file.path)+'</strong><span>'+escapeHtml(file.status)+' · +'+file.additions+' −'+file.deletions+'</span></div>'+(file.patch?'<pre class="commit-patch">'+escapeHtml(file.patch)+'</pre>':'<p class="pr-patch-unavailable">Diff is unavailable for this file (binary, large, or omitted by GitHub).</p>')+'</article>').join("")||'<p class="issues-empty">No repository file changes were included in this commit.</p>';
 $("#commit-back").onclick=()=>loadRepositoryCommits(repo);
}
async function loadRepositoryBranches(repo){
 const {data,error}=await db.functions.invoke("github-storage",{body:{action:"list_branches",repository_id:repo.id}});
 if(error||data?.error){toast(data?.error||error?.message||"Could not load branches.");return;}
 const select=$("#repo-branch-select");select.innerHTML=(data.branches||[]).map(b=>'<option value="'+escapeHtml(b.name)+'">'+escapeHtml(b.name)+'</option>').join("");
 if(![...select.options].some(o=>o.value===currentRepositoryBranch))currentRepositoryBranch=repo.default_branch||"main";
 select.value=currentRepositoryBranch;
}
on("#repo-branch-select","change",e=>{currentRepositoryBranch=e.target.value;if(currentRepository){loadRepositoryFiles(currentRepository,"");if(!$("#repo-commits-view")?.classList.contains("hidden"))loadRepositoryCommits(currentRepository);}});
async function loadPullRequests(repo){
 $("#pr-list").classList.remove("hidden");$("#pr-detail").classList.add("hidden");
 const {data,error}=await db.functions.invoke("github-storage",{body:{action:"list_pull_requests",repository_id:repo.id}});
 if(error||data?.error){$("#pr-list").innerHTML='<div class="repo-file-error">'+escapeHtml(data?.error||error?.message||"Could not load pull requests.")+'</div>';return;}
 const branches=await db.functions.invoke("github-storage",{body:{action:"list_branches",repository_id:repo.id}});
 const options=(branches.data?.branches||[]).map(b=>'<option value="'+escapeHtml(b.name)+'">'+escapeHtml(b.name)+'</option>').join("");
 $("#pr-base-branch").innerHTML=options;$("#pr-head-branch").innerHTML=options;
 $("#pr-base-branch").value=repo.default_branch||"main";
 $("#pr-head-branch").value=(branches.data?.branches||[]).find(b=>b.name!==repo.default_branch)?.name||repo.default_branch||"main";
 const pulls=data.pull_requests||[];
 $("#pr-list").innerHTML=pulls.length?pulls.map(p=>'<button class="issue-list-row" data-pr-id="'+escapeHtml(p.id)+'"><span class="issue-state-icon '+(p.state==="merged"?"closed":"")+'">'+(p.state==="merged"?"✓":p.state==="open"?"●":"○")+'</span><span class="issue-row-main"><strong>'+escapeHtml(p.title)+'</strong><small>#'+p.number+' · '+escapeHtml(p.head.name)+' → '+escapeHtml(p.base.name)+' · '+escapeHtml(p.state)+'</small></span><span class="issue-comments-count">'+(p.files||[]).length+' files</span></button>').join(""):'<div class="issues-empty"><h3>No pull requests yet</h3><p>Create a branch, make changes, and open a pull request to review them.</p></div>';
 document.querySelectorAll("[data-pr-id]").forEach(b=>b.addEventListener("click",()=>openPullRequest(repo,b.dataset.prId)));
}
on("#pr-create-branch","click",async()=>{
 if(!currentRepository||!user){toast("Sign in to create a branch.");return;}
 const name=$("#pr-branch-name").value.trim();if(!name){toast("Enter a branch name.");return;}
 const {data,error}=await db.functions.invoke("github-storage",{body:{action:"create_branch",repository_id:currentRepository.id,name,from:currentRepositoryBranch}});
 if(error||data?.error){toast(data?.error||error?.message||"Could not create branch.");return;}
 $("#pr-branch-name").value="";currentRepositoryBranch=name;await loadRepositoryBranches(currentRepository);$("#repo-branch-select").value=name;await loadRepositoryFiles(currentRepository,"");toast("Branch created: "+name);
});
on("#pr-new-button","click",()=>{$("#pr-create-panel").classList.toggle("hidden");});
on("#pr-submit","click",async()=>{
 if(!currentRepository||!user){toast("Sign in to open a pull request.");return;}
 const button=$("#pr-submit");button.disabled=true;
 const {data,error}=await db.functions.invoke("github-storage",{body:{action:"create_pull_request",repository_id:currentRepository.id,base:$("#pr-base-branch").value,head:$("#pr-head-branch").value,title:$("#pr-title").value.trim(),body:$("#pr-body").value.trim()}});
 button.disabled=false;if(error||data?.error){toast(data?.error||error?.message||"Could not create pull request.");return;}
 $("#pr-create-panel").classList.add("hidden");$("#pr-title").value="";$("#pr-body").value="";toast("Pull request #"+data.pull_request.number+" opened.");await loadPullRequests(currentRepository);await openPullRequest(currentRepository,data.pull_request.id);
});
async function openPullRequest(repo,id){
 const {data,error}=await db.functions.invoke("github-storage",{body:{action:"get_pull_request_diff",repository_id:repo.id,pull_request_id:id}});
 if(error||data?.error){toast(data?.error||error?.message||"Could not load pull request.");return;}
 const p=data.pull_request;$("#pr-list").classList.add("hidden");
 $("#pr-detail").innerHTML='<div class="issue-detail-top"><button class="repo-path-crumb" id="pr-back">← Back to pull requests</button><span class="issue-status-pill '+(p.state==="open"?"":"closed")+'">'+escapeHtml(p.state)+'</span></div><h2>'+escapeHtml(p.title)+' <span class="issue-number">#'+p.number+'</span></h2><p>'+escapeHtml(p.body||"No description provided.")+'</p><p class="pr-branch-line">'+escapeHtml(p.head.name)+' → '+escapeHtml(p.base.name)+'</p><h3>Files changed ('+(data.files||[]).length+')</h3><div class="pr-file-diff">'+(data.files||[]).map(f=>'<div class="pr-file-diff-item"><div class="pr-file-row"><strong>'+escapeHtml(f.path)+'</strong><span>+'+(f.additions||0)+' −'+(f.deletions||0)+' · '+escapeHtml(f.status)+'</span></div>'+(f.patch?'<pre class="pr-patch">'+escapeHtml(f.patch)+'</pre>':'<p class="pr-patch-unavailable">Diff preview unavailable for this file.</p>')+'</div>').join("")+'</div>'+(p.state==="open"&&user&&user.id===repo.owner_id?'<div class="pr-actions"><button class="secondary-button" id="pr-close">Close pull request</button><button class="primary-button" id="pr-merge">Merge pull request</button></div>':"");
 $("#pr-detail").classList.remove("hidden");
 $("#pr-back").addEventListener("click",()=>{$("#pr-detail").classList.add("hidden");$("#pr-list").classList.remove("hidden");});
 $("#pr-close")?.addEventListener("click",async()=>{const r=await db.functions.invoke("github-storage",{body:{action:"close_pull_request",repository_id:repo.id,pull_request_id:p.id}});if(r.error||r.data?.error){toast(r.data?.error||r.error?.message||"Could not close pull request.");return;}toast("Pull request closed.");await loadPullRequests(repo);});
 $("#pr-merge")?.addEventListener("click",async()=>{if(!confirm("Merge these changes into "+p.base.name+"?"))return;const b=$("#pr-merge");b.disabled=true;const r=await db.functions.invoke("github-storage",{body:{action:"merge_pull_request",repository_id:repo.id,pull_request_id:p.id}});b.disabled=false;if(r.error||r.data?.error){toast(r.data?.error||r.error?.message||"Merge failed.");return;}toast("Pull request merged.");currentRepositoryBranch=p.base.name;await loadRepositoryBranches(repo);$("#repo-branch-select").value=currentRepositoryBranch;showRepositoryTab("code");await loadRepositoryFiles(repo,"");});
}

async function loadRepositoryIssues(repo){
 if(!repo)return;
 $("#repo-issues-list").innerHTML='<div class="repo-file-loading">Loading issues...</div>';
 const {data,error}=await db.functions.invoke("github-storage",{body:{action:"list_issues",repository_id:repo.id,state:currentIssueState}});
 if(error||data?.error){$("#repo-issues-list").innerHTML='<div class="repo-file-error">'+escapeHtml(data?.error||error?.message||"Could not load issues.")+'</div>';return;}
 $("#repo-issues-count").textContent=String(data.open_count||0);$("#issue-open-count").textContent=String(data.open_count||0);$("#issue-closed-count").textContent=String(data.closed_count||0);
 $("#repo-issues-list").innerHTML=(data.issues||[]).map(issue=>'<button class="issue-list-row" data-issue-id="'+escapeHtml(issue.id)+'"><span class="issue-state-icon '+(issue.state==="closed"?"closed":"")+'">'+(issue.state==="closed"?"✓":"●")+'</span><span class="issue-row-main"><strong>'+escapeHtml(issue.title)+'</strong><small>#'+issue.number+' opened by '+escapeHtml(issue.author_username)+' · '+new Date(issue.created_at).toLocaleDateString()+(issue.labels||[]).map(label=>' <i class="issue-label">'+escapeHtml(label)+'</i>').join("")+'</small></span><span class="issue-comments-count">☰ '+(issue.comments||[]).length+'</span></button>').join("")||'<div class="issues-empty"><h3>No '+(currentIssueState==="all"?"":currentIssueState+" ")+'issues</h3><p>Issues help organize bugs, ideas, and work.</p><button class="primary-button" id="issue-empty-new">New issue</button></div>';
 document.querySelectorAll("[data-issue-id]").forEach(button=>button.addEventListener("click",()=>openIssueDetail(repo,button.dataset.issueId)));
 $("#issue-empty-new")?.addEventListener("click",()=>{if(!user){openModal("auth-modal");return;}openModal("issue-modal");});
 document.querySelectorAll("[data-issue-state]").forEach(button=>button.classList.toggle("active",button.dataset.issueState===currentIssueState));
 $("#repo-issue-detail").classList.add("hidden");
}
async function openIssueDetail(repo,id){
 const {data,error}=await db.functions.invoke("github-storage",{body:{action:"list_issues",repository_id:repo.id,state:"all"}});
 if(error||data?.error){toast(data?.error||error?.message||"Could not load issue.");return;}
 const issue=(data.issues||[]).find(item=>item.id===id);if(!issue)return;currentIssue=issue;
 const canManage=!!user&&(user.id===issue.author_id||user.id===repo.owner_id);
 $("#repo-issue-detail").innerHTML='<div class="issue-detail-top"><button class="repo-path-crumb" id="issue-back-list">← Back to issues</button><span class="issue-status-pill '+issue.state+'">'+(issue.state==="open"?"● Open":"✓ Closed")+'</span></div><h2>'+escapeHtml(issue.title)+' <span class="issue-number">#'+issue.number+'</span></h2><div class="issue-detail-grid"><article class="issue-comment-card"><div class="issue-comment-heading"><strong>'+escapeHtml(issue.author_username)+'</strong> opened this issue · '+new Date(issue.created_at).toLocaleString()+'</div><div class="issue-comment-body">'+escapeHtml(issue.body||"No description provided.")+'</div></article>'+(issue.comments||[]).map(comment=>'<article class="issue-comment-card"><div class="issue-comment-heading"><strong>'+escapeHtml(comment.author_username)+'</strong> commented · '+new Date(comment.created_at).toLocaleString()+'</div><div class="issue-comment-body">'+escapeHtml(comment.body)+'</div></article>').join("")+'</div><form id="issue-comment-form" class="issue-comment-form"><label class="form-label">Leave a comment<textarea id="issue-comment-body" rows="4" required maxlength="10000" placeholder="Add to the discussion..."></textarea></label><button class="primary-button" type="submit" '+(!user?'disabled title="Sign in to comment"':'')+'>Comment</button></form>'+(canManage?'<button class="secondary-button issue-close-button" id="issue-toggle-state">'+(issue.state==="open"?"Close issue":"Reopen issue")+'</button>':"");
 $("#repo-issue-detail").classList.remove("hidden");$("#repo-issues-list").classList.add("hidden");
 $("#issue-back-list").addEventListener("click",()=>{$("#repo-issue-detail").classList.add("hidden");$("#repo-issues-list").classList.remove("hidden");});
 $("#issue-comment-form").addEventListener("submit",async e=>{e.preventDefault();const body=$("#issue-comment-body").value.trim();if(!body)return;const {data,error}=await db.functions.invoke("github-storage",{body:{action:"add_issue_comment",repository_id:repo.id,issue_id:issue.id,body}});if(error||data?.error){toast(data?.error||error?.message||"Could not post comment.");return;}await openIssueDetail(repo,id);});
 $("#issue-toggle-state")?.addEventListener("click",async()=>{const {data,error}=await db.functions.invoke("github-storage",{body:{action:"update_issue",repository_id:repo.id,issue_id:issue.id,state:issue.state==="open"?"closed":"open"}});if(error||data?.error){toast(data?.error||error?.message||"Could not update issue.");return;}toast(data.issue.state==="closed"?"Issue closed.":"Issue reopened.");await loadRepositoryIssues(repo);});
}
$("#issue-new-button")?.addEventListener("click",()=>{if(!user){openModal("auth-modal");toast("Sign in to open an issue.");return;}$("#issue-form").reset();openModal("issue-modal");});
document.querySelectorAll("[data-issue-state]").forEach(button=>button.addEventListener("click",()=>{currentIssueState=button.dataset.issueState;loadRepositoryIssues(currentRepository);}));
$("#issue-form")?.addEventListener("submit",async e=>{e.preventDefault();if(!currentRepository||!user){openModal("auth-modal");return;}const button=$("#issue-submit");button.disabled=true;const payload={action:"create_issue",repository_id:currentRepository.id,title:$("#issue-title").value.trim(),body:$("#issue-body").value.trim(),labels:$("#issue-labels").value.split(",").map(v=>v.trim()).filter(Boolean)};const {data,error}=await db.functions.invoke("github-storage",{body:payload});button.disabled=false;if(error||data?.error){toast(data?.error||error?.message||"Could not create issue.");return;}closeModal("issue-modal");currentIssueState="open";showRepositoryTab("issues");toast("Issue #"+data.issue.number+" created.");});

// Repository metadata page. File contents/commit browsing will be implemented separately.

function repositoryPageUrl(repo){return location.origin+location.pathname+"#repo/"+encodeURIComponent(profile?.username||fallbackUsername)+"/"+encodeURIComponent(repo.name);}
function closeCodeMenu(){const menu=$("#repo-code-menu"),button=$("#repo-code-button");menu?.classList.add("hidden");button?.setAttribute("aria-expanded","false");}
function openCodeMenu(){const menu=$("#repo-code-menu"),button=$("#repo-code-button");if(!menu||!button)return;const opening=menu.classList.contains("hidden");if(!opening){menu.classList.add("hidden");button.setAttribute("aria-expanded","false");return;}if(menu.parentElement!==document.body)document.body.appendChild(menu);menu.classList.remove("hidden");button.setAttribute("aria-expanded","true");menu.style.position="fixed";menu.style.right="auto";menu.style.bottom="auto";menu.style.zIndex="9999";const rect=button.getBoundingClientRect(),width=Math.min(420,window.innerWidth-28),left=Math.max(14,Math.min(rect.right-width,window.innerWidth-width-14));menu.style.width=width+"px";const height=menu.getBoundingClientRect().height;const top=rect.bottom+8+height<=window.innerHeight-12?rect.bottom+8:Math.max(12,rect.top-height-8);menu.style.left=left+"px";menu.style.top=top+"px";setCloneMethod("https");}
function setCloneMethod(method){document.querySelectorAll("[data-clone-method]").forEach(b=>b.classList.toggle("active",b.dataset.cloneMethod===method));const input=$("#repo-clone-url"),help=$("#code-menu-help");if(!input||!currentRepository)return;input.value=repositoryPageUrl(currentRepository);help.textContent=method==="https"?"This is the GitCore repository page URL. Git-compatible HTTPS clone remotes are not available yet.":method==="ssh"?"SSH remotes are not supported by GitCore yet. Use the repository page link or download a ZIP.":"GitCore CLI is not available yet. Use the repository page link or download a ZIP.";}
function crc32(bytes){let crc=-1;for(const byte of bytes){crc^=byte;for(let j=0;j<8;j++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}return (crc^-1)>>>0;}
function zipStore(files){const enc=new TextEncoder(),locals=[],centrals=[];let offset=0;for(const file of files){const name=enc.encode(file.name),data=file.data,crc=crc32(data),local=new Uint8Array(30+name.length+data.length),lv=new DataView(local.buffer);lv.setUint32(0,0x04034b50,true);lv.setUint16(4,20,true);lv.setUint16(6,0x0800,true);lv.setUint16(8,0,true);lv.setUint32(14,crc,true);lv.setUint32(18,data.length,true);lv.setUint32(22,data.length,true);lv.setUint16(26,name.length,true);local.set(name,30);local.set(data,30+name.length);locals.push(local);const central=new Uint8Array(46+name.length),cv=new DataView(central.buffer);cv.setUint32(0,0x02014b50,true);cv.setUint16(4,20,true);cv.setUint16(6,20,true);cv.setUint16(8,0x0800,true);cv.setUint16(10,0,true);cv.setUint32(16,crc,true);cv.setUint32(20,data.length,true);cv.setUint32(24,data.length,true);cv.setUint16(28,name.length,true);cv.setUint32(42,offset,true);central.set(name,46);centrals.push(central);offset+=local.length;}const centralSize=centrals.reduce((n,c)=>n+c.length,0),end=new Uint8Array(22),ev=new DataView(end.buffer);ev.setUint32(0,0x06054b50,true);ev.setUint16(8,files.length,true);ev.setUint16(10,files.length,true);ev.setUint32(12,centralSize,true);ev.setUint32(16,offset,true);return new Blob([...locals,...centrals,end],{type:"application/zip"});}
async function downloadCurrentRepositoryZip(){if(!currentRepository)return;const button=$("#repo-download-zip");button.disabled=true;button.textContent="Preparing ZIP…";try{const files=[],queue=[""];let total=0;while(queue.length){const path=queue.shift(),{data,error}=await db.functions.invoke("github-storage",{body:{action:"list",repository_id:currentRepository.id,path,branch:currentRepositoryBranch}});if(error||data?.error)throw new Error(data?.error||"Could not list repository files.");for(const entry of data.entries||[]){const child=path?path+"/"+entry.name:entry.name;if(entry.type==="dir"){queue.push(child);continue;}const result=await db.functions.invoke("github-storage",{body:{action:"read",repository_id:currentRepository.id,path:child,branch:currentRepositoryBranch}});if(result.error||result.data?.error)throw new Error(result.data?.error||"Could not read "+child);const bytes=result.data.binary?Uint8Array.from(atob(result.data.content_base64),c=>c.charCodeAt(0)):new TextEncoder().encode(result.data.content||"");total+=bytes.length;if(total>50*1024*1024)throw new Error("The ZIP exceeds the 50 MB repository limit.");files.push({name:currentRepository.name+"/"+child,data:bytes});}}if(!files.length)throw new Error("This repository is empty.");const blob=zipStore(files),url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=currentRepository.name+".zip";document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);toast("Repository ZIP prepared.");closeCodeMenu();}catch(error){toast(error.message||"Could not create ZIP.");}finally{button.disabled=false;button.textContent="⇩  Download ZIP";}}

on("#repo-code-button","click",e=>{e.stopPropagation();openCodeMenu();});
document.querySelectorAll("[data-clone-method]").forEach(b=>b.addEventListener("click",()=>setCloneMethod(b.dataset.cloneMethod)));
document.querySelectorAll("[data-code-menu-tab]").forEach(b=>b.addEventListener("click",()=>{document.querySelectorAll("[data-code-menu-tab]").forEach(x=>x.classList.toggle("active",x===b));$("#code-menu-local").classList.toggle("hidden",b.dataset.codeMenuTab!=="local");$("#code-menu-codespaces").classList.toggle("hidden",b.dataset.codeMenuTab!=="codespaces");}));
on("#repo-copy-url","click",async()=>{try{await navigator.clipboard.writeText($("#repo-clone-url").value);toast("Repository link copied.");}catch{ $("#repo-clone-url").select();toast("Select and copy the repository link.");}});
on("#repo-open-page","click",()=>{if(currentRepository)location.hash=repositoryPageUrl(currentRepository).split("#")[1];closeCodeMenu();});
on("#repo-download-zip","click",downloadCurrentRepositoryZip);
document.addEventListener("click",e=>{const menu=$("#repo-code-menu"),button=$("#repo-code-button");if(!menu?.contains(e.target)&&!button?.contains(e.target))closeCodeMenu();});
function formatRepoDate(value){return value?new Date(value).toLocaleDateString(undefined,{year:"numeric",month:"short",day:"numeric"}):"—";}
async function refreshRepositoryAboutPages(repo){
 const wrap=$("#repo-about-pages-link"),link=$("#repo-about-pages-url");
 if(!wrap||!link)return;
 wrap.classList.add("hidden");link.removeAttribute("href");link.textContent="";
 const {data,error}=await db.functions.invoke("github-storage",{body:{action:"get_pages_status",repository_id:repo.id}});
 if(error||data?.error||!data.enabled||!data.url)return;
 try{
  const url=new URL(data.url);
  if(url.protocol!=="https:")return;
  link.href=url.href;link.textContent=url.hostname+url.pathname;wrap.classList.remove("hidden");
 }catch{}
}
async function showRepository(ownerUsername,name){
 const owner=decodeURIComponent(ownerUsername||profile?.username||fallbackUsername);
 const decoded=decodeURIComponent(name||"");
 $("#dashboard-view")?.classList.add("hidden");
 $("#profile-view")?.classList.add("hidden");
 $(".profile-tabs")?.classList.add("hidden");
 $("#repo-page")?.classList.remove("hidden");
 $("#global-username").textContent=owner;
 $("#repo-page-title").textContent=owner+"/"+decoded;
 $("#repo-page-name").textContent=decoded;
 $("#repo-page-description").textContent="Loading repository...";
 const {data:ownerData,error:ownerError}=await db.functions.invoke("github-storage",{body:{action:"get_profile",username:owner}});
 if(ownerError||ownerData?.error){
  $("#repo-page-description").textContent=ownerData?.error||await functionErrorMessage(ownerError,"User not found.");
  $("#repo-page-visibility").textContent="Unavailable";
  $("#repo-page-about-description").textContent="This repository could not be loaded.";
  return;
 }
 const {data:repoList,error}=await db.functions.invoke("github-storage",{body:{action:"list_repositories",username:owner}});
 const repo=(repoList?.repositories||[]).find(item=>item.name.toLowerCase()===decoded.toLowerCase());
 if(error||repoList?.error||!repo){
  $("#repo-page-description").textContent=repoList?.error||await functionErrorMessage(error,"Repository not found or you do not have permission to view it.");
  $("#repo-page-visibility").textContent="Unavailable";
  $("#repo-page-about-description").textContent="This repository could not be loaded.";
  return;
 }
 const ownerProfile=ownerData.profile;
 const isOwner=!!user&&user.id===repo.owner_id;
 $("#repo-page-title").textContent=owner+"/"+repo.name;
 $("#repo-page-name").textContent=repo.name;
 $("#repo-page-description").textContent=repo.description||"";
 $("#repo-page-visibility").textContent=repo.visibility==="private"?"Private":"Public";
 $("#repo-about-visibility").textContent=repo.visibility==="private"?"Private":"Public";
 $("#repo-about-description").textContent=repo.description||"No description provided.";
 $("#repo-about-branch").textContent=repo.default_branch||"main";
 $("#repo-about-created").textContent=formatRepoDate(repo.created_at);
 $("#repo-about-updated").textContent=formatRepoDate(repo.updated_at);
 await refreshRepositoryAboutPages(repo);
 $("#repo-owner-link").textContent=owner;
 $("#repo-owner-link").href="#/"+encodeURIComponent(owner);
 $("#repo-quickstart-path").textContent=owner+"/"+repo.name;
 const star=$("#repo-page-star");
 star.textContent=repo.starred?"★ Starred":"☆ Star";
 star.onclick=async()=>{await toggleStar(repo.id);const nowStarred=starredIds.has(repo.id);repo.starred=nowStarred;star.textContent=nowStarred?"★ Starred":"☆ Star";};
 const canWrite=isOwner;
 ["#repo-add-file","#repo-upload-files","#repo-upload-folder"].forEach(selector=>$(selector)?.classList.toggle("hidden",!canWrite));
 $("#repo-edit-details")?.classList.toggle("hidden",!canWrite);
 currentRepository=repo;currentRepositoryPath="";currentRepositoryBranch=repo.default_branch||"main";$("#repo-branch-select").value=currentRepositoryBranch;await loadRepositoryBranches(repo);showRepositoryTab("code");await loadRepositoryFiles(repo,"");await loadRepositoryIssues(repo);
}
function routeFromHash(){
 if(!appReady)return;
 const hash=location.hash||"#/";
 if(hash==="#/"||hash==="#home"){
  if(user&&profile?.id!==user.id){viewingProfileUsername=null;loadPage();return;}
  viewingProfileUsername=null;showDashboard();return;
 }
 const profileMatch=hash.match(/^#\/?([A-Za-z0-9-]{3,39})$/);
 if(profileMatch&&!["home","profile","repositories","settings","feed"].includes(profileMatch[1].toLowerCase())){showUserProfile(profileMatch[1]);return;}
 const match=location.hash.match(/^#repo\/([^/]+)\/([^/]+)$/);
 if(match){showRepository(match[1],match[2]);return;}
 const legacyMatch=location.hash.match(/^#repo\/([^/]+)$/);
 if(legacyMatch){location.replace("#repo/"+encodeURIComponent(profile?.username||fallbackUsername)+"/"+legacyMatch[1]);return;}
 $("#repo-page")?.classList.add("hidden");
 if(location.hash==="#profile"||location.hash==="#repositories"){showProfile();return;}
 showDashboard();
}
window.addEventListener("hashchange",routeFromHash);

routeFromHash();


function formatFileSize(bytes){
 const n=Number(bytes)||0;if(n<1024)return n+" B";if(n<1024*1024)return (n/1024).toFixed(1)+" KB";return (n/1024/1024).toFixed(1)+" MB";
}
function showFileBrowserError(message){
 $("#repo-file-browser").classList.remove("hidden");$("#repo-empty-files").classList.add("hidden");
 $("#repo-file-list").innerHTML='<div class="repo-file-error">'+escapeHtml(message)+'</div>';
}
async function loadRepositoryFiles(repo,path=""){
 currentRepository=repo;currentRepositoryPath=path;
 $("#repo-file-list").innerHTML='<div class="repo-file-loading">Loading files...</div>';
 $("#repo-file-browser").classList.remove("hidden");$("#repo-empty-files").classList.add("hidden");
 const {data,error}=await db.functions.invoke("github-storage",{body:{action:"list",repository_id:repo.id,path,branch:currentRepositoryBranch}});
 if(error||data?.error){showFileBrowserError(data?.error||error?.message||"Could not load repository files.");return;}
 const entries=Array.isArray(data?.entries)?data.entries:[];
 entries.sort((a,b)=>(a.type===b.type?String(a.name).localeCompare(String(b.name)):a.type==="dir"?-1:1));
 const parts=path?path.split("/").filter(Boolean):[];
 const crumbs=['<button data-crumb="" class="repo-path-crumb">root</button>'];
 let acc="";
 parts.forEach(part=>{acc=acc?acc+"/"+part:part;crumbs.push('<span>/</span><button data-crumb="'+escapeHtml(acc)+'" class="repo-path-crumb">'+escapeHtml(part)+'</button>');});
 $("#repo-path-bar").innerHTML=crumbs.join("");
 document.querySelectorAll("[data-crumb]").forEach(button=>button.addEventListener("click",()=>loadRepositoryFiles(repo,button.dataset.crumb)));
 if(!entries.length){
  if(!path){
   $("#repo-file-browser").classList.add("hidden");$("#repo-empty-files").classList.remove("hidden");
   $("#repo-empty-files").querySelector("h2").textContent="This repository is empty";
   $("#repo-empty-files").querySelector("p").textContent="Add your first file to get started.";
  }else{
   $("#repo-file-browser").classList.remove("hidden");$("#repo-empty-files").classList.add("hidden");
   $("#repo-file-list").innerHTML='<div class="repo-file-loading">This folder is empty.</div>';
  }
  return;
 }
 $("#repo-file-browser").classList.remove("hidden");$("#repo-empty-files").classList.add("hidden");
 $("#repo-file-list").innerHTML=entries.map(entry=>{
  const isDir=entry.type==="dir";
  const row='<button class="repo-file-row" '+(isDir?'data-dir="'+escapeHtml(entry.path)+'"':'data-file="'+escapeHtml(entry.path)+'"')+'><span class="repo-file-icon">'+(isDir?"📁":"▤")+'</span><span class="repo-file-name">'+escapeHtml(entry.name)+'</span><span class="repo-file-size">'+(isDir?"":formatFileSize(entry.size))+'</span><span class="repo-file-chevron">'+(isDir?"›":"")+'</span></button>';
  return '<div class="repo-file-entry">'+row+(!isDir&&canEditCurrentRepository()?'<button type="button" class="repo-file-rename" data-rename-file="'+escapeHtml(entry.path)+'" aria-label="Rename '+escapeHtml(entry.name)+'" title="Rename file">Rename</button>':'')+'</div>';
 }).join("");
 document.querySelectorAll("[data-dir]").forEach(button=>button.addEventListener("click",()=>loadRepositoryFiles(repo,button.dataset.dir)));
 document.querySelectorAll("[data-file]").forEach(button=>button.addEventListener("click",()=>openRepositoryFile(repo,button.dataset.file)));
 document.querySelectorAll("[data-rename-file]").forEach(button=>button.addEventListener("click",()=>openRenameRepositoryFile(button.dataset.renameFile)));
}
function openRenameRepositoryFile(path){
 if(!canEditCurrentRepository()){toast("Only the repository owner can rename files.");return;}
 renamingRepositoryFile=path;
 const name=path.split("/").pop()||"";
 $("#repo-rename-old-path").textContent=path;
 $("#repo-rename-new-name").value=name;
 $("#repo-rename-message").value="Rename "+name;
 openModal("repo-rename-modal");
 $("#repo-rename-new-name").focus();
}
on("#repo-rename-form","submit",async e=>{
 e.preventDefault();
 if(!canEditCurrentRepository()||!renamingRepositoryFile)return;
 const name=$("#repo-rename-new-name").value.trim();
 if(!name||name.includes("/")||name.includes("\\\\")){toast("Enter a valid filename without folder separators.");return;}
 const parent=renamingRepositoryFile.includes("/")?renamingRepositoryFile.slice(0,renamingRepositoryFile.lastIndexOf("/"))+"/":"";
 const newPath=parent+name;
 const button=$("#repo-rename-save");button.disabled=true;
 const {data,error}=await db.functions.invoke("github-storage",{body:{action:"rename",repository_id:currentRepository.id,path:renamingRepositoryFile,new_path:newPath,message:$("#repo-rename-message").value.trim()||"Rename "+name,branch:currentRepositoryBranch}});
 button.disabled=false;
 if(error||data?.error){toast(data?.error||error?.message||"Could not rename file.");return;}
 const oldPath=renamingRepositoryFile;renamingRepositoryFile="";
 closeModal("repo-rename-modal");
 toast("File renamed successfully.");
 await loadRepositoryFiles(currentRepository,currentRepositoryPath);
});
function canEditCurrentRepository(){return !!user&&!!currentRepository&&user.id===currentRepository.owner_id;}
function downloadRepositoryFile(path,content,binary=false){
 const bytes=binary?Uint8Array.from(atob(content),c=>c.charCodeAt(0)):new TextEncoder().encode(content||"");
 const blob=new Blob([bytes],{type:"application/octet-stream"}),url=URL.createObjectURL(blob),a=document.createElement("a");
 a.href=url;a.download=path.split("/").pop()||"download";document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function openRepositoryFileModal(path="",content="",isEdit=false){
 const canEdit=canEditCurrentRepository();
 editingRepositoryFile=isEdit&&canEdit;
 $("#repo-file-modal-title").textContent=isEdit?(canEdit?"Edit file":"View file"):"Create a new file";
 $("#repo-file-path").value=path;
 $("#repo-file-path").readOnly=isEdit||!canEdit;
 $("#repo-file-content").value=content;
 $("#repo-file-content").readOnly=!canEdit;
 $("#repo-file-message").value=isEdit?"Update "+path:"Add "+(path.split("/").pop()||"file");
 $("#repo-file-message").closest("label").classList.toggle("hidden",!canEdit);
 $("#repo-file-save").classList.toggle("hidden",!canEdit);
 $("#repo-file-download").classList.toggle("hidden",!isEdit);
 $("#repo-file-download").onclick=()=>downloadRepositoryFile(path,content,false);
 openModal("repo-file-modal");
}
async function openRepositoryFile(repo,path){
 const {data,error}=await db.functions.invoke("github-storage",{body:{action:"read",repository_id:repo.id,path,branch:currentRepositoryBranch}});
 if(error||data?.error){toast(data?.error||error?.message||"Could not read file.");return;}
 if(data.binary&&data.content_base64){downloadRepositoryFile(path,data.content_base64,true);toast("Binary file downloaded.");return;}
 openRepositoryFileModal(path,data.content||"",true);
}
on("#repo-add-file","click",()=>{if(!currentRepository)return;const prefix=currentRepositoryPath?currentRepositoryPath+"/":"";openRepositoryFileModal(prefix,"",false);});
on("#repo-empty-add-file","click",()=>$("#repo-add-file").click());
on("#repo-file-form","submit",async e=>{
 e.preventDefault();if(!currentRepository)return;if(!canEditCurrentRepository()){toast("Only the repository owner can edit files.");return;}
 const path=$("#repo-file-path").value.trim(),content=$("#repo-file-content").value,message=$("#repo-file-message").value.trim();
 const button=$("#repo-file-save");button.disabled=true;
 const {data,error}=await db.functions.invoke("github-storage",{body:{action:"write",repository_id:currentRepository.id,path,content,message,replace:editingRepositoryFile,branch:currentRepositoryBranch}});
 button.disabled=false;
 if(error||data?.error){toast(data?.error||error?.message||"Could not save file.");return;}
 closeModal("repo-file-modal");toast("File committed successfully.");await loadRepositoryFiles(currentRepository,currentRepositoryPath);
});
function bytesToBase64(buffer){
 const bytes=new Uint8Array(buffer);let binary="";for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));return btoa(binary);
}
async function uploadSelectedFiles(input){
 const files=[...(input.files||[])];if(!files.length||!currentRepository)return;if(!canEditCurrentRepository()){input.value="";toast("Only the repository owner can upload files.");return;}
 let completed=0,failed=0;
 const controls=["#repo-upload-files","#repo-upload-folder"].map(selector=>$(selector)).filter(Boolean);
 controls.forEach(control=>{control.setAttribute("aria-disabled","true");control.classList.add("is-uploading");});
 try{
  for(const file of files){
   const relative=file.webkitRelativePath||file.name;
   if(file.size>750*1024){failed++;toast(file.name+" exceeds the 750 KiB file limit.");continue;}
   try{
    const path=(currentRepositoryPath?currentRepositoryPath+"/":"")+relative;
    const content_base64=bytesToBase64(await file.arrayBuffer());
    const {data,error}=await db.functions.invoke("github-storage",{body:{action:"write",repository_id:currentRepository.id,path,content_base64,message:"Upload "+relative,replace:false,branch:currentRepositoryBranch}});
    if(error||data?.error){failed++;toast(data?.error||await functionErrorMessage(error,"Could not upload "+file.name));break;}
    completed++;
   }catch(fileError){failed++;toast(fileError?.message||("Could not read "+file.name));break;}
  }
 }finally{
  input.value="";
  controls.forEach(control=>{control.removeAttribute("aria-disabled");control.classList.remove("is-uploading");});
 }
 if(completed){toast(completed+" file(s) uploaded and committed.");await loadRepositoryFiles(currentRepository,currentRepositoryPath);}
 if(!completed&&!failed)toast("Choose at least one file to upload.");
}
on("#repo-upload-files","keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();$("#repo-upload-input").click();}});
on("#repo-upload-folder","keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();$("#repo-upload-folder-input").click();}});

on("#repo-upload-input","change",e=>uploadSelectedFiles(e.target));
on("#repo-upload-folder-input","change",e=>uploadSelectedFiles(e.target));
