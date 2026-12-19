-- Repository source storage foundation.
-- File bytes live in private Storage; Postgres stores immutable metadata/snapshots.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table public.repository_branches (
 id uuid primary key default gen_random_uuid(),
 repository_id uuid not null references public.repositories(id) on delete cascade,
 name text not null check(char_length(name) between 1 and 255),
 head_commit_id uuid,
 is_default boolean not null default false,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(repository_id,name), unique(repository_id,id)
);
create unique index repository_branches_one_default_idx on public.repository_branches(repository_id) where is_default;

create table public.repository_trees (
 id uuid primary key default gen_random_uuid(),
 repository_id uuid not null references public.repositories(id) on delete cascade,
 created_at timestamptz not null default now(), unique(repository_id,id)
);
create table public.repository_blobs (
 id uuid primary key default gen_random_uuid(),
 repository_id uuid not null references public.repositories(id) on delete cascade,
 sha256 text not null check(sha256 ~ '^[a-f0-9]{64}$'),
 size_bytes bigint not null check(size_bytes between 0 and 52428800),
 mime_type text not null default 'application/octet-stream' check(char_length(mime_type)<=255),
 storage_path text not null, created_at timestamptz not null default now(),
 unique(repository_id,sha256), unique(repository_id,id), unique(repository_id,storage_path),
 check(storage_path=repository_id::text||'/'||sha256)
);
create table public.repository_tree_entries (
 id uuid primary key default gen_random_uuid(),
 repository_id uuid not null, tree_id uuid not null,
 path text not null check(octet_length(path) between 1 and 1024
  and position(chr(92) in path)=0
  and path !~ '(^/|/$|//|(^|/)\.\.?(/|$)|^[A-Za-z]:|[[:cntrl:]])'
  and array_length(string_to_array(path,'/'),1)<=20),
 blob_id uuid not null, created_at timestamptz not null default now(),
 unique(tree_id,path),
 foreign key(repository_id,tree_id) references public.repository_trees(repository_id,id) on delete cascade,
 foreign key(repository_id,blob_id) references public.repository_blobs(repository_id,id) on delete restrict
);
create index repository_tree_entries_repo_tree_idx on public.repository_tree_entries(repository_id,tree_id);
create index repository_tree_entries_blob_idx on public.repository_tree_entries(repository_id,blob_id);

create table public.repository_commits (
 id uuid primary key default gen_random_uuid(), repository_id uuid not null, branch_id uuid not null,
 parent_commit_id uuid, tree_id uuid not null,
 message text not null check(char_length(message) between 1 and 2000),
 author_id uuid not null references auth.users(id) on delete restrict,
 committed_at timestamptz not null default now(),
 unique(repository_id,id),
 foreign key(repository_id,branch_id) references public.repository_branches(repository_id,id) on delete cascade,
 foreign key(repository_id,tree_id) references public.repository_trees(repository_id,id) on delete restrict,
 foreign key(repository_id,parent_commit_id) references public.repository_commits(repository_id,id) on delete restrict
);
create index repository_commits_repo_date_idx on public.repository_commits(repository_id,committed_at desc);
create index repository_commits_parent_idx on public.repository_commits(repository_id,parent_commit_id);
create index repository_branches_head_idx on public.repository_branches(head_commit_id);

create or replace function private.ensure_repository_default_branch()
returns trigger language plpgsql security definer set search_path=pg_catalog,public
as $$
begin
 insert into public.repository_branches(repository_id,name,is_default)
 values(new.id,coalesce(nullif(new.default_branch,''),'main'),true);
 return new;
end;
$$;
revoke all on function private.ensure_repository_default_branch() from public,anon,authenticated;
create trigger repositories_create_default_branch after insert on public.repositories
for each row execute function private.ensure_repository_default_branch();

insert into public.repository_branches(repository_id,name,is_default)
select r.id,coalesce(nullif(r.default_branch,''),'main'),true from public.repositories r
on conflict(repository_id,name) do update set is_default=true;

create or replace function public.create_repository_commit(
 p_repository_id uuid,p_branch_name text,p_message text,p_expected_head uuid,p_changes jsonb
) returns uuid language plpgsql security invoker
set search_path=pg_catalog,public,storage
as $$
declare
 u uuid:=auth.uid(); b public.repository_branches%rowtype; t uuid; cmt uuid;
 ch jsonb; p text; act text; h text; sz bigint; total_sz bigint; mt text; blob uuid; obj_path text;
begin
 if u is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if p_message is null or char_length(trim(p_message)) not between 1 and 2000 then
  raise exception 'Commit message must contain 1 to 2000 characters' using errcode='22023'; end if;
 if p_changes is null or jsonb_typeof(p_changes)<>'array' or jsonb_array_length(p_changes)>100 then
  raise exception 'Changes must be an array containing at most 100 files' using errcode='22023'; end if;
 if not exists(select 1 from public.repositories r where r.id=p_repository_id and r.owner_id=u) then
  raise exception 'Repository not found or write access denied' using errcode='42501'; end if;
 select * into b from public.repository_branches where repository_id=p_repository_id and name=p_branch_name for update;
 if not found then raise exception 'Branch not found' using errcode='P0002'; end if;
 if b.head_commit_id is distinct from p_expected_head then
  raise exception 'Branch head changed; refresh before committing' using errcode='40001'; end if;
 if exists(select 1 from jsonb_array_elements(p_changes) x group by x->>'path' having count(*)>1) then
  raise exception 'Duplicate paths in commit changes' using errcode='22023'; end if;
 select coalesce(sum((x->>'size_bytes')::bigint),0) into total_sz from jsonb_array_elements(p_changes) x
 where coalesce(x->>'action','upsert')='upsert';
 if total_sz>104857600 then raise exception 'Upload batch exceeds 100 MiB' using errcode='22023'; end if;

 insert into public.repository_trees(repository_id) values(p_repository_id) returning id into t;
 if b.head_commit_id is not null then
  insert into public.repository_tree_entries(repository_id,tree_id,path,blob_id)
  select e.repository_id,t,e.path,e.blob_id
  from public.repository_commits cm join public.repository_tree_entries e
   on e.repository_id=cm.repository_id and e.tree_id=cm.tree_id
  where cm.repository_id=p_repository_id and cm.id=b.head_commit_id
   and not exists(select 1 from jsonb_array_elements(p_changes) x
    where x->>'path'=e.path and coalesce(x->>'action','upsert')='delete');
 end if;
 for ch in select value from jsonb_array_elements(p_changes) loop
  p:=ch->>'path'; act:=coalesce(ch->>'action','upsert');
  if p is null or octet_length(p) not between 1 and 1024 or position(chr(92) in p)>0
   or p ~ '(^/|/$|//|(^|/)\.\.?(/|$)|^[A-Za-z]:|[[:cntrl:]])'
   or array_length(string_to_array(p,'/'),1)>20 then
   raise exception 'Invalid repository path' using errcode='22023'; end if;
  if act='delete' then continue;
  elsif act<>'upsert' then raise exception 'Unsupported change action' using errcode='22023'; end if;
  h:=ch->>'sha256'; sz:=(ch->>'size_bytes')::bigint;
  mt:=coalesce(nullif(ch->>'mime_type',''),'application/octet-stream');
  if h is null or h !~ '^[a-f0-9]{64}$' or sz is null or sz<0 or sz>52428800 or char_length(mt)>255 then
   raise exception 'Invalid blob metadata for path %',p using errcode='22023'; end if;
  obj_path:=p_repository_id::text||'/'||h;
  if not exists(select 1 from storage.objects o where o.bucket_id='repository-blobs' and o.name=obj_path) then
   raise exception 'Uploaded blob is missing for path %',p using errcode='22023'; end if;
  insert into public.repository_blobs(repository_id,sha256,size_bytes,mime_type,storage_path)
  values(p_repository_id,h,sz,mt,obj_path) on conflict(repository_id,sha256) do nothing;
  blob:=null;
  select id into blob from public.repository_blobs
   where repository_id=p_repository_id and sha256=h and size_bytes=sz and storage_path=obj_path;
  if blob is null then raise exception 'Blob hash exists with conflicting metadata' using errcode='22023'; end if;
  insert into public.repository_tree_entries(repository_id,tree_id,path,blob_id)
  values(p_repository_id,t,p,blob) on conflict(tree_id,path) do update set blob_id=excluded.blob_id;
 end loop;
 insert into public.repository_commits(repository_id,branch_id,parent_commit_id,tree_id,message,author_id)
 values(p_repository_id,b.id,b.head_commit_id,t,trim(p_message),u) returning id into cmt;
 update public.repository_branches set head_commit_id=cmt,updated_at=now() where id=b.id;
 return cmt;
end;
$$;
revoke all on function public.create_repository_commit(uuid,text,text,uuid,jsonb) from public,anon;
grant execute on function public.create_repository_commit(uuid,text,text,uuid,jsonb) to authenticated;

alter table public.repository_branches enable row level security;
alter table public.repository_trees enable row level security;
alter table public.repository_blobs enable row level security;
alter table public.repository_tree_entries enable row level security;
alter table public.repository_commits enable row level security;

create policy "Visible repository branches are readable" on public.repository_branches for select to anon,authenticated
using(exists(select 1 from public.repositories r where r.id=repository_id and (r.visibility='public' or r.owner_id=(select auth.uid()))));
create policy "Owners create repository branches" on public.repository_branches for insert to authenticated
with check(exists(select 1 from public.repositories r where r.id=repository_id and r.owner_id=(select auth.uid())));
create policy "Owners update repository branches" on public.repository_branches for update to authenticated
using(exists(select 1 from public.repositories r where r.id=repository_id and r.owner_id=(select auth.uid())))
with check(exists(select 1 from public.repositories r where r.id=repository_id and r.owner_id=(select auth.uid())));

create policy "Visible repository trees are readable" on public.repository_trees for select to anon,authenticated
using(exists(select 1 from public.repositories r where r.id=repository_id and (r.visibility='public' or r.owner_id=(select auth.uid()))));
create policy "Owners create repository trees" on public.repository_trees for insert to authenticated
with check(exists(select 1 from public.repositories r where r.id=repository_id and r.owner_id=(select auth.uid())));

create policy "Visible repository blobs are readable" on public.repository_blobs for select to anon,authenticated
using(exists(select 1 from public.repositories r where r.id=repository_id and (r.visibility='public' or r.owner_id=(select auth.uid()))));
create policy "Owners create repository blobs" on public.repository_blobs for insert to authenticated
with check(exists(select 1 from public.repositories r where r.id=repository_id and r.owner_id=(select auth.uid())));

create policy "Visible repository tree entries are readable" on public.repository_tree_entries for select to anon,authenticated
using(exists(select 1 from public.repositories r where r.id=repository_id and (r.visibility='public' or r.owner_id=(select auth.uid()))));
create policy "Owners add entries to uncommitted trees" on public.repository_tree_entries for insert to authenticated
with check(exists(select 1 from public.repositories r where r.id=repository_id and r.owner_id=(select auth.uid()))
 and not exists(select 1 from public.repository_commits cm where cm.repository_id=repository_tree_entries.repository_id
 and cm.tree_id=repository_tree_entries.tree_id));

create policy "Visible repository commits are readable" on public.repository_commits for select to anon,authenticated
using(exists(select 1 from public.repositories r where r.id=repository_id and (r.visibility='public' or r.owner_id=(select auth.uid()))));
create policy "Owners create repository commits" on public.repository_commits for insert to authenticated
with check(author_id=(select auth.uid()) and exists(select 1 from public.repositories r where r.id=repository_id and r.owner_id=(select auth.uid())));

grant select on public.repository_branches,public.repository_trees,public.repository_blobs,public.repository_tree_entries,public.repository_commits to anon,authenticated;
grant insert,update on public.repository_branches to authenticated;
grant insert on public.repository_trees,public.repository_blobs,public.repository_tree_entries,public.repository_commits to authenticated;

insert into storage.buckets(id,name,public,file_size_limit)
values('repository-blobs','repository-blobs',false,52428800)
on conflict(id) do update set public=false,file_size_limit=52428800;
drop policy if exists "Repository blob objects are readable when repository is visible" on storage.objects;
drop policy if exists "Repository owners upload blob objects" on storage.objects;
drop policy if exists "Repository owners update blob objects" on storage.objects;
drop policy if exists "Repository owners delete blob objects" on storage.objects;
create policy "Repository blob objects are readable when repository is visible" on storage.objects for select to anon,authenticated
using(bucket_id='repository-blobs' and exists(select 1 from public.repositories r
 where r.id::text=split_part(storage.objects.name,'/',1) and (r.visibility='public' or r.owner_id=(select auth.uid()))));
create policy "Repository owners upload blob objects" on storage.objects for insert to authenticated
with check(bucket_id='repository-blobs' and split_part(storage.objects.name,'/',2) ~ '^[a-f0-9]{64}$'
 and array_length(string_to_array(storage.objects.name,'/'),1)=2
 and exists(select 1 from public.repositories r where r.id::text=split_part(storage.objects.name,'/',1) and r.owner_id=(select auth.uid())));
create policy "Repository owners update blob objects" on storage.objects for update to authenticated
using(bucket_id='repository-blobs' and exists(select 1 from public.repositories r
 where r.id::text=split_part(storage.objects.name,'/',1) and r.owner_id=(select auth.uid())))
with check(bucket_id='repository-blobs' and split_part(storage.objects.name,'/',2) ~ '^[a-f0-9]{64}$'
 and array_length(string_to_array(storage.objects.name,'/'),1)=2
 and exists(select 1 from public.repositories r where r.id::text=split_part(storage.objects.name,'/',1) and r.owner_id=(select auth.uid())));
create policy "Repository owners delete blob objects" on storage.objects for delete to authenticated
using(bucket_id='repository-blobs' and exists(select 1 from public.repositories r
 where r.id::text=split_part(storage.objects.name,'/',1) and r.owner_id=(select auth.uid())));
