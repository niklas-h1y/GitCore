-- Cover repository_commits foreign keys.
create index repository_commits_author_idx on public.repository_commits(author_id);
create index repository_commits_repo_branch_idx on public.repository_commits(repository_id,branch_id);
create index repository_commits_repo_tree_idx on public.repository_commits(repository_id,tree_id);
