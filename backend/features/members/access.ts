import { q } from "../../db.js";
import { HttpError } from "../../shared/errors.js";
import type { D1Database, Role, User } from "../../types.js";
import { isSuperAdmin } from "../platform/administration.js";
import { dictionary } from "../dictionaries/service.js";

export async function roleFor(db: D1Database, id: string, user: User | null): Promise<Role> {
  if (!user) return "anonymous";
  const d = await dictionary(db, id);
  if (d.admin_user_id === user.id || await isSuperAdmin(db,user.id)) return "admin";
  const editor = await q(db, "SELECT 1 AS ok FROM dictionary_editors WHERE dictionary_id=? AND user_id=?", id, user.id).first();
  return editor ? "editor" : "reader";
}
export async function requireMember(db: D1Database, id: string, user: User | null): Promise<User> {
  if (!user) throw new HttpError(401, "Inicia sesión para continuar.");
  if (!await q(db, "SELECT 1 AS ok FROM dictionary_users WHERE dictionary_id=? AND user_id=?", id, user.id).first())
    if (!await isSuperAdmin(db,user.id)) throw new HttpError(403, "Únete a este diccionario primero.");
  return user;
}
export async function requireEditor(db: D1Database, id: string, user: User | null): Promise<User> {
  const member = await requireMember(db, id, user);
  if (!["editor", "admin"].includes(await roleFor(db, id, member))) throw new HttpError(403, "Se requiere permiso de edición.");
  return member;
}
export async function requireAdmin(db: D1Database, id: string, user: User | null): Promise<User> {
  const member = await requireMember(db, id, user);
  if (await roleFor(db, id, member) !== "admin") throw new HttpError(403, "Se requiere permiso de administración.");
  return member;
}
