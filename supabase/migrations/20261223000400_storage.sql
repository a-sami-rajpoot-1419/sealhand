-- The private bucket that holds encrypted parts. Only the Worker's server key can reach it: there
-- are no storage policies, so every browser-facing key is refused.
do $$
begin
  if to_regclass('storage.buckets') is null then
    raise notice 'No Supabase Storage here, skipping the bucket';
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit)
  values ('ciphertext', 'ciphertext', false, 5 * 1024 * 1024)
  on conflict (id) do update
    set public = excluded.public, file_size_limit = excluded.file_size_limit;
end
$$;
