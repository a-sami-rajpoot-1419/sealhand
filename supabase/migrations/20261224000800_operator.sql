-- Texts that name an independent developer as the operator, without a postal address.

alter table app.legal_documents no force row level security;
insert into app.legal_documents (id, version, sha256, needs_agreement) values
  ('terms', '2026-12-24', '284e8295dced0014436a5ab85b6d37f13e1064aaf7d68512341fbef511f3ed1a', true),
  ('privacy', '2026-12-24', '7478a088603edcd5aaaf02237a571a554f5a3402a0fe4fc8d7a87ebac9c165ee', false),
  ('takedown', '2026-12-24', 'e6aa36a787712c4684e098e0f1d213b7431bdfdf0bc298e0ed3771586785c98d', false);
alter table app.legal_documents force row level security;
