-- The existing OAuth table remains readable by the previous Worker.
CREATE TABLE platform_oauth_flows (
  state_hash TEXT PRIMARY KEY NOT NULL,
  verifier TEXT NOT NULL,
  nonce TEXT NOT NULL,
  dictionary_id TEXT REFERENCES dictionaries(id),
  return_path TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX platform_oauth_expiry ON platform_oauth_flows(expires_at);

CREATE TABLE platform_admins (
  singleton INTEGER PRIMARY KEY CHECK (singleton=1),
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id)
);

CREATE TABLE platform_audit (
  id TEXT PRIMARY KEY NOT NULL,
  actor_id TEXT NOT NULL REFERENCES users(id),
  action TEXT NOT NULL,
  target_id TEXT NOT NULL,
  details TEXT NOT NULL CHECK (json_valid(details)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX platform_audit_recent ON platform_audit(created_at DESC,id DESC);

CREATE TRIGGER platform_admin_audit AFTER INSERT ON platform_admins BEGIN
  INSERT INTO platform_audit(id,actor_id,action,target_id,details)
    VALUES (lower(hex(randomblob(16))),NEW.user_id,'bootstrap',NEW.user_id,'{"method":"operator"}');
END;

ALTER TABLE languages ADD COLUMN name_key TEXT;
ALTER TABLE languages ADD COLUMN search_key TEXT;
UPDATE languages SET name_key=CASE id WHEN 'es' THEN 'español' WHEN 'kogui' THEN 'kogui' ELSE lower(display_name) END;
UPDATE languages SET search_key=CASE id WHEN 'es' THEN 'espanol' ELSE name_key END;
CREATE UNIQUE INDEX languages_by_name_key ON languages(name_key);
CREATE INDEX dictionaries_by_status_slug ON dictionaries(status,slug);
CREATE INDEX users_by_verified_email ON users(lower(email)) WHERE email IS NOT NULL;

CREATE TABLE dictionary_requests (
  id TEXT PRIMARY KEY NOT NULL,
  applicant_id TEXT NOT NULL REFERENCES users(id),
  primary_language_id TEXT REFERENCES languages(id),
  primary_name TEXT,
  primary_name_key TEXT,
  primary_description TEXT,
  target_language_id TEXT REFERENCES languages(id),
  target_name TEXT,
  target_name_key TEXT,
  target_description TEXT,
  primary_key TEXT GENERATED ALWAYS AS (coalesce('id:'||primary_language_id,'name:'||primary_name_key)) VIRTUAL NOT NULL,
  target_key TEXT GENERATED ALWAYS AS (coalesce('id:'||target_language_id,'name:'||target_name_key)) VIRTUAL NOT NULL,
  explanation TEXT NOT NULL CHECK (length(explanation) BETWEEN 1 AND 4000),
  whatsapp TEXT CHECK (length(whatsapp) BETWEEN 1 AND 120),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  dictionary_id TEXT UNIQUE REFERENCES dictionaries(id),
  decided_by TEXT REFERENCES users(id),
  decision_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  decided_at TEXT,
  CHECK ((primary_language_id IS NOT NULL AND primary_name IS NULL AND primary_name_key IS NULL AND primary_description IS NULL)
    OR (primary_language_id IS NULL AND primary_name IS NOT NULL AND primary_name_key IS NOT NULL AND primary_description IS NOT NULL)),
  CHECK ((target_language_id IS NOT NULL AND target_name IS NULL AND target_name_key IS NULL AND target_description IS NULL)
    OR (target_language_id IS NULL AND target_name IS NOT NULL AND target_name_key IS NOT NULL AND target_description IS NOT NULL)),
  CHECK (primary_key<>target_key),
  CHECK ((status='pending' AND dictionary_id IS NULL AND decided_by IS NULL AND decided_at IS NULL AND decision_reason IS NULL)
    OR (status='approved' AND dictionary_id IS NOT NULL AND decided_by IS NOT NULL AND decided_at IS NOT NULL AND decision_reason IS NULL)
    OR (status='rejected' AND dictionary_id IS NULL AND decided_by IS NOT NULL AND decided_at IS NOT NULL AND length(decision_reason)>0
      AND decision_reason IS NOT NULL))
);
CREATE UNIQUE INDEX requests_pending_pair ON dictionary_requests(min(primary_key,target_key),max(primary_key,target_key)) WHERE status='pending';
CREATE INDEX requests_by_applicant ON dictionary_requests(applicant_id,created_at DESC,id DESC);
CREATE INDEX requests_by_status ON dictionary_requests(status,created_at,id);

ALTER TABLE dictionaries ADD COLUMN creation_request_id TEXT REFERENCES dictionary_requests(id);
CREATE UNIQUE INDEX dictionaries_by_creation_request ON dictionaries(creation_request_id) WHERE creation_request_id IS NOT NULL;

CREATE TRIGGER dictionary_request_available_pair BEFORE INSERT ON dictionary_requests BEGIN
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM dictionaries WHERE min(primary_language_id,target_language_id)=min(NEW.primary_language_id,NEW.target_language_id)
      AND max(primary_language_id,target_language_id)=max(NEW.primary_language_id,NEW.target_language_id)
  ) THEN RAISE(ABORT,'dictionary_pair_exists') END;
  SELECT CASE WHEN EXISTS (SELECT 1 FROM languages WHERE name_key IN (NEW.primary_name_key,NEW.target_name_key))
    THEN RAISE(ABORT,'registered_language_name') END;
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM (
      SELECT NEW.primary_key AS key UNION ALL SELECT 'name:'||name_key FROM languages WHERE id=NEW.primary_language_id
    ) p CROSS JOIN (
      SELECT NEW.target_key AS key UNION ALL SELECT 'name:'||name_key FROM languages WHERE id=NEW.target_language_id
    ) t JOIN dictionary_requests r ON r.status='pending'
      AND min(r.primary_key,r.target_key)=min(p.key,t.key)
      AND max(r.primary_key,r.target_key)=max(p.key,t.key)
  ) THEN RAISE(ABORT,'dictionary_pair_pending') END;
END;

CREATE TRIGGER dictionary_pending_pair BEFORE INSERT ON dictionaries BEGIN
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM (
      SELECT 'id:'||NEW.primary_language_id AS key UNION ALL SELECT 'name:'||name_key FROM languages WHERE id=NEW.primary_language_id
    ) p CROSS JOIN (
      SELECT 'id:'||NEW.target_language_id AS key UNION ALL SELECT 'name:'||name_key FROM languages WHERE id=NEW.target_language_id
    ) t JOIN dictionary_requests r ON r.status='pending' AND r.id IS NOT NEW.creation_request_id
      AND min(r.primary_key,r.target_key)=min(p.key,t.key)
      AND max(r.primary_key,r.target_key)=max(p.key,t.key)
  ) THEN RAISE(ABORT,'dictionary_pair_pending') END;
  SELECT CASE WHEN NEW.creation_request_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM dictionary_requests r WHERE r.id=NEW.creation_request_id AND r.status='pending'
      AND r.applicant_id=NEW.admin_user_id
      AND (r.primary_language_id IS NULL OR r.primary_language_id=NEW.primary_language_id)
      AND (r.target_language_id IS NULL OR r.target_language_id=NEW.target_language_id)
  ) THEN RAISE(ABORT,'dictionary_request_stale') END;
END;

CREATE TRIGGER proposal_active_insert BEFORE INSERT ON proposals
WHEN NOT EXISTS (SELECT 1 FROM dictionaries WHERE id=NEW.dictionary_id AND status='active') BEGIN
  SELECT RAISE(ABORT,'dictionary_suspended');
END;
CREATE TRIGGER proposal_active_update BEFORE UPDATE ON proposals
WHEN NOT EXISTS (SELECT 1 FROM dictionaries WHERE id=NEW.dictionary_id AND status='active') BEGIN
  SELECT RAISE(ABORT,'dictionary_suspended');
END;

-- Preserve the review and publication guards while adding global authority and lifecycle checks.
DROP TRIGGER review_insert_guard;
DROP TRIGGER review_update_guard;
DROP TRIGGER apply_change_guard;

CREATE TRIGGER review_insert_guard BEFORE INSERT ON reviews BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM proposals p JOIN dictionaries d ON d.id=p.dictionary_id
    WHERE p.dictionary_id=NEW.dictionary_id AND p.id=NEW.proposal_id
      AND d.status='active' AND p.version=NEW.proposal_version AND p.status='open' AND p.author_id<>NEW.reviewer_id
      AND (d.admin_user_id=NEW.reviewer_id OR EXISTS (SELECT 1 FROM platform_admins WHERE user_id=NEW.reviewer_id) OR EXISTS (
        SELECT 1 FROM dictionary_editors e WHERE e.dictionary_id=d.id AND e.user_id=NEW.reviewer_id))
  ) THEN RAISE(ABORT,'review_forbidden_or_stale') END;
END;
CREATE TRIGGER review_update_guard BEFORE UPDATE ON reviews BEGIN
  SELECT CASE WHEN NEW.dictionary_id<>OLD.dictionary_id OR NEW.proposal_id<>OLD.proposal_id
    OR NEW.proposal_version<>OLD.proposal_version OR NEW.reviewer_id<>OLD.reviewer_id
    OR NOT EXISTS (
      SELECT 1 FROM proposals p JOIN dictionaries d ON d.id=p.dictionary_id
      WHERE p.dictionary_id=NEW.dictionary_id AND p.id=NEW.proposal_id
        AND d.status='active' AND p.version=NEW.proposal_version AND p.status='open' AND p.author_id<>NEW.reviewer_id
        AND (d.admin_user_id=NEW.reviewer_id OR EXISTS (SELECT 1 FROM platform_admins WHERE user_id=NEW.reviewer_id) OR EXISTS (
          SELECT 1 FROM dictionary_editors e WHERE e.dictionary_id=d.id AND e.user_id=NEW.reviewer_id))
    ) THEN RAISE(ABORT,'review_forbidden_or_stale') END;
END;

CREATE TRIGGER apply_change_guard BEFORE INSERT ON applied_changes BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM dictionaries d WHERE d.id=NEW.dictionary_id AND d.status='active'
      AND (d.admin_user_id=NEW.actor_id OR EXISTS (SELECT 1 FROM platform_admins WHERE user_id=NEW.actor_id) OR EXISTS (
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
      AND (d.admin_user_id=NEW.actor_id OR EXISTS (SELECT 1 FROM platform_admins WHERE user_id=NEW.actor_id) OR (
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
