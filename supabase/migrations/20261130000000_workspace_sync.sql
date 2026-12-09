create table public.base_workspaces (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  workspace_id text not null check (workspace_id ~ '^[a-z0-9]{21}$'),
  revision uuid not null default gen_random_uuid(),
  name text not null,
  snapshot jsonb not null,
  primary key (owner_id, workspace_id),
  check (snapshot->'workspace'->>'id' is not distinct from workspace_id),
  check (snapshot->'workspace'->>'name' is not distinct from name)
);

alter table public.base_workspaces enable row level security;
revoke all on public.base_workspaces from anon, authenticated;
grant select, insert on public.base_workspaces to authenticated;
grant update (revision, name, snapshot) on public.base_workspaces to authenticated;

create policy "Read own workspaces" on public.base_workspaces
  for select to authenticated using ((select auth.uid()) = owner_id);
create policy "Create own workspaces" on public.base_workspaces
  for insert to authenticated with check ((select auth.uid()) = owner_id);
create policy "Update own workspaces" on public.base_workspaces
  for update to authenticated using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

insert into storage.buckets (id, name, public)
values ('base-files', 'base-files', false);

create policy "Read own Base files" on storage.objects
  for select to authenticated using (
    bucket_id = 'base-files' and (storage.foldername(name))[1] = (select auth.uid())::text
  );
create policy "Upload own Base files" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'base-files' and name ~ ('^' || (select auth.uid())::text || '/[0-9a-f]{64}$')
  );
