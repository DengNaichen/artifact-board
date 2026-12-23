CREATE TABLE ap_attachment_blobs (
  attachment_id TEXT PRIMARY KEY REFERENCES ap_attachments(id),
  data BLOB NOT NULL
);
