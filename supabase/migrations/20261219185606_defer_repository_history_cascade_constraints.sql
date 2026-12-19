-- Defer immutable-history references so deleting a repository can cascade all
-- of its metadata in one transaction without weakening normal commit immutability.
alter table public.repository_commits
 drop constraint repository_commits_repository_id_parent_commit_id_fkey,
 drop constraint repository_commits_repository_id_tree_id_fkey;
alter table public.repository_commits
 add constraint repository_commits_parent_deferred_fk
 foreign key(repository_id,parent_commit_id)
 references public.repository_commits(repository_id,id)
 deferrable initially deferred,
 add constraint repository_commits_tree_deferred_fk
 foreign key(repository_id,tree_id)
 references public.repository_trees(repository_id,id)
 deferrable initially deferred;

alter table public.repository_tree_entries
 drop constraint repository_tree_entries_repository_id_blob_id_fkey;
alter table public.repository_tree_entries
 add constraint repository_tree_entries_blob_deferred_fk
 foreign key(repository_id,blob_id)
 references public.repository_blobs(repository_id,id)
 deferrable initially deferred;
