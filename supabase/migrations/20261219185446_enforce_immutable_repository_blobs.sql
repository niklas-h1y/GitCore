-- Blob objects are immutable after upload. Garbage collection will be a controlled server-side task.
drop policy if exists "Repository owners update blob objects" on storage.objects;
drop policy if exists "Repository owners delete blob objects" on storage.objects;

create or replace function private.validate_repository_branch_head()
returns trigger language plpgsql security invoker set search_path=pg_catalog,public
as $$
begin
 if new.head_commit_id is not null and not exists(
  select 1 from public.repository_commits c
  where c.repository_id=new.repository_id and c.id=new.head_commit_id
 ) then
  raise exception 'Branch head must reference a commit in the same repository' using errcode='23503';
 end if;
 return new;
end;
$$;
revoke all on function private.validate_repository_branch_head() from public,anon,authenticated;
create trigger repository_branch_head_guard
before insert or update of repository_id,head_commit_id on public.repository_branches
for each row execute function private.validate_repository_branch_head();
