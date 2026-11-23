CREATE TABLE IF NOT EXISTS platform_connections (
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  connection_id TEXT NOT NULL UNIQUE,
  debug_port INTEGER NOT NULL UNIQUE,
  enabled INTEGER NOT NULL DEFAULT 1,
  handle TEXT NOT NULL DEFAULT '', expected_id TEXT NOT NULL DEFAULT '',
  identity_id TEXT, identity_name TEXT,
  status TEXT NOT NULL DEFAULT 'configured', error TEXT, checked_at TEXT, collected_at TEXT,
  schedule TEXT NOT NULL DEFAULT '{"enabled":false,"times":["10:00"]}', last_slot TEXT,
  PRIMARY KEY(account_id,provider)
);
CREATE TABLE IF NOT EXISTS platform_followers (
  connection_id TEXT NOT NULL REFERENCES platform_connections(connection_id) ON DELETE CASCADE,
  day TEXT NOT NULL, total INTEGER NOT NULL, gain INTEGER, loss INTEGER,
  source TEXT NOT NULL, collected_at TEXT NOT NULL,
  PRIMARY KEY(connection_id,day)
);
CREATE TABLE IF NOT EXISTS platform_collection_attempts (
  connection_id TEXT NOT NULL REFERENCES platform_connections(connection_id) ON DELETE CASCADE,
  started_at INTEGER NOT NULL,
  PRIMARY KEY(connection_id,started_at)
);
CREATE TABLE IF NOT EXISTS platform_works (
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  connection_id TEXT NOT NULL REFERENCES platform_connections(connection_id) ON DELETE CASCADE,
  provider TEXT NOT NULL, work_id TEXT NOT NULL, title TEXT NOT NULL, url TEXT NOT NULL,
  published_at TEXT, active INTEGER NOT NULL DEFAULT 1, extra TEXT NOT NULL DEFAULT '{}',
  PRIMARY KEY(connection_id,work_id)
);
CREATE TABLE IF NOT EXISTS platform_work_samples (
  connection_id TEXT NOT NULL, work_id TEXT NOT NULL, collected_at TEXT NOT NULL,
  views INTEGER, likes INTEGER, comments INTEGER, favorites INTEGER, shares INTEGER,
  PRIMARY KEY(connection_id,work_id,collected_at),
  FOREIGN KEY(connection_id,work_id) REFERENCES platform_works(connection_id,work_id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS publish_projects (
  id TEXT PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  directory TEXT NOT NULL, name TEXT NOT NULL, bundle TEXT NOT NULL, fill_at TEXT,
  auto_fill INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(account_id,directory)
);
CREATE TABLE IF NOT EXISTS publish_platform_tasks (
  project_id TEXT NOT NULL REFERENCES publish_projects(id) ON DELETE CASCADE,
  provider TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'planned', detail TEXT NOT NULL DEFAULT '',
  url TEXT, updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(project_id,provider)
);
