"""Exercise the additive migration and maintenance statement against real SQLite."""

import json
import sqlite3
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier

INITIAL = Path("backend/migrations/0001_initial.sql").read_text()
FOUNDATION = Path("backend/migrations/0002_shared_vocabulary.sql").read_text()
PLATFORM = Path("backend/migrations/0003_platform.sql").read_text()
IMPORTS = Path("backend/migrations/0004_vocabulary_imports.sql").read_text()
BACKFILL = Path("backend/maintenance/backfill-words.sql").read_text()
SEED = json.loads(Path("data/kogui-seed.json").read_text())


def connection(path):
    db = sqlite3.connect(path)
    db.execute("PRAGMA foreign_keys=ON")
    return db


def rows(db, sql, params=()):
    return db.execute(sql, params).fetchall()


def publish(db, change, entry, word, base=None, dictionary="kogui-es", actor="admin"):
    operation = "create_entry" if base is None else "update_word"
    db.execute(
        """INSERT INTO applied_changes(id,dictionary_id,actor_id,operation,entry_id,base_version,payload_json)
           VALUES (?,?,?,?,?,?,?)""",
        (change, dictionary, actor, operation, entry, base, json.dumps({"word": word, "translations": []})),
    )


def previous_fields(db):
    whole_tables = (
        "users", "dictionary_users", "dictionary_editors", "membership_audit",
        "translations", "proposals", "proposal_versions", "reviews", "applied_changes",
        "sessions", "oauth_flows", "rate_limits",
    )
    return [
        rows(db, "SELECT id,name,source_language,target_language,admin_user_id,revision FROM dictionaries ORDER BY id"),
        rows(db, "SELECT id,dictionary_id,word,version,created_at,updated_at FROM entries ORDER BY id"),
        *(rows(db, f"SELECT * FROM {table} ORDER BY rowid") for table in whole_tables),
    ]


def assert_rejected(db, sql, params=()):
    try:
        with db:
            db.execute(sql, params)
    except sqlite3.IntegrityError:
        return
    raise AssertionError(f"Invalid statement was accepted: {sql}")


def create_dictionary(db, identity, slug, primary, target, admin="admin"):
    db.execute(
        """INSERT INTO dictionaries (id,name,slug,source_language,target_language,
             primary_language_id,target_language_id,admin_user_id) VALUES (?,?,?,?,?,?,?,?)""",
        (identity, identity, slug, primary, target, primary, target, admin),
    )


def seed_legacy(db):
    db.executescript(INITIAL)
    with db:
        db.executemany(
            "INSERT INTO entries(id,dictionary_id,word) VALUES (?,'kogui-es',?)",
            ((entry["id"], entry["word"]) for entry in SEED["entries"]),
        )
        db.executemany(
            "INSERT INTO translations(id,dictionary_id,entry_id,text,normalized) VALUES (?,'kogui-es',?,?,?)",
            ((tr["id"], entry["id"], tr["text"], tr["text"]) for entry in SEED["entries"] for tr in entry["translations"]),
        )
        db.executescript("""
          INSERT INTO users(id,google_subject,display_name) VALUES
            ('admin','subject-admin','Admin'),('reader','subject-reader','Reader'),('editor','subject-editor','Editor');
          INSERT INTO dictionary_users(dictionary_id,user_id) VALUES
            ('kogui-es','admin'),('kogui-es','reader'),('kogui-es','editor');
          UPDATE dictionaries SET admin_user_id='admin' WHERE id='kogui-es';
          INSERT INTO dictionary_editors(dictionary_id,user_id) VALUES ('kogui-es','editor');
          INSERT INTO membership_audit(id,dictionary_id,actor_id,user_id,action)
            VALUES ('grant','kogui-es','admin','editor','grant');
          INSERT INTO sessions(token_hash,user_id,expires_at) VALUES ('session','reader',12345);
          INSERT INTO oauth_flows(state_hash,verifier,nonce,dictionary_id,expires_at)
            VALUES ('state','verifier','nonce','kogui-es',12345);
          INSERT INTO rate_limits(key,count,expires_at) VALUES ('bucket',2,12345);
          INSERT INTO proposals(id,dictionary_id,author_id,version) VALUES ('proposal','kogui-es','reader',2);
          INSERT INTO proposal_versions(dictionary_id,proposal_id,version,operation,payload_json) VALUES
            ('kogui-es','proposal',1,'create_entry','{"word":"anterior"}'),
            ('kogui-es','proposal',2,'create_entry','{"word":"actual"}');
          INSERT INTO reviews(dictionary_id,proposal_id,proposal_version,reviewer_id,decision,reason)
            VALUES ('kogui-es','proposal',2,'editor','deny','Revisar');
        """)
        publish(db, "historical", "existing", "Ätz")
        publish(db, "homonym", "existing-homonym", "Ätz")
        publish(db, "distinct", "existing-case", "ätz")
        publish(db, "distinct-unicode", "existing-decomposed", "A\u0308tz")


with tempfile.TemporaryDirectory() as directory:
    path = Path(directory) / "legacy.sqlite"
    db = connection(path)
    seed_legacy(db)
    before = previous_fields(db)
    db.executescript(FOUNDATION)
    assert previous_fields(db) == before
    assert rows(db, "SELECT id,code FROM languages ORDER BY id") == [("es", "es"), ("kogui", None)]
    # Builds applies the entire schema before the separate backfill or Worker
    # switch. Original fields and previous-Worker publication must still work.
    db.executescript(PLATFORM)
    db.executescript(IMPORTS)
    assert previous_fields(db) == before
    assert rows(db, "SELECT count(*) FROM platform_admins") == [(0,)]
    assert rows(db, "SELECT count(*) FROM vocabulary_imports") == [(0,)]

    with db:
        first = rows(db, BACKFILL)
    assert first[0][1] == 0
    assert rows(db, "SELECT count(*) FROM entries WHERE word_id IS NOT NULL") == [(400,)]
    assert previous_fields(db) == before
    first_seed_id = SEED["entries"][0]["id"]
    next_seed_id = SEED["entries"][450]["id"]

    concurrent = Barrier(3)

    def run_batch():
        with connection(path) as worker:
            concurrent.wait(timeout=5)
            return rows(worker, BACKFILL)[0]

    def legacy_write():
        with connection(path) as worker:
            concurrent.wait(timeout=5)
            publish(worker, "old-worker-edit", first_seed_id, "Cambio legado", base=1)
            publish(worker, "old-worker-edit-ahead", next_seed_id, "Cambio en el lote", base=1)
            publish(worker, "old-worker-create", "behind-cursor", "Creación legada")

    with ThreadPoolExecutor(3) as pool:
        first_retry = pool.submit(run_batch)
        second_retry = pool.submit(run_batch)
        writer = pool.submit(legacy_write)
        writer.result()
        assert first_retry.result() != second_retry.result()
    after_legacy_writes = previous_fields(db)

    db.execute("BEGIN")
    rolled_back = rows(db, BACKFILL)
    db.rollback()
    with db:
        assert rows(db, BACKFILL) == rolled_back
    with db:
        for step in range(100):
            if rows(db, BACKFILL)[0][1]:
                break
        else:
            raise AssertionError("Backfill did not finish within the expected batch count")
        assert rows(db, BACKFILL) == []
    assert previous_fields(db) == after_legacy_writes
    assert rows(db, "PRAGMA foreign_key_check") == []
    assert rows(db, """
        SELECT count(*) FROM entries e JOIN dictionaries d ON d.id=e.dictionary_id
        LEFT JOIN words w ON w.id=e.word_id
        WHERE w.language_id IS NOT d.primary_language_id OR w.form IS NOT e.word
    """) == [(0,)]
    assert rows(db, """
        SELECT count(DISTINCT word_id) FROM entries WHERE id IN ('existing','existing-homonym')
    """) == [(1,)]
    assert rows(db, """
        SELECT count(DISTINCT word_id) FROM entries WHERE id IN ('existing','existing-case','existing-decomposed')
    """) == [(3,)]

    with db:
        db.execute("INSERT INTO languages(id,code,display_name) VALUES ('en','en','Inglés')")
        create_dictionary(db, "shared", "kogui-en", "kogui", "en")
        assert rows(db, "SELECT user_id FROM dictionary_users WHERE dictionary_id='shared'") == [("admin",)]
        publish(db, "other-create", "other-entry", "Ätz", dictionary="shared")
    for identity, slug, primary, target in (
        ("duplicate", "en-kogui", "en", "kogui"),
        ("equal", "en-en", "en", "en"),
        ("unknown", "kogui-unknown", "kogui", "unknown"),
        ("reserved", "admin", "es", "en"),
        ("invalid", "es--en", "es", "en"),
        ("reused-slug", "kogui-en", "es", "en"),
    ):
        try:
            with db:
                create_dictionary(db, identity, slug, primary, target)
        except sqlite3.IntegrityError:
            continue
        raise AssertionError(f"Invalid dictionary was accepted: {identity}")

    word_id = rows(db, "SELECT word_id FROM entries WHERE id='existing'")[0][0]
    shared_before = rows(db, "SELECT word,version,word_id FROM entries WHERE id='other-entry'")
    assert shared_before == [("Ätz", 1, word_id)]
    with db:
        create_dictionary(db, "spanish", "es-en", "es", "en")
        publish(db, "unshared", "spanish-entry", "Ätz", dictionary="spanish")
        publish(db, "correct", "existing", "Ätza", base=1)
    assert rows(db, "SELECT word,version,word_id FROM entries WHERE id='other-entry'") == shared_before
    assert rows(db, "SELECT word,version FROM entries WHERE id='existing'") == [("Ätza", 2)]
    assert rows(db, "SELECT revision FROM dictionaries WHERE id='shared'") == [(1,)]
    assert rows(db, "SELECT json_extract(entry_json,'$.word') FROM applied_changes WHERE id='historical'") == [("Ätz",)]
    assert_rejected(db, "UPDATE dictionaries SET slug='a- different-slug' WHERE id='shared'")
    assert_rejected(db, "UPDATE dictionaries SET slug='renamed' WHERE id='shared'")
    assert_rejected(db, "UPDATE dictionaries SET status='suspended',admin_user_id=NULL WHERE id='shared'")
    assert_rejected(db, "DELETE FROM dictionary_users WHERE dictionary_id='shared' AND user_id='admin'")
    assert_rejected(db, "UPDATE words SET form='changed' WHERE id=?", (word_id,))
    assert_rejected(db, "INSERT OR REPLACE INTO words(id,language_id,form) VALUES (?,'kogui','changed')", (word_id,))
    assert_rejected(db, "UPDATE entries SET word_id=? WHERE id='spanish-entry'", (word_id,))
    assert_rejected(db, "UPDATE entries SET word_id=NULL WHERE id='other-entry'")
    assert_rejected(db, """
      INSERT INTO translations(id,dictionary_id,entry_id,text,normalized)
      VALUES ('cross','kogui-es','other-entry','texto','texto')
    """)
    assert_rejected(db, """
      INSERT INTO applied_changes(id,dictionary_id,actor_id,operation,entry_id,base_version,payload_json)
      VALUES ('cross-publication','kogui-es','admin','update_word','other-entry',1,'{"word":"ajeno"}')
    """)
    db.close()

print(f"{len(SEED['entries'])} seed entries verified")
