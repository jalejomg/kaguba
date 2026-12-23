-- Existing forms are the revision-zero baseline for imports. No jobs predate this migration.
ALTER TABLE entries ADD COLUMN form_revision INTEGER NOT NULL DEFAULT 0 CHECK (form_revision>=0);
CREATE INDEX entries_import_by_word ON entries(dictionary_id,word_id,form_revision);
CREATE INDEX entries_import_by_spelling ON entries(dictionary_id,word,word_id);
CREATE INDEX dictionaries_import_sources ON dictionaries(primary_language_id,status,id);

-- Only spelling corrections need historical associations. Ordinary edits and imports
-- stay on the existing publication path. Interval ends are exclusive.
CREATE TABLE published_word_periods (
  dictionary_id TEXT NOT NULL,
  word_id INTEGER NOT NULL REFERENCES words(id),
  entry_id TEXT NOT NULL,
  first_revision INTEGER NOT NULL,
  end_revision INTEGER NOT NULL CHECK(end_revision>first_revision),
  PRIMARY KEY(dictionary_id,word_id,entry_id,first_revision),
  FOREIGN KEY(dictionary_id,entry_id) REFERENCES entries(dictionary_id,id)
) WITHOUT ROWID;

CREATE TRIGGER remember_published_word BEFORE UPDATE OF word ON entries
WHEN NEW.word IS NOT OLD.word AND OLD.word_id IS NOT NULL BEGIN
  INSERT INTO published_word_periods(dictionary_id,word_id,entry_id,first_revision,end_revision)
    VALUES(OLD.dictionary_id,OLD.word_id,OLD.id,OLD.form_revision,NEW.form_revision);
END;

DROP TRIGGER apply_change;
CREATE TRIGGER apply_change AFTER INSERT ON applied_changes BEGIN
  INSERT INTO entries(id,dictionary_id,word,word_id,form_revision)
    SELECT NEW.entry_id,NEW.dictionary_id,json_extract(NEW.payload_json,'$.word'),w.id,d.revision+1
    FROM dictionaries d LEFT JOIN words w
      ON w.language_id=d.primary_language_id AND w.form=json_extract(NEW.payload_json,'$.word')
    WHERE d.id=NEW.dictionary_id AND NEW.operation='create_entry';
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
      form_revision=CASE WHEN NEW.operation='update_word' AND word<>json_extract(NEW.payload_json,'$.word')
        THEN (SELECT revision+1 FROM dictionaries WHERE id=NEW.dictionary_id) ELSE form_revision END,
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

CREATE TABLE vocabulary_imports (
  dictionary_id TEXT NOT NULL REFERENCES dictionaries(id),
  id TEXT NOT NULL,
  source_id TEXT NOT NULL REFERENCES dictionaries(id) CHECK(source_id<>dictionary_id),
  started_by TEXT NOT NULL REFERENCES users(id),
  source_revision INTEGER NOT NULL CHECK(source_revision>=0),
  max_word_id INTEGER NOT NULL CHECK(max_word_id>=0),
  selected_json TEXT CHECK(selected_json IS NULL OR json_array_length(selected_json) BETWEEN 1 AND 100),
  cursor INTEGER NOT NULL DEFAULT 0 CHECK(cursor>=0 AND cursor<=max_word_id),
  imported INTEGER NOT NULL DEFAULT 0 CHECK(imported>=0),
  skipped INTEGER NOT NULL DEFAULT 0 CHECK(skipped>=0),
  complete INTEGER NOT NULL DEFAULT 0 CHECK(complete IN (0,1)),
  finished_at TEXT CHECK((finished_at IS NOT NULL)=complete),
  PRIMARY KEY(dictionary_id,id)
) WITHOUT ROWID;
CREATE INDEX vocabulary_imports_by_status ON vocabulary_imports(dictionary_id,complete,finished_at,id);

CREATE TABLE vocabulary_import_budget (
  id INTEGER PRIMARY KEY CHECK(id=1),
  utc_day TEXT NOT NULL,
  attempted INTEGER NOT NULL CHECK(attempted BETWEEN 0 AND 4000)
);

-- The view is the command boundary: the entire batch, cost counter and
-- checkpoint are a single SQLite statement, including all publication triggers.
CREATE VIEW advance_vocabulary_import(
  dictionary_id,job_id,actor_id,expected_cursor,next_cursor,complete,word_ids
) AS SELECT NULL,NULL,NULL,NULL,NULL,NULL,NULL WHERE 0;

CREATE TRIGGER advance_vocabulary_batch INSTEAD OF INSERT ON advance_vocabulary_import BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM dictionaries d WHERE d.id=NEW.dictionary_id AND d.status='active'
    AND (d.admin_user_id=NEW.actor_id OR EXISTS (SELECT 1 FROM platform_admins WHERE user_id=NEW.actor_id))
  ) THEN RAISE(ABORT,'vocabulary_import_forbidden') END;
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM vocabulary_imports j JOIN dictionaries s ON s.id=j.source_id
    JOIN dictionaries d ON d.id=j.dictionary_id AND d.primary_language_id=s.primary_language_id
    WHERE j.dictionary_id=NEW.dictionary_id AND j.id=NEW.job_id AND s.status='active'
  ) THEN RAISE(ABORT,'vocabulary_import_source_unavailable') END;
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM vocabulary_imports WHERE dictionary_id=NEW.dictionary_id AND id=NEW.job_id
      AND complete=0 AND cursor=NEW.expected_cursor
  ) THEN RAISE(IGNORE) END;

  SELECT CASE WHEN json_type(NEW.word_ids)<>'array' OR json_array_length(NEW.word_ids)>50
    OR NEW.next_cursor IS NOT coalesce((SELECT max(value) FROM json_each(NEW.word_ids)),NEW.expected_cursor)
    OR (NEW.next_cursor=NEW.expected_cursor AND NEW.complete<>1)
    OR EXISTS (
      SELECT 1 FROM json_each(NEW.word_ids) item
      JOIN vocabulary_imports j ON j.dictionary_id=NEW.dictionary_id AND j.id=NEW.job_id
      JOIN dictionaries d ON d.id=j.dictionary_id
      WHERE item.type<>'integer' OR item.value<=j.cursor OR item.value>j.max_word_id
        OR NOT EXISTS (SELECT 1 FROM words w WHERE w.id=item.value AND w.language_id=d.primary_language_id)
        OR (j.selected_json IS NOT NULL AND item.value NOT IN (SELECT value FROM json_each(j.selected_json)))
        OR NOT (
          EXISTS (SELECT 1 FROM entries e WHERE e.dictionary_id=j.source_id
            AND e.word_id=item.value AND e.form_revision<=j.source_revision)
          OR EXISTS (SELECT 1 FROM published_word_periods p WHERE p.dictionary_id=j.source_id
            AND p.word_id=item.value AND p.first_revision<=j.source_revision AND p.end_revision>j.source_revision)
        )
    ) THEN RAISE(ABORT,'invalid_vocabulary_import_batch') END;
  SELECT CASE WHEN json_array_length(NEW.word_ids)+coalesce((
    SELECT attempted FROM vocabulary_import_budget WHERE id=1 AND utc_day=date('now')
  ),0)>4000 THEN RAISE(ABORT,'vocabulary_import_daily_limit') END;

  INSERT INTO applied_changes(id,dictionary_id,actor_id,operation,entry_id,payload_json)
    SELECT lower(hex(randomblob(16))),NEW.dictionary_id,NEW.actor_id,'create_entry',
      lower(hex(randomblob(16))),json_object('word',w.form,'translations',json_array())
    FROM words w WHERE w.id IN (SELECT value FROM json_each(NEW.word_ids))
    AND NOT EXISTS (SELECT 1 FROM entries e WHERE e.dictionary_id=NEW.dictionary_id AND e.word_id=w.id)
    AND NOT EXISTS (SELECT 1 FROM entries e WHERE e.dictionary_id=NEW.dictionary_id AND e.word=w.form AND e.word_id IS NULL)
    ORDER BY w.id;

  UPDATE vocabulary_imports SET cursor=NEW.next_cursor,complete=NEW.complete,
      finished_at=CASE WHEN NEW.complete=1 THEN strftime('%Y-%m-%dT%H:%M:%fZ','now') END,
      imported=imported+changes(),skipped=skipped+json_array_length(NEW.word_ids)-changes()
    WHERE dictionary_id=NEW.dictionary_id AND id=NEW.job_id;

  INSERT INTO vocabulary_import_budget(id,utc_day,attempted)
    SELECT 1,date('now'),json_array_length(NEW.word_ids) WHERE json_array_length(NEW.word_ids)>0
    ON CONFLICT(id) DO UPDATE SET
      attempted=CASE WHEN utc_day=excluded.utc_day THEN attempted+excluded.attempted ELSE excluded.attempted END,
      utc_day=excluded.utc_day;
END;
