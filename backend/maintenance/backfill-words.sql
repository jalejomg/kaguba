UPDATE vocabulary_backfill
SET (last_entry_id,complete)=(
  SELECT coalesce(max(id),vocabulary_backfill.last_entry_id),count(*)<400
  FROM (
    SELECT id FROM entries
    WHERE id>vocabulary_backfill.last_entry_id
    ORDER BY id LIMIT 400
  )
)
WHERE id=1 AND complete=0
RETURNING last_entry_id,complete;
