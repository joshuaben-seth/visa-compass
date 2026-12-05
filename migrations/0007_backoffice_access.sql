CREATE TABLE backoffice_admins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  owner INTEGER NOT NULL DEFAULT 0 CHECK (owner IN (0,1))
);
CREATE UNIQUE INDEX sole_backoffice_owner ON backoffice_admins(owner) WHERE owner=1;
INSERT INTO backoffice_admins(email,owner) VALUES ('joshuabenseth@gmail.com',1);
ALTER TABLE sessions ADD COLUMN verified_email TEXT;
ALTER TABLE staff_invites ADD COLUMN owner_issued INTEGER NOT NULL DEFAULT 0;
