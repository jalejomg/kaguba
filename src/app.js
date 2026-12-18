"use strict";

const DICTIONARY_STORAGE_KEY = "kogui-dictionary-csv-v1";
const REMOTE_CSV_URL = "https://raw.githubusercontent.com/jalejomg/kaguba/main/dictionary/diccionario_kogui.csv";
const LOCAL_CSV_URL = "../dictionary/diccionario_kogui.csv";
const MAX_VISIBLE_RESULTS = 100;

const searchInput = document.querySelector("#search-input");
const clearButton = document.querySelector("#clear-search");
const resultCount = document.querySelector("#result-count");
const dataStatus = document.querySelector("#data-status");
const resultsList = document.querySelector("#results");
const newWordSuggestion = document.querySelector("#new-word-suggestion");
const suggestNewWord = document.querySelector("#suggest-new-word");
const suggestionDialog = document.querySelector("#suggestion-dialog");
const continueSuggestion = document.querySelector("#continue-suggestion");
const suggestionUnavailable = document.querySelector("#suggestion-unavailable");
const suggestionPrefillNote = document.querySelector("#suggestion-prefill-note");
const connectionStatus = document.querySelector("#connection-status");
const connectionError = document.querySelector("#connection-error");

let dictionaryEntries = [];
let pendingSuggestionUrl = null;
let suggestionAttempt = 0;

function parseCsv(csvText) {
  const rows = [];
  let row = [];
  let field = "";
  let insideQuotes = false;

  for (let index = 0; index < csvText.length; index += 1) {
    const character = csvText[index];

    if (insideQuotes) {
      if (character === '"' && csvText[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        insideQuotes = false;
      } else {
        field += character;
      }
    } else if (character === '"' && field.length === 0) {
      insideQuotes = true;
    } else if (character === ",") {
      row.push(field);
      field = "";
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && csvText[index + 1] === "\n") index += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += character;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

function normalizeText(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function parseDictionary(csvText) {
  const rows = parseCsv(csvText.replace(/^\uFEFF/, ""));
  const headers = rows.shift();

  if (!headers) throw new Error("El archivo CSV está vacío.");

  const normalizedHeaders = headers.map((header) => normalizeText(header.trim()));
  const wordIndex = normalizedHeaders.findIndex((header) => header === "word" || header === "kogui");
  const translationIndex = normalizedHeaders.findIndex((header) => header === "espanol" || header === "spanish");

  if (wordIndex < 0 || translationIndex < 0) {
    throw new Error("El CSV debe incluir las columnas word y Español.");
  }

  return rows
    .filter((row) => row.some((value) => value.trim() !== ""))
    .map((row) => ({
      word: (row[wordIndex] ?? "").trim(),
      translation: (row[translationIndex] ?? "").trim(),
    }))
    .filter((entry) => entry.word !== "");
}

function findHighlightRange(text, normalizedQuery) {
  const normalizedCharacters = [];
  const originalRanges = [];
  let originalOffset = 0;

  for (const character of text) {
    const normalizedCharacter = normalizeText(character);
    for (let index = 0; index < normalizedCharacter.length; index += 1) {
      normalizedCharacters.push(normalizedCharacter[index]);
      originalRanges.push([originalOffset, originalOffset + character.length]);
    }
    originalOffset += character.length;
  }

  const normalizedText = normalizedCharacters.join("");
  const matchIndex = normalizedText.indexOf(normalizedQuery);
  if (matchIndex < 0) return null;

  return [originalRanges[matchIndex][0], originalRanges[matchIndex + normalizedQuery.length - 1][1]];
}

function appendHighlightedText(parent, text, query) {
  const range = findHighlightRange(text, query);
  if (!range) {
    parent.textContent = text;
    return;
  }

  parent.append(document.createTextNode(text.slice(0, range[0])));
  const mark = document.createElement("mark");
  mark.textContent = text.slice(range[0], range[1]);
  parent.append(mark, document.createTextNode(text.slice(range[1])));
}

function showEmptyMessage(message) {
  resultsList.replaceChildren();
  const item = document.createElement("li");
  item.className = "empty-state";
  item.textContent = message;
  resultsList.append(item);
}

function openSuggestionDialog(values) {
  suggestionAttempt += 1;
  const prefilledUrl = SuggestionLinks.buildUrl(window.KOGUI_SUGGESTION_FORM_TEMPLATE, values);
  const url = prefilledUrl || SuggestionLinks.getFormUrl(window.KOGUI_SUGGESTION_FORM_URL);
  pendingSuggestionUrl = url;
  continueSuggestion.hidden = !url;
  continueSuggestion.disabled = false;
  continueSuggestion.textContent = "Ir al formulario";
  suggestionUnavailable.hidden = Boolean(url);
  suggestionPrefillNote.hidden = !url || Boolean(prefilledUrl);
  connectionStatus.hidden = true;
  connectionError.hidden = !url || navigator.onLine !== false;
  if (url && navigator.onLine === false) continueSuggestion.textContent = "Reintentar";
  suggestionDialog.showModal();
}

async function continueToSuggestion() {
  if (!pendingSuggestionUrl || continueSuggestion.disabled) return;
  const attempt = ++suggestionAttempt;
  const url = pendingSuggestionUrl;
  continueSuggestion.disabled = true;
  connectionError.hidden = true;
  connectionStatus.hidden = false;

  // El CSV remoto sirve como comprobación ligera sin enviar datos de la sugerencia.
  const connected = await checkInternetConnection(REMOTE_CSV_URL);
  if (attempt !== suggestionAttempt || !suggestionDialog.open) return;

  connectionStatus.hidden = true;
  continueSuggestion.disabled = false;
  if (connected) {
    window.location.assign(url);
  } else {
    connectionError.hidden = false;
    continueSuggestion.textContent = "Reintentar";
  }
}

function createSuggestionButton(entry) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "suggestion-button result-suggestion";
  button.textContent = entry.translation ? "Sugerir cambio de traducción" : "Sugerir traducción";
  button.setAttribute("aria-label", `${button.textContent} para ${entry.word}`);
  button.addEventListener("click", () => {
    openSuggestionDialog({
      word: entry.word,
      meaning: entry.translation,
      comments: entry.translation ? `Traducción anterior: ${entry.translation}\n` : "",
    });
  });
  return button;
}

function renderResults() {
  const query = normalizeText(searchInput.value.trim());
  clearButton.hidden = searchInput.value.length === 0;
  newWordSuggestion.hidden = true;
  resultsList.replaceChildren();

  if (!query) {
    resultCount.textContent = "Escribe para empezar a buscar.";
    return;
  }

  if (dictionaryEntries.length === 0) {
    resultCount.textContent = "El diccionario todavía no está disponible.";
    showEmptyMessage("Conéctate a internet para cargar el diccionario.");
    return;
  }

  const matches = [];
  let hasExactMatch = false;
  dictionaryEntries.forEach((entry, index) => {
    const word = normalizeText(entry.word);
    const translation = normalizeText(entry.translation);
    if (word === query || translation === query) hasExactMatch = true;
    let rank = -1;

    if (word === query) rank = 0;
    else if (word.startsWith(query)) rank = 1;
    else if (word.includes(query)) rank = 2;
    else if (translation.includes(query)) rank = 3;

    if (rank >= 0) matches.push({ entry, index, rank });
  });

  newWordSuggestion.hidden = hasExactMatch;

  matches.sort((first, second) => first.rank - second.rank || first.index - second.index);
  const visibleMatches = matches.slice(0, MAX_VISIBLE_RESULTS);
  const countText = matches.length === 1 ? "1 resultado" : `${matches.length} resultados`;
  resultCount.textContent = matches.length > MAX_VISIBLE_RESULTS
    ? `${countText} · se muestran los primeros ${MAX_VISIBLE_RESULTS}.`
    : countText;

  if (matches.length === 0) {
    showEmptyMessage("No se encontraron coincidencias.");
    return;
  }

  const fragment = document.createDocumentFragment();
  visibleMatches.forEach(({ entry }) => {
    const item = document.createElement("li");
    item.className = "result-row";

    const word = document.createElement("span");
    word.className = "result-word";
    appendHighlightedText(word, entry.word, query);

    const translation = document.createElement("span");
    translation.className = "result-translation";
    if (entry.translation) {
      appendHighlightedText(translation, entry.translation, query);
    } else {
      translation.classList.add("is-missing");
      translation.textContent = "Sin traducción todavía.";
    }

    item.append(word, translation, createSuggestionButton(entry));
    fragment.append(item);
  });
  resultsList.append(fragment);
}

function saveCsv(csvText) {
  try {
    localStorage.setItem(DICTIONARY_STORAGE_KEY, csvText);
  } catch (error) {
    console.warn("No se pudo guardar el diccionario para uso sin conexión.", error);
  }
}

function readCachedCsv() {
  try {
    return localStorage.getItem(DICTIONARY_STORAGE_KEY);
  } catch (error) {
    console.warn("No se pudo leer el diccionario guardado.", error);
    return null;
  }
}

async function fetchCsv(url) {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error(`No se pudo cargar el archivo (${response.status}).`);
  return response.text();
}

async function loadDictionary() {
  let cachedCsv = readCachedCsv();

  if (cachedCsv) {
    try {
      dictionaryEntries = parseDictionary(cachedCsv);
      renderResults();
      dataStatus.textContent = "Diccionario listo · copia guardada en este dispositivo.";
    } catch (error) {
      console.warn("La copia guardada no se pudo leer; se buscará una versión nueva.", error);
      cachedCsv = null;
    }
  }

  let latestCsv;
  let source = "";
  try {
    latestCsv = await fetchCsv(REMOTE_CSV_URL);
    source = "GitHub";
  } catch {
    try {
      latestCsv = await fetchCsv(LOCAL_CSV_URL);
      source = "este sitio";
    } catch (error) {
      if (dictionaryEntries.length > 0) {
        dataStatus.textContent = "Sin conexión · se está usando la copia guardada.";
      } else {
        dataStatus.textContent = "No se pudo cargar el diccionario. Revisa tu conexión e inténtalo de nuevo.";
        resultCount.textContent = "Diccionario no disponible.";
        showEmptyMessage("No se pudo cargar el archivo del diccionario.");
      }
      console.warn("No se pudo cargar el CSV remoto ni el archivo local.", error);
      return;
    }
  }

  try {
    const latestEntries = parseDictionary(latestCsv);
    if (latestCsv !== cachedCsv) saveCsv(latestCsv);
    dictionaryEntries = latestEntries;
    renderResults();
    dataStatus.textContent = `Diccionario actualizado desde ${source} · ${latestEntries.length.toLocaleString("es")} entradas.`;
  } catch (error) {
    console.error("No se pudo interpretar el archivo del diccionario.", error);
    if (dictionaryEntries.length > 0) {
      dataStatus.textContent = "No se pudo actualizar · se está usando la copia guardada.";
    } else {
      dataStatus.textContent = "El archivo del diccionario no tiene el formato esperado.";
      resultCount.textContent = "Diccionario no disponible.";
      showEmptyMessage("No se pudo interpretar el archivo del diccionario.");
    }
  }
}

searchInput.addEventListener("input", renderResults);
suggestNewWord.addEventListener("click", () => {
  openSuggestionDialog({ word: searchInput.value.trim() });
});
document.querySelector("#cancel-suggestion").addEventListener("click", () => suggestionDialog.close());
continueSuggestion.addEventListener("click", continueToSuggestion);
suggestionDialog.addEventListener("close", () => { suggestionAttempt += 1; });
clearButton.addEventListener("click", () => {
  searchInput.value = "";
  renderResults();
  searchInput.focus();
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch((error) => {
      console.warn("No se pudo activar el modo sin conexión.", error);
    });
  });
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { findHighlightRange, normalizeText, parseCsv, parseDictionary };
}

loadDictionary();
