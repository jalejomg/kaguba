import { HttpError } from "../../shared/errors.js";
import { validSlug } from "../platform/validation.js";

export function safeReturnPath(value: string) {
  if (value === "/" || value === "/#solicitar" || value === "/list" || value === "/mis-solicitudes" || value === "/admin") return value;
  if (value.startsWith("/") && validSlug(value.slice(1))) return value;
  throw new HttpError(400,"Destino de inicio de sesión no válido.");
}
