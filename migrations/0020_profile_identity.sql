ALTER TABLE member_passports ADD COLUMN document_id TEXT REFERENCES documents(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX passport_document ON member_passports(document_id) WHERE document_id IS NOT NULL;
ALTER TABLE users ADD COLUMN chosen_name INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN google_photo TEXT;
CREATE TABLE profile_photos (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  jpeg BLOB NOT NULL
);
