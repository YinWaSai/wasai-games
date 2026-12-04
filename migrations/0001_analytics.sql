-- Anonymous browser events only. No IP addresses, credentials or full URLs are stored.
CREATE TABLE IF NOT EXISTS analytics_events (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('pageview', 'download')),
  path TEXT NOT NULL,
  visitor TEXT NOT NULL,
  slug TEXT NOT NULL DEFAULT '',
  referrer TEXT NOT NULL DEFAULT '',
  device TEXT NOT NULL CHECK (device IN ('mobile', 'tablet', 'desktop')),
  day TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS analytics_events_day_type ON analytics_events(day, type);

CREATE TABLE IF NOT EXISTS analytics_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- The first event of each China-time calendar day removes expired detail rows.
-- The trigger guard prevents repeated cleanup scans on every page view.
CREATE TRIGGER IF NOT EXISTS analytics_daily_cleanup
AFTER INSERT ON analytics_events
WHEN COALESCE((SELECT value FROM analytics_meta WHERE key = 'cleanup_day'), '') < NEW.day
BEGIN
  DELETE FROM analytics_events WHERE day < date(NEW.day, '-120 days');
  INSERT OR REPLACE INTO analytics_meta(key, value) VALUES ('cleanup_day', NEW.day);
END;

CREATE TRIGGER IF NOT EXISTS analytics_tracking_since
AFTER INSERT ON analytics_events
BEGIN
  INSERT OR IGNORE INTO analytics_meta(key, value) VALUES ('tracking_since', NEW.created_at);
END;
