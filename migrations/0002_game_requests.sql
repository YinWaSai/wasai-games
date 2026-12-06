-- Visitor contact details are available only through the authenticated manage API.
CREATE TABLE IF NOT EXISTS game_requests (
  id TEXT PRIMARY KEY,
  game TEXT NOT NULL CHECK (length(game) BETWEEN 1 AND 120),
  contact_type TEXT NOT NULL CHECK (contact_type IN ('qq', 'wechat', 'email')),
  contact TEXT NOT NULL CHECK (length(contact) BETWEEN 1 AND 254),
  notes TEXT NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'replied')),
  created_at TEXT NOT NULL,
  reply_due_at TEXT NOT NULL,
  replied_at TEXT,
  source_hash TEXT,
  contact_hash TEXT
);

CREATE INDEX IF NOT EXISTS game_requests_status_created ON game_requests(status, created_at);
CREATE INDEX IF NOT EXISTS game_requests_created ON game_requests(created_at);
CREATE INDEX IF NOT EXISTS game_requests_source_created ON game_requests(source_hash, created_at);
CREATE INDEX IF NOT EXISTS game_requests_contact_created ON game_requests(contact_hash, created_at);

-- Source identifiers are HMAC digests, never raw IP addresses. Each successful
-- insertion removes digests older than 24 hours; request/contact text is retained
-- for the site owner to reply. Clearing digests does not delete the request.
CREATE TRIGGER IF NOT EXISTS game_requests_digest_cleanup
AFTER INSERT ON game_requests
BEGIN
  UPDATE game_requests SET source_hash = NULL, contact_hash = NULL
  WHERE created_at < strftime('%Y-%m-%dT%H:%M:%fZ', NEW.created_at, '-24 hours')
    AND (source_hash IS NOT NULL OR contact_hash IS NOT NULL);
END;
