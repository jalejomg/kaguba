import type { Entry, Translation } from "../../../backend/types";

export interface Snapshot {
  dictionaryId: string;
  revision: number;
  entries: Entry[];
}

interface DictionaryChange {
  revision: number;
  entry: Entry;
}

interface DictionaryChanges {
  dictionaryId: string;
  from: number;
  revision: number;
  changes: DictionaryChange[];
}

export interface ChangePage extends DictionaryChanges {
  head: number;
}

export function normalizeSearch(text: string | null | undefined): string {
  return String(text ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

export function normalizeTranslation(text: string): string {
  return String(text).normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const character = text[i];
    if (quoted) {
      if (character === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
    } else if (character === '"' && !field) {
      quoted = true;
    } else if (character === ",") {
      row.push(field);
      field = "";
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += character;
    }
  }
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

export function parseDictionary(text: string): { word: string; translation: string }[] {
  const rows = parseCsv(text.replace(/^\uFEFF/, ""));
  const headers = (rows.shift() || []).map(header => normalizeSearch(header.trim()));
  const word = headers.findIndex(header => header === "word" || header === "kogui");
  const translation = headers.findIndex(header => header === "espanol" || header === "spanish");
  if (word < 0 || translation < 0) throw Error("El CSV debe incluir word y Español.");
  return rows.map(row => ({ word: (row[word] || "").trim(), translation: (row[translation] || "").trim() }))
    .filter(row => row.word);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isRevision(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isTranslation(value: unknown): value is Translation {
  return isRecord(value) && typeof value.id === "string" && !!value.id && typeof value.text === "string";
}

function isEntry(value: unknown): value is Entry {
  return isRecord(value) && typeof value.id === "string" && !!value.id && typeof value.word === "string" &&
    isRevision(value.version) && value.version > 0 && Array.isArray(value.translations) &&
    value.translations.every(isTranslation);
}

export function parseEntry(value: unknown): Entry | null {
  return isEntry(value) ? value : null;
}

export function parseSnapshot(value: unknown, id: string): Snapshot {
  if (!isRecord(value) || value.dictionaryId !== id || !isRevision(value.revision) ||
      !Array.isArray(value.entries) || !value.entries.every(isEntry)) {
    throw Error("No se pudo leer la copia local.");
  }
  return { dictionaryId: id, revision: value.revision, entries: value.entries };
}

function parseChanges(snapshot: Snapshot, value: unknown): DictionaryChanges {
  if (!isRecord(value) || value.dictionaryId !== snapshot.dictionaryId || value.from !== snapshot.revision ||
      !isRevision(value.revision) || value.revision < value.from || !Array.isArray(value.changes) || value.changes.length > 200) {
    throw Error("La actualización no coincide con la copia local.");
  }
  let revision = snapshot.revision;
  const changes = value.changes.map((change: unknown) => {
    if (!isRecord(change) || change.revision !== ++revision || !isEntry(change.entry)) {
      throw Error("El historial de cambios está incompleto.");
    }
    return { revision, entry: change.entry };
  });
  if (revision !== value.revision) throw Error("La revisión recibida está incompleta.");
  return { dictionaryId: snapshot.dictionaryId, from: snapshot.revision, revision, changes };
}

export function parseChangePage(snapshot: Snapshot, value: unknown, expectedHead?: number): ChangePage {
  const changes = parseChanges(snapshot, value);
  if (!isRecord(value) || !isRevision(value.head) || changes.revision > value.head ||
      (expectedHead !== undefined && value.head !== expectedHead)) {
    throw Error("Historial no válido.");
  }
  if (changes.revision === changes.from && changes.revision < value.head) {
    throw Error("Faltan cambios en el historial.");
  }
  return { ...changes, head: value.head };
}

export function mergeChanges(snapshot: Snapshot, page: DictionaryChanges): Snapshot {
  if (!page.changes.length) return snapshot;
  const entries = new Map(snapshot.entries.map(entry => [entry.id, entry]));
  for (const change of page.changes) entries.set(change.entry.id, change.entry);
  return { dictionaryId: snapshot.dictionaryId, revision: page.revision, entries: [...entries.values()] };
}

export function applyChanges(snapshot: Snapshot, response: unknown): Snapshot {
  return mergeChanges(snapshot, parseChanges(snapshot, response));
}
