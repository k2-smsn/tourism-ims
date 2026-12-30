-- FILES
-- Every private file has a row here, and a record that needs one points to it. So the database refuses to forget a file
-- that is still in use, and a file without a record is found without looking through the storage.
CREATE TABLE files (
  key text PRIMARY KEY,
  -- Empty while a record points to the file.
  unused_since timestamptz
);
INSERT INTO files (key) SELECT file_key FROM payment_proofs UNION SELECT file_key FROM traveler_documents;

-- One file belongs to one record. The rule also makes it quick to see whether a file is in use.
ALTER TABLE payment_proofs ADD UNIQUE (file_key), ADD FOREIGN KEY (file_key) REFERENCES files (key);
ALTER TABLE traveler_documents ADD FOREIGN KEY (file_key) REFERENCES files (key);

-- The search for forgotten files looks only at these.
CREATE INDEX files_unused ON files (unused_since) WHERE unused_since IS NOT NULL;
