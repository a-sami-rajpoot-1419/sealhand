-- The privacy policy says what the browser extension sends and keeps.
alter table app.legal_documents no force row level security;
insert into app.legal_documents (id, version, sha256, needs_agreement) values
  ('privacy', '2026-12-29', 'bc11821ba75619b9d986df8c23024cff47583ca6e22f660878ccaec8bf128f95', false);
alter table app.legal_documents force row level security;
