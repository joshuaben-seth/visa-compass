CREATE TABLE pathway_images (
  id TEXT PRIMARY KEY,
  content BLOB NOT NULL
);
ALTER TABLE pathways ADD COLUMN image_id TEXT REFERENCES pathway_images(id);
