import { q } from "../../db.js";
import { HttpError } from "../../shared/errors.js";
import { queryInt } from "../../shared/validation.js";
import type { D1Database, User, Role } from "../../types.js";
import { dictionary } from "../dictionaries/service.js";
import { isSuperAdmin } from "../platform/administration.js";
import { requireAdmin, roleFor } from "./access.js";

export async function account(db: D1Database, id: string, user: User | null, loginConfigured: boolean) {
  const joined = !!user && (!!await q(db, "SELECT 1 FROM dictionary_users WHERE dictionary_id=? AND user_id=?", id, user.id).first()
    || await isSuperAdmin(db,user.id));
  return { user, role: await roleFor(db, id, user), joined, loginConfigured };
}

export async function join(db: D1Database, id: string, user: User) {
  await q(db, "INSERT OR IGNORE INTO dictionary_users(dictionary_id,user_id) SELECT id,? FROM dictionaries WHERE id=? AND status='active'", user.id,id).run();
  return { ok: true as const };
}

export async function members(db: D1Database, id: string, user: User, query: URLSearchParams) {
  await requireAdmin(db, id, user);
  const offset = queryInt(query.get("offset"), 0, 1000000);
  const rows = (await q(db,
    "SELECT u.id,u.display_name,u.email,CASE WHEN d.admin_user_id=u.id THEN 'admin' WHEN e.user_id IS NOT NULL THEN 'editor' ELSE 'reader' END AS role " +
    "FROM dictionary_users m JOIN users u ON u.id=m.user_id JOIN dictionaries d ON d.id=m.dictionary_id " +
    "LEFT JOIN dictionary_editors e ON e.dictionary_id=m.dictionary_id AND e.user_id=m.user_id " +
    "WHERE m.dictionary_id=? ORDER BY u.display_name,u.id LIMIT 101 OFFSET ?", id, offset).all<User & { role: Exclude<Role, "anonymous"> }>()).results;
  return { items: rows.slice(0, 100), nextOffset: rows.length > 100 ? offset + 100 : null };
}
export function readAssignableRole(role: unknown) {
  if (role !== "reader" && role !== "editor") throw new HttpError(400, "Rol no válido.");
  return role;
}

export async function setRole(db: D1Database, id: string, actor: User, target: string, role: ReturnType<typeof readAssignableRole>) {
  const d = await dictionary(db, id);
  if (target === d.admin_user_id) throw new HttpError(400, "No se puede cambiar el administrador.");
  if (!await q(db, "SELECT 1 FROM dictionary_users WHERE dictionary_id=? AND user_id=?", id, target).first())
    throw new HttpError(404, "Usuario no encontrado.");
  const guard = "EXISTS(SELECT 1 FROM dictionaries WHERE id=? AND status='active' AND admin_user_id IS NOT ? " +
    "AND (admin_user_id=? OR EXISTS (SELECT 1 FROM platform_admins WHERE user_id=?)))";
  const action = role === "editor" ? "grant" : "revoke";
  await db.batch([
    q(db, "INSERT INTO membership_audit(id,dictionary_id,actor_id,user_id,action) SELECT ?,?,?,?,? WHERE " + guard +
      " AND " + (role === "editor" ? "NOT " : "") + "EXISTS(SELECT 1 FROM dictionary_editors WHERE dictionary_id=? AND user_id=?)",
      crypto.randomUUID(), id, actor.id, target, action, id,target,actor.id,actor.id, id, target),
    role === "editor"
      ? q(db, "INSERT OR IGNORE INTO dictionary_editors(dictionary_id,user_id) SELECT ?,? WHERE " + guard, id,target,id,target,actor.id,actor.id)
      : q(db, "DELETE FROM dictionary_editors WHERE dictionary_id=? AND user_id=? AND " + guard, id,target,id,target,actor.id,actor.id),
  ]);
  return { ok: true as const };
}
