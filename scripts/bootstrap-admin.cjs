const [user, dictionary = "kogui-es"] = process.argv.slice(2);
if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(user || "") ||
    !/^[a-z0-9_-]{1,80}$/.test(dictionary)) {
  console.error("Uso: node scripts/bootstrap-admin.cjs UUID [dictionary-id]");
  process.exit(1);
}
// Only initializes an unassigned dictionary. The user must already have signed in and joined.
console.log("UPDATE dictionaries SET admin_user_id='" + user + "' WHERE id='" + dictionary +
  "' AND admin_user_id IS NULL AND EXISTS (SELECT 1 FROM dictionary_users WHERE dictionary_id='" +
  dictionary + "' AND user_id='" + user + "');");
console.log("SELECT id,admin_user_id FROM dictionaries WHERE id='" + dictionary + "';");
