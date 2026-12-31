CREATE TABLE family_revisions (
  revision INTEGER PRIMARY KEY CHECK (revision > 0),
  request_key TEXT NOT NULL UNIQUE,
  write_nonce TEXT NOT NULL,
  saved_at TEXT NOT NULL,
  form_version TEXT NOT NULL,
  schema_version INTEGER NOT NULL CHECK (schema_version > 0),
  kind TEXT NOT NULL,
  perspective TEXT CHECK (perspective IN ('mother','author')),
  restored_from INTEGER REFERENCES family_revisions(revision),
  body_revision INTEGER NOT NULL REFERENCES family_revisions(revision),
  people_count INTEGER NOT NULL CHECK (people_count >= 0),
  chunk_count INTEGER NOT NULL CHECK (chunk_count > 0),
  byte_count INTEGER NOT NULL CHECK (byte_count > 0),
  checksum TEXT NOT NULL,
  CHECK ((restored_from IS NULL AND body_revision = revision)
         OR (restored_from IS NOT NULL AND restored_from < revision AND body_revision <= restored_from))
);
--> statement-breakpoint
CREATE TABLE family_parts (
  revision INTEGER NOT NULL REFERENCES family_revisions(revision),
  part_no INTEGER NOT NULL CHECK (part_no >= 0),
  payload TEXT NOT NULL,
  PRIMARY KEY(revision, part_no)
) WITHOUT ROWID;
--> statement-breakpoint
CREATE INDEX family_submitted ON family_revisions(revision) WHERE kind = 'submitted';
--> statement-breakpoint
CREATE TABLE family_research (
  revision INTEGER PRIMARY KEY CHECK (revision>0),
  request_key TEXT NOT NULL UNIQUE,
  saved_at TEXT NOT NULL,
  schema_version INTEGER NOT NULL CHECK (schema_version>0),
  report TEXT NOT NULL
);
