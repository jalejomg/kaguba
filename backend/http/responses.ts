import { HttpError } from "../shared/errors.js";

export const apiJsonHeaders = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

export function json(value: unknown, status = 200): Response {
  return Response.json(value, { status, headers: apiJsonHeaders });
}

export const routeNotFound = () => json({ error: "Ruta no encontrada." }, 404);

export function handleError(error: unknown): Response {
  if (error instanceof HttpError) return json({ error: error.message }, error.status);
  const message = String(error);
  if (/D1.*(?:overload|overloaded|rate limit|quota|limit exceeded|timed? out|unavailable)|database is locked/i.test(message))
    return json({ error: "El servicio está temporalmente ocupado. Inténtalo más tarde." }, 503);
  if (/dictionary_suspended/.test(message)) return json({ error: "Este diccionario no está disponible temporalmente." }, 410);
  if (/entry_conflict|translation_conflict|UNIQUE constraint|approval_not_satisfied/.test(message))
    return json({ error: "La entrada cambió o la traducción ya existe. Revisa la propuesta antes de continuar." }, 409);
  if (/review_forbidden_or_stale|change_forbidden/.test(message))
    return json({ error: "La operación ya no está disponible o no tienes permiso." }, 409);
  console.error("Error interno del diccionario");
  return json({ error: "No se pudo completar la solicitud." }, 500);
}
