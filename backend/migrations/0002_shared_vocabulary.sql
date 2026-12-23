CREATE TABLE languages (
  id TEXT PRIMARY KEY NOT NULL CHECK (length(id) BETWEEN 1 AND 80),
  code TEXT COLLATE NOCASE UNIQUE CHECK (code IS NULL OR length(code) BETWEEN 1 AND 35),
  display_name TEXT NOT NULL CHECK (length(trim(display_name)) BETWEEN 1 AND 120),
  description TEXT CHECK (description IS NULL OR length(description) <= 2000)
);
INSERT INTO languages (id,code,display_name) VALUES
  ('kogui',NULL,'Kogui'),
  ('es','es','Español');

CREATE TRIGGER language_id_immutable BEFORE UPDATE OF id ON languages
WHEN NEW.id IS NOT OLD.id BEGIN
  SELECT RAISE(ABORT,'language_id_immutable');
END;

ALTER TABLE dictionaries ADD COLUMN slug TEXT CHECK (
  slug IS NULL OR (
    length(slug) BETWEEN 1 AND 80 AND slug NOT GLOB '*[^a-z0-9-]*'
    AND slug NOT GLOB '-*' AND slug NOT GLOB '*-' AND slug NOT GLOB '*--*'
    AND slug NOT IN ('admin','api','assets','guides','icons','list','mis-solicitudes','qa','solicitudes')
  )
);
ALTER TABLE dictionaries ADD COLUMN primary_language_id TEXT REFERENCES languages(id);
ALTER TABLE dictionaries ADD COLUMN target_language_id TEXT REFERENCES languages(id);
ALTER TABLE dictionaries ADD COLUMN status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended'));
UPDATE dictionaries SET slug='kogui-es',primary_language_id='kogui',target_language_id='es'
WHERE id='kogui-es' AND source_language='kogui' AND target_language='es';

-- Only the original dictionary exists at this migration. Fail atomically if the
-- baseline differs rather than inventing identities for unrecognized languages.
CREATE TABLE vocabulary_backfill (
  id INTEGER PRIMARY KEY CHECK (id=1),
  last_entry_id TEXT NOT NULL DEFAULT '',
  complete INTEGER NOT NULL DEFAULT 0 CHECK (complete IN (0,1))
);
INSERT INTO vocabulary_backfill (id) VALUES (
  CASE WHEN (SELECT count(*) FROM dictionaries)=1
    AND EXISTS (SELECT 1 FROM dictionaries WHERE id='kogui-es' AND slug='kogui-es')
    AND NOT EXISTS (SELECT 1 FROM entries WHERE id IS NULL OR id='')
  THEN 1 ELSE 0 END
);

CREATE UNIQUE INDEX dictionaries_by_slug ON dictionaries(slug);
CREATE UNIQUE INDEX dictionaries_by_language_pair ON dictionaries(
  min(primary_language_id,target_language_id),max(primary_language_id,target_language_id)
);

CREATE TRIGGER dictionary_identity_insert BEFORE INSERT ON dictionaries BEGIN
  SELECT CASE WHEN NEW.id IS NULL OR NEW.slug IS NULL
    OR NEW.primary_language_id IS NOT NEW.source_language
    OR NEW.target_language_id IS NOT NEW.target_language
    OR NEW.primary_language_id=NEW.target_language_id
    OR NEW.admin_user_id IS NULL
  THEN RAISE(ABORT,'invalid_dictionary_identity') END;
END;

CREATE TRIGGER dictionary_identity_immutable
BEFORE UPDATE OF id,slug,primary_language_id,target_language_id,source_language,target_language ON dictionaries
WHEN NEW.id IS NOT OLD.id OR NEW.slug IS NOT OLD.slug
  OR NEW.primary_language_id IS NOT OLD.primary_language_id OR NEW.target_language_id IS NOT OLD.target_language_id
  OR NEW.source_language IS NOT OLD.source_language OR NEW.target_language IS NOT OLD.target_language BEGIN
  SELECT RAISE(ABORT,'dictionary_identity_immutable');
END;

CREATE TRIGGER dictionary_admin_membership_insert AFTER INSERT ON dictionaries BEGIN
  INSERT INTO dictionary_users(dictionary_id,user_id) VALUES (NEW.id,NEW.admin_user_id);
END;

CREATE TRIGGER dictionary_admin_membership_update BEFORE UPDATE OF admin_user_id ON dictionaries
WHEN NEW.admin_user_id IS NOT OLD.admin_user_id AND NOT EXISTS (
  SELECT 1 FROM dictionary_users WHERE dictionary_id=NEW.id AND user_id=NEW.admin_user_id
) BEGIN
  SELECT RAISE(ABORT,'dictionary_admin_requires_membership');
END;

CREATE TRIGGER dictionary_admin_membership_delete BEFORE DELETE ON dictionary_users
WHEN EXISTS (SELECT 1 FROM dictionaries WHERE id=OLD.dictionary_id AND admin_user_id=OLD.user_id) BEGIN
  SELECT RAISE(ABORT,'dictionary_admin_requires_membership');
END;
CREATE TRIGGER dictionary_admin_membership_rekey BEFORE UPDATE OF dictionary_id,user_id ON dictionary_users
WHEN (NEW.dictionary_id IS NOT OLD.dictionary_id OR NEW.user_id IS NOT OLD.user_id)
  AND EXISTS (SELECT 1 FROM dictionaries WHERE id=OLD.dictionary_id AND admin_user_id=OLD.user_id) BEGIN
  SELECT RAISE(ABORT,'dictionary_admin_requires_membership');
END;

CREATE TABLE words (
  id INTEGER PRIMARY KEY,
  language_id TEXT NOT NULL REFERENCES languages(id),
  form TEXT NOT NULL COLLATE BINARY CHECK (length(form) BETWEEN 1 AND 200),
  UNIQUE (language_id,form)
);
CREATE TRIGGER word_replacement_guard BEFORE INSERT ON words
WHEN EXISTS (
  SELECT 1 FROM words WHERE id=NEW.id AND (language_id IS NOT NEW.language_id OR form IS NOT NEW.form)
) BEGIN
  SELECT RAISE(ABORT,'word_immutable');
END;
CREATE TRIGGER word_immutable BEFORE UPDATE ON words BEGIN
  SELECT RAISE(ABORT,'word_immutable');
END;
CREATE TRIGGER word_no_delete BEFORE DELETE ON words BEGIN
  SELECT RAISE(ABORT,'word_immutable');
END;

ALTER TABLE entries ADD COLUMN word_id INTEGER REFERENCES words(id);

CREATE TRIGGER entry_identity_immutable BEFORE UPDATE OF id,dictionary_id ON entries
WHEN NEW.id IS NOT OLD.id OR NEW.dictionary_id IS NOT OLD.dictionary_id BEGIN
  SELECT RAISE(ABORT,'entry_identity_immutable');
END;

CREATE TRIGGER entry_word_insert_guard BEFORE INSERT ON entries
WHEN NEW.id IS NULL OR NEW.id='' OR (NEW.word_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM dictionaries d JOIN words w ON w.language_id=d.primary_language_id
  WHERE d.id=NEW.dictionary_id AND w.id=NEW.word_id AND w.form=NEW.word
)) BEGIN
  SELECT RAISE(ABORT,'invalid_entry_word');
END;

CREATE TRIGGER entry_word_update_guard BEFORE UPDATE OF word_id ON entries
WHEN NOT EXISTS (
  SELECT 1 FROM dictionaries d JOIN words w ON w.language_id=d.primary_language_id
  WHERE d.id=NEW.dictionary_id AND w.id=NEW.word_id AND w.form=NEW.word
) BEGIN
  SELECT RAISE(ABORT,'invalid_entry_word');
END;

-- The old publication trigger and seed commands still write the spelling.
-- Link their writes in the same transaction, without editing a shared word.
CREATE TRIGGER entry_word_after_insert AFTER INSERT ON entries
WHEN NEW.word_id IS NULL BEGIN
  INSERT INTO words(language_id,form)
    SELECT primary_language_id,NEW.word FROM dictionaries WHERE id=NEW.dictionary_id
    ON CONFLICT(language_id,form) DO NOTHING;
  UPDATE entries SET word_id=(
    SELECT w.id FROM dictionaries d JOIN words w ON w.language_id=d.primary_language_id
    WHERE d.id=NEW.dictionary_id AND w.form=NEW.word
  ) WHERE id=NEW.id;
END;

CREATE TRIGGER entry_word_after_spelling_update AFTER UPDATE OF word ON entries
WHEN NEW.word_id IS NULL OR NEW.word IS NOT OLD.word BEGIN
  INSERT INTO words(language_id,form)
    SELECT primary_language_id,NEW.word FROM dictionaries WHERE id=NEW.dictionary_id
    ON CONFLICT(language_id,form) DO NOTHING;
  UPDATE entries SET word_id=(
    SELECT w.id FROM dictionaries d JOIN words w ON w.language_id=d.primary_language_id
    WHERE d.id=NEW.dictionary_id AND w.form=NEW.word
  ) WHERE id=NEW.id;
END;

-- The operator advances a bounded range of the existing entry primary-key index
-- using the maintenance SQL. Links and the checkpoint commit together.
CREATE TRIGGER backfill_word_links AFTER UPDATE OF last_entry_id ON vocabulary_backfill
WHEN NEW.last_entry_id>OLD.last_entry_id BEGIN
  INSERT INTO words(language_id,form)
    SELECT d.primary_language_id,e.word FROM entries e JOIN dictionaries d ON d.id=e.dictionary_id
    WHERE e.id>OLD.last_entry_id AND e.id<=NEW.last_entry_id AND e.word_id IS NULL
    ON CONFLICT(language_id,form) DO NOTHING;
  UPDATE entries SET word_id=(
    SELECT w.id FROM dictionaries d JOIN words w ON w.language_id=d.primary_language_id
    WHERE d.id=entries.dictionary_id AND w.form=entries.word
  ) WHERE id>OLD.last_entry_id AND id<=NEW.last_entry_id AND word_id IS NULL;
END;
