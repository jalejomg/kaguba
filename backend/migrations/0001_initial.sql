PRAGMA foreign_keys = ON;

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  google_subject TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  email TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE dictionaries (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  source_language TEXT NOT NULL,
  target_language TEXT NOT NULL,
  admin_user_id TEXT REFERENCES users(id),
  revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0)
);
INSERT INTO dictionaries (id,name,source_language,target_language)
VALUES ('kogui-es','Diccionario Kogui/Español','kogui','es');

CREATE TABLE dictionary_users (
  dictionary_id TEXT NOT NULL REFERENCES dictionaries(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  joined_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (dictionary_id,user_id)
);
CREATE TABLE dictionary_editors (
  dictionary_id TEXT NOT NULL REFERENCES dictionaries(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  PRIMARY KEY (dictionary_id,user_id),
  FOREIGN KEY (dictionary_id,user_id) REFERENCES dictionary_users(dictionary_id,user_id)
);
CREATE TABLE membership_audit (
  id TEXT PRIMARY KEY,
  dictionary_id TEXT NOT NULL REFERENCES dictionaries(id),
  actor_id TEXT NOT NULL REFERENCES users(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  action TEXT NOT NULL CHECK (action IN ('grant','revoke')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE entries (
  id TEXT PRIMARY KEY,
  dictionary_id TEXT NOT NULL REFERENCES dictionaries(id),
  word TEXT NOT NULL CHECK (length(word) BETWEEN 1 AND 200),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (dictionary_id,id)
);
CREATE TABLE translations (
  id TEXT PRIMARY KEY,
  dictionary_id TEXT NOT NULL,
  entry_id TEXT NOT NULL,
  text TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 4000),
  normalized TEXT NOT NULL,
  FOREIGN KEY (dictionary_id,entry_id) REFERENCES entries(dictionary_id,id),
  UNIQUE (dictionary_id,entry_id,normalized)
);

CREATE TABLE proposals (
  id TEXT PRIMARY KEY,
  dictionary_id TEXT NOT NULL REFERENCES dictionaries(id),
  author_id TEXT NOT NULL REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','applied','closed')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  resolved_at TEXT,
  closed_by TEXT REFERENCES users(id),
  closure_reason TEXT,
  UNIQUE (dictionary_id,id)
);
CREATE INDEX proposals_by_status ON proposals(dictionary_id,status,created_at);
CREATE INDEX proposals_by_author ON proposals(dictionary_id,author_id,created_at);
CREATE TABLE proposal_versions (
  dictionary_id TEXT NOT NULL,
  proposal_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  operation TEXT NOT NULL CHECK (operation IN ('create_entry','update_word','add_translation','update_translation')),
  entry_id TEXT,
  base_version INTEGER,
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
  base_json TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (dictionary_id,proposal_id,version),
  FOREIGN KEY (dictionary_id,proposal_id) REFERENCES proposals(dictionary_id,id),
  FOREIGN KEY (dictionary_id,entry_id) REFERENCES entries(dictionary_id,id)
);
CREATE TABLE reviews (
  dictionary_id TEXT NOT NULL,
  proposal_id TEXT NOT NULL,
  proposal_version INTEGER NOT NULL,
  reviewer_id TEXT NOT NULL REFERENCES users(id),
  decision TEXT NOT NULL CHECK (decision IN ('approve','deny')),
  reason TEXT,
  suggested_change TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (dictionary_id,proposal_id,proposal_version,reviewer_id),
  FOREIGN KEY (dictionary_id,proposal_id,proposal_version)
    REFERENCES proposal_versions(dictionary_id,proposal_id,version)
);
CREATE TRIGGER review_insert_guard BEFORE INSERT ON reviews BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM proposals p JOIN dictionaries d ON d.id=p.dictionary_id
    WHERE p.dictionary_id=NEW.dictionary_id AND p.id=NEW.proposal_id
      AND p.version=NEW.proposal_version AND p.status='open' AND p.author_id<>NEW.reviewer_id
      AND (d.admin_user_id=NEW.reviewer_id OR EXISTS (
        SELECT 1 FROM dictionary_editors e WHERE e.dictionary_id=d.id AND e.user_id=NEW.reviewer_id))
  ) THEN RAISE(ABORT,'review_forbidden_or_stale') END;
END;
CREATE TRIGGER review_update_guard BEFORE UPDATE ON reviews BEGIN
  SELECT CASE WHEN NEW.dictionary_id<>OLD.dictionary_id OR NEW.proposal_id<>OLD.proposal_id
    OR NEW.proposal_version<>OLD.proposal_version OR NEW.reviewer_id<>OLD.reviewer_id
    OR NOT EXISTS (
      SELECT 1 FROM proposals p JOIN dictionaries d ON d.id=p.dictionary_id
      WHERE p.dictionary_id=NEW.dictionary_id AND p.id=NEW.proposal_id
        AND p.version=NEW.proposal_version AND p.status='open' AND p.author_id<>NEW.reviewer_id
        AND (d.admin_user_id=NEW.reviewer_id OR EXISTS (
          SELECT 1 FROM dictionary_editors e WHERE e.dictionary_id=d.id AND e.user_id=NEW.reviewer_id))
    ) THEN RAISE(ABORT,'review_forbidden_or_stale') END;
END;

-- Inserting a change is the only application path that mutates the official dictionary.
-- The trigger validates permissions and versions inside the same transaction.
CREATE TABLE applied_changes (
  id TEXT PRIMARY KEY,
  dictionary_id TEXT NOT NULL REFERENCES dictionaries(id),
  actor_id TEXT NOT NULL REFERENCES users(id),
  proposal_id TEXT,
  proposal_version INTEGER,
  operation TEXT NOT NULL CHECK (operation IN ('create_entry','update_word','add_translation','update_translation')),
  entry_id TEXT NOT NULL,
  base_version INTEGER,
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
  revision INTEGER,
  entry_json TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (dictionary_id,revision),
  FOREIGN KEY (dictionary_id,proposal_id) REFERENCES proposals(dictionary_id,id)
);
CREATE TRIGGER apply_change_guard BEFORE INSERT ON applied_changes BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM dictionaries d WHERE d.id=NEW.dictionary_id
      AND (d.admin_user_id=NEW.actor_id OR EXISTS (
        SELECT 1 FROM dictionary_editors e WHERE e.dictionary_id=d.id AND e.user_id=NEW.actor_id))
  ) THEN RAISE(ABORT,'change_forbidden') END;
  SELECT CASE WHEN NEW.proposal_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM proposals p
    JOIN proposal_versions v ON v.dictionary_id=p.dictionary_id AND v.proposal_id=p.id AND v.version=p.version
    JOIN dictionaries d ON d.id=p.dictionary_id
    JOIN reviews r ON r.dictionary_id=p.dictionary_id AND r.proposal_id=p.id
      AND r.proposal_version=p.version AND r.reviewer_id=NEW.actor_id AND r.decision='approve'
    WHERE p.dictionary_id=NEW.dictionary_id AND p.id=NEW.proposal_id
      AND p.version=NEW.proposal_version AND p.status='open' AND p.author_id<>NEW.actor_id
      AND v.operation=NEW.operation AND v.payload_json=NEW.payload_json
      AND v.base_version IS NEW.base_version
      AND (v.operation='create_entry' OR v.entry_id=NEW.entry_id)
      AND (d.admin_user_id=NEW.actor_id OR (
        SELECT count(*) FROM reviews a JOIN dictionary_editors e
          ON e.dictionary_id=a.dictionary_id AND e.user_id=a.reviewer_id
        WHERE a.dictionary_id=p.dictionary_id AND a.proposal_id=p.id
          AND a.proposal_version=p.version AND a.decision='approve' AND a.reviewer_id<>p.author_id
      ) >= 2)
  ) THEN RAISE(ABORT,'approval_not_satisfied') END;
  SELECT CASE WHEN NEW.operation<>'create_entry' AND NOT EXISTS (
    SELECT 1 FROM entries e WHERE e.dictionary_id=NEW.dictionary_id
      AND e.id=NEW.entry_id AND e.version=NEW.base_version
  ) THEN RAISE(ABORT,'entry_conflict') END;
  SELECT CASE WHEN NEW.operation='update_translation' AND NOT EXISTS (
    SELECT 1 FROM translations t WHERE t.dictionary_id=NEW.dictionary_id
      AND t.entry_id=NEW.entry_id AND t.id=json_extract(NEW.payload_json,'$.translationId')
  ) THEN RAISE(ABORT,'translation_conflict') END;
END;
CREATE TRIGGER apply_change AFTER INSERT ON applied_changes BEGIN
  INSERT INTO entries(id,dictionary_id,word)
    SELECT NEW.entry_id,NEW.dictionary_id,json_extract(NEW.payload_json,'$.word')
    WHERE NEW.operation='create_entry';
  INSERT INTO translations(id,dictionary_id,entry_id,text,normalized)
    SELECT json_extract(t.value,'$.id'),NEW.dictionary_id,NEW.entry_id,
      json_extract(t.value,'$.text'),json_extract(t.value,'$.normalized')
    FROM json_each(NEW.payload_json,'$.translations') t WHERE NEW.operation='create_entry';
  INSERT INTO translations(id,dictionary_id,entry_id,text,normalized)
    SELECT json_extract(NEW.payload_json,'$.translation.id'),NEW.dictionary_id,NEW.entry_id,
      json_extract(NEW.payload_json,'$.translation.text'),json_extract(NEW.payload_json,'$.translation.normalized')
    WHERE NEW.operation='add_translation';
  UPDATE translations SET text=json_extract(NEW.payload_json,'$.text'),
      normalized=json_extract(NEW.payload_json,'$.normalized')
    WHERE NEW.operation='update_translation' AND dictionary_id=NEW.dictionary_id
      AND entry_id=NEW.entry_id AND id=json_extract(NEW.payload_json,'$.translationId');
  UPDATE entries SET
      word=CASE WHEN NEW.operation='update_word' THEN json_extract(NEW.payload_json,'$.word') ELSE word END,
      version=version+1, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
    WHERE NEW.operation<>'create_entry' AND dictionary_id=NEW.dictionary_id AND id=NEW.entry_id;
  UPDATE dictionaries SET revision=revision+1 WHERE id=NEW.dictionary_id;
  UPDATE applied_changes SET
    revision=(SELECT revision FROM dictionaries WHERE id=NEW.dictionary_id),
    entry_json=(
      SELECT json_object('id',e.id,'word',e.word,'version',e.version,'translations',
        json((SELECT json_group_array(json_object('id',t.id,'text',t.text))
          FROM (SELECT id,text FROM translations
            WHERE dictionary_id=NEW.dictionary_id AND entry_id=NEW.entry_id ORDER BY id) t)))
      FROM entries e WHERE e.dictionary_id=NEW.dictionary_id AND e.id=NEW.entry_id
    )
    WHERE id=NEW.id;
  UPDATE proposals SET status='applied',resolved_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
    WHERE NEW.proposal_id IS NOT NULL AND dictionary_id=NEW.dictionary_id AND id=NEW.proposal_id;
END;

CREATE TABLE oauth_flows (
  state_hash TEXT PRIMARY KEY,
  verifier TEXT NOT NULL,
  nonce TEXT NOT NULL,
  dictionary_id TEXT NOT NULL REFERENCES dictionaries(id),
  expires_at INTEGER NOT NULL
);
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_expiry ON sessions(expires_at);
CREATE TABLE rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
