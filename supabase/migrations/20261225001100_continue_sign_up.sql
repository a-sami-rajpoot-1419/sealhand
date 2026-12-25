-- The text about browser storage names what is new: an unfinished sign-up is remembered for a day.
alter table app.legal_documents no force row level security;
insert into app.legal_documents (id, version, sha256, needs_agreement) values
  ('cookies', '2026-12-27', '0b51a10b00a9ee9b551f57e2e88d4bab134c03f5e4c4d2a24f11a70a151e072f', false);
alter table app.legal_documents force row level security;
