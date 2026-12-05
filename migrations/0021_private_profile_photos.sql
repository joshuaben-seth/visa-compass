CREATE TABLE member_avatars (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  object_key TEXT NOT NULL UNIQUE,
  source TEXT NOT NULL CHECK(source IN ('upload','google'))
);
CREATE TABLE pending_avatar_objects (
  object_key TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);
CREATE INDEX pending_avatars_by_time ON pending_avatar_objects(created_at);
