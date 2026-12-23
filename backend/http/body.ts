import { HttpError } from "../shared/errors.js";

const MAX_BODY_BYTES = 65_536;

export async function bodyOf(request: Request): Promise<Record<string, unknown>> {
  if (!(request.headers.get("Content-Type") || "").toLowerCase().startsWith("application/json"))
    throw new HttpError(415, "Se requiere JSON.");
  const length = Number(request.headers.get("Content-Length") || 0);
  if (length > MAX_BODY_BYTES) throw new HttpError(413, "Solicitud demasiado grande.");
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, "Falta el contenido.");
  const decoder = new TextDecoder();
  let size = 0, raw = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) { await reader.cancel(); throw new HttpError(413, "Solicitud demasiado grande."); }
    raw += decoder.decode(value, { stream: true });
  }
  raw += decoder.decode();
  try {
    const result: unknown = JSON.parse(raw);
    if (!result || typeof result !== "object" || Array.isArray(result)) throw Error();
    return result as Record<string, unknown>;
  } catch { throw new HttpError(400, "JSON no válido."); }
}
