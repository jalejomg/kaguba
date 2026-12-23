#!/usr/bin/env node
"use strict";

// Use the persistent ID and subject of the operator-verified Google account.
const [id,subject,...extra]=process.argv.slice(2);
if (!id || !/^[A-Za-z0-9_-]{1,100}$/.test(id) || !subject || !/^[0-9]{1,255}$/.test(subject) || extra.length) {
  console.error("Uso: node scripts/bootstrap-platform-admin.cjs ID_PERSISTENTE SUBJECT_GOOGLE");
  process.exit(1);
}
console.log(`INSERT INTO platform_admins(singleton,user_id)
SELECT 1,(SELECT id FROM users WHERE id='${id}' AND google_subject='${subject}' AND email IS NOT NULL)
WHERE NOT EXISTS (SELECT 1 FROM platform_admins WHERE user_id='${id}');`);
