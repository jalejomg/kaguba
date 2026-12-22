"use strict";

const KoguiContributions = (() => {
  const dictionaryId = "kogui-es";
  const base = "/api/dictionaries/" + dictionaryId;
  const $ = s => document.querySelector(s);
  const changeDialog = $("#change-dialog"), panel = $("#panel-dialog"), reviewDialog = $("#review-dialog");
  let account = { user: null, role: "anonymous" }, context = null, panelMode = "mine", panelOffset = 0;
  let panelRequest = 0, restoredKey = null;
  const labels = {
    create_entry: "Nueva palabra", update_word: "Corregir palabra",
    add_translation: "Agregar traducción", update_translation: "Corregir traducción",
  };
  const statuses = { open: "Abierta", applied: "Aplicada", closed: "Cerrada por administración" };
  function el(tag, value, className) {
    const node = document.createElement(tag);
    if (value !== undefined && value !== null) node.textContent = String(value);
    if (className) node.className = className;
    return node;
  }
  function button(label, fn) {
    const node = el("button", label, "suggestion-button");
    node.type = "button";
    node.addEventListener("click", fn);
    return node;
  }
  function notice(message) {
    const node = $("#app-notice") || el("p", "", "notice");
    node.id = "app-notice"; node.setAttribute("role", "status");
    if (!node.parentNode) document.querySelector("main").prepend(node);
    node.textContent = message;
  }
  function errorAt(selector, message) {
    const node = $(selector);
    node.textContent = message || ""; node.hidden = !message;
  }
  async function api(path, method = "GET", body) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    let response;
    try {
      response = await fetch(path, {
        method, credentials: "same-origin", cache: "no-store", signal: controller.signal,
        headers: body === undefined ? {} : { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } finally { clearTimeout(timeout); }
    let data;
    try { data = await response.json(); } catch { throw Error("No se pudo conectar al servicio."); }
    if (!response.ok) throw Error(data.error || "No se pudo completar la solicitud.");
    return data;
  }
  const canReview = () => ["editor", "admin"].includes(account.role);
  function draftKey(userId) { return "kogui-draft:" + dictionaryId + ":" + (userId || "guest"); }
  function readDraft(key) {
    try { return JSON.parse(localStorage.getItem(key) || "null"); } catch { return null; }
  }
  function writeDraft(draft) {
    try { localStorage.setItem(draftKey(account.user?.id), JSON.stringify(draft)); return true; }
    catch { notice("No se pudo guardar el borrador en este dispositivo."); return false; }
  }
  function removeDraft() {
    try {
      localStorage.removeItem(draftKey(account.user?.id));
      if (restoredKey) localStorage.removeItem(restoredKey);
      restoredKey = null;
    } catch { /* Storage may be disabled. */ }
  }
  function updateDraftButton() {
    $("#saved-draft").hidden = !readDraft(draftKey(account.user?.id)) && !readDraft(draftKey(null));
  }
  async function refreshAccount() {
    try {
      let me = await api(base + "/me");
      if (me.user && !me.joined) {
        await api(base + "/join", "POST", {});
        me = await api(base + "/me");
      }
      account = me;
      $("#account-status").textContent = me.user ? me.user.display_name + " · " +
        ({ reader: "lector", editor: "editor", admin: "administrador" }[me.role] || me.role) : me.loginConfigured ? "Sin sesión" : "Inicio de sesión aún no configurado";
      $("#login-link").hidden = !!me.user || !me.loginConfigured;
      $("#my-proposals").hidden = !me.user;
      $("#logout").hidden = !me.user;
      $("#manage-users").hidden = me.role !== "admin";
      $("#notifications").hidden = !canReview();
      if (canReview()) {
        await refreshCount();
      }
    } catch {
      account = { user: null, role: "anonymous" };
      $("#account-status").textContent = "Cuenta no disponible sin conexión";
      $("#login-link").hidden = false;
      for (const selector of ["#my-proposals", "#logout", "#manage-users", "#notifications"]) $(selector).hidden = true;
    }
    updateDraftButton();
  }
  async function refreshCount() {
    if (!canReview() || document.hidden || !navigator.onLine) return;
    try {
      const count = await api(base + "/proposals/count");
      $("#notification-count").textContent = count.count > 99 ? "99+" : String(count.count);
      const label = count.count === 1 ? "1 propuesta pendiente" : count.count + " propuestas pendientes";
      $("#notifications").setAttribute("aria-label", label);
      $("#notifications").title = label;
    } catch { /* Keep the last known count until the next refresh. */ }
  }
  function field(label, name, value, multiline = false, required = true, max = 4000) {
    const wrapper = el("label", label);
    const input = el(multiline ? "textarea" : "input");
    input.name = name; input.value = value || ""; input.required = required; input.maxLength = max;
    if (!multiline) input.type = "text";
    wrapper.append(input); return wrapper;
  }
  function open(operation, entry = null, translation = null, initialWord = "", proposal = null, draft = null) {
    restoredKey = null;
    context = { operation, entry, translation, proposal };
    $("#reload-entry").hidden = true;
    const fields = $("#change-fields");
    fields.replaceChildren(); fields.className = "field-list";
    $("#change-title").textContent = proposal ? "Editar propuesta" : labels[operation];
    const p = proposal?.payload || {};
    if (operation === "create_entry") {
      fields.append(field("Palabra", "word", draft?.word ?? p.word ?? initialWord, false, true, 200));
      fields.append(field("Traducciones, una por línea (opcional)", "translations",
        draft?.translations ?? (p.translations || []).map(t => t.text).join("\n"), true, false, 4000));
    } else if (operation === "update_word") {
      fields.append(field("Palabra", "word", draft?.word ?? p.word ?? entry?.word, false, true, 200));
    } else {
      const current = operation === "update_translation" ? (p.text ?? translation?.text) : "";
      fields.append(field("Traducción", "text", draft?.text ?? current, true));
    }
    if (entry) {
      const reference = el("p", "Entrada actual · " + describe(entry), "notice");
      reference.id = "entry-reference"; fields.prepend(reference);
    }
    if (proposal && entry && proposal.base_version !== entry.version)
      fields.prepend(el("p", "La entrada cambió. Revisa los datos antes de enviar una nueva versión.", "notice"));
    if (canReview() && !proposal) {
      const label = el("label", "Publicación");
      const select = el("select"); select.name = "mode";
      for (const [value, labelText] of [["direct", "Aplicar directamente"], ["proposal", "Enviar para revisión"]]) {
        const option = el("option", labelText); option.value = value; select.append(option);
      }
      if (draft?.mode === "proposal") select.value = "proposal";
      select.addEventListener("change", () => {
        $("#change-submit").textContent = select.value === "direct" ? "Aplicar cambio" : "Enviar propuesta";
      });
      label.append(select); fields.append(label);
    }
    if (!account.user) fields.append(el("p", "Inicia sesión para enviar. Puedes guardar un borrador en este dispositivo."));
    $("#change-submit").textContent = proposal ? "Guardar nueva versión" :
      !account.user ? "Entrar para enviar" : canReview() && draft?.mode !== "proposal" ? "Aplicar cambio" : "Enviar propuesta";
    errorAt("#change-error", "");
    if (!changeDialog.open) changeDialog.showModal();
  }
  function values() {
    const form = new FormData($("#change-form"));
    const result = {};
    for (const [key, value] of form.entries()) result[key] = String(value).trim();
    return result;
  }
  function payload(v) {
    const { operation, entry, translation } = context;
    const result = { operation };
    if (entry) { result.entryId = entry.id; result.baseVersion = entry.version; }
    if (operation === "create_entry") {
      result.word = v.word;
      result.translations = (v.translations || "").split(/\r?\n/).map(t => t.trim()).filter(Boolean);
    } else if (operation === "update_word") result.word = v.word;
    else {
      result.text = v.text;
      if (operation === "update_translation") result.translationId = translation?.id;
    }
    return result;
  }
  function saveDraft() {
    if (!context) return false;
    return writeDraft({ context, values: values() });
  }
  async function submit(event) {
    event.preventDefault();
    if (!context) return;
    if (!account.user) {
      if (!navigator.onLine || !account.loginConfigured) {
        errorAt("#change-error", "El inicio de sesión no está disponible. Puedes guardar un borrador.");
        return;
      }
      if (saveDraft()) location.assign("/api/auth/login?dictionary=" + dictionaryId);
      return;
    }
    const v = values(), data = payload(v);
    const proposal = context.proposal;
    const submitButton = $("#change-submit"); submitButton.disabled = true;
    errorAt("#change-error", "");
    try {
      if (proposal) {
        await api(base + "/proposals/" + proposal.id, "PATCH", { ...data, version: proposal.version });
      } else if (canReview() && v.mode === "direct") {
        await api(base + "/edits", "POST", data);
      } else await api(base + "/proposals", "POST", data);
      removeDraft(); updateDraftButton(); changeDialog.close();
      notice(proposal ? "Nueva versión guardada. Las revisiones anteriores ya no cuentan." :
        canReview() && v.mode === "direct" ? "Cambio publicado." : "Propuesta enviada.");
      await window.KoguiApp?.refresh();
      await refreshAccount();
    } catch (error) {
      errorAt("#change-error", error.message || "No se pudo enviar.");
      if (context.entry) $("#reload-entry").hidden = false;
    }
    finally { submitButton.disabled = false; }
  }
  async function restoreDraft() {
    let key = draftKey(account.user?.id);
    let draft = readDraft(key);
    if (!draft && account.user) { key = draftKey(null); draft = readDraft(key); }
    if (!draft?.context || !labels[draft.context.operation]) { updateDraftButton(); return; }
    const c = draft.context;
    open(c.operation, c.entry, c.translation, "", c.proposal, draft.values || {});
    restoredKey = key;
    notice("Borrador restaurado. Revisa los datos antes de enviarlo.");
  }
  function beginPanel(title, mode, offset) {
    panelMode = mode; panelOffset = offset;
    $("#panel-title").textContent = title;
    $("#panel-content").replaceChildren(el("p", "Cargando…"));
    if (!panel.open) panel.showModal();
    return ++panelRequest;
  }
  async function openPanel(mode, offset = 0) {
    const title = mode === "members" ? "Administrar usuarios" : mode === "review" ? "Propuestas pendientes" : "Mis propuestas";
    const token = beginPanel(title, mode, offset);
    try {
      const data = await api(mode === "members" ? base + "/members?offset=" + offset :
        base + "/proposals?offset=" + offset + (mode === "mine" ? "&mine=1" : ""));
      if (token !== panelRequest) return;
      const list = el("div", undefined, "panel-list");
      if (!data.items.length) list.append(el("p", "No hay elementos disponibles."));
      for (const item of data.items) {
        const card = el("section", undefined, "panel-item");
        if (mode === "members") {
          card.append(el("strong", item.display_name), el("span", item.email || ""), el("span", item.role));
          if (item.role !== "admin") card.append(button(item.role === "editor" ? "Quitar permiso de editor" : "Dar permiso de editor", async () => {
            try {
              await api(base + "/members/" + item.id, "PATCH", { role: item.role === "editor" ? "reader" : "editor" });
              notice("Permisos actualizados."); await openPanel("members", offset);
            } catch (error) { notice(error.message); }
          }));
        } else {
          card.append(el("strong", labels[item.operation] + " · " + (item.payload.word || item.base?.word || "")),
            el("span", statuses[item.status] + " · " + item.approvals + " aprobación(es) de editores"),
            el("span", item.author_name));
          card.append(button("Ver propuesta", () => showReview(item.id, mode, offset)));
        }
        list.append(card);
      }
      if (offset) list.append(button("Anterior", () => openPanel(mode, Math.max(0, offset - (mode === "members" ? 100 : 50)))));
      if (data.nextOffset !== null) list.append(button("Siguiente", () => openPanel(mode, data.nextOffset)));
      $("#panel-content").replaceChildren(list);
    } catch (error) {
      if (token === panelRequest) $("#panel-content").replaceChildren(el("p", error.message));
    }
  }
  function describe(entry) {
    if (!entry) return "Entrada nueva";
    return entry.word + (entry.translations?.length ? " — " + entry.translations.map(t => t.text).join(" · ") : " — Sin traducción");
  }
  function proposedText(p) {
    if (p.operation === "create_entry") return p.payload.word + " — " + (p.payload.translations || []).map(t => t.text).join(" · ");
    if (p.operation === "update_word") return p.payload.word;
    if (p.operation === "add_translation") return p.payload.translation.text;
    return p.payload.text;
  }
  async function editProposal(p) {
    let entry = p.base, translation = null;
    try {
      if (p.entry_id) {
        entry = await api(base + "/entries/" + p.entry_id);
        if (p.operation === "update_translation") {
          translation = entry.translations.find(t => t.id === p.payload.translationId);
          if (!translation) throw Error("La traducción ya no está disponible.");
        }
      }
      reviewDialog.close();
      open(p.operation, entry, translation, "", p);
    } catch (error) { errorAt("#review-error", error.message); }
  }
  async function showReview(id, mode, offset) {
    panel.close();
    errorAt("#review-error", "");
    const content = $("#review-content");
    content.replaceChildren(el("p", "Cargando…"));
    if (!reviewDialog.open) reviewDialog.showModal();
    try {
      const p = await api(base + "/proposals/" + id);
      $("#review-title").textContent = labels[p.operation];
      const detail = el("div", undefined, "review-detail");
      detail.append(el("p", statuses[p.status] + " · " + p.author_name + " · versión " + p.version));
      const before = el("section"), after = el("section");
      before.append(el("strong", "Estado al proponer"), el("p", describe(p.base)));
      after.append(el("strong", "Cambio propuesto"), el("p", proposedText(p)));
      detail.append(before, after, el("p", p.approvals + " aprobación(es) de editores"));
      for (const r of p.reviews) {
        const line = el("section");
        line.append(el("strong", r.name + " · " + (r.decision === "approve" ? "Aprobó" : "Denegó")));
        if (r.reason) line.append(el("p", "Motivo: " + r.reason));
        if (r.suggestion) line.append(el("p", "Sugerencia: " + r.suggestion));
        detail.append(line);
      }
      if (p.closure_reason) detail.append(el("p", "Motivo de cierre: " + p.closure_reason));
      if (p.status === "open" && p.author_id === account.user?.id)
        detail.append(button("Editar propuesta", () => editProposal(p)));
      if (p.status === "open" && canReview() && p.author_id !== account.user?.id) {
        const reason = field("Motivo de denegación (opcional)", "reason", "", true, false);
        const suggestion = field("Corrección sugerida (opcional)", "suggestion", "", true, false);
        detail.append(reason, suggestion);
        const perform = async decision => {
          const r = reason.querySelector("textarea").value;
          const s = suggestion.querySelector("textarea").value;
          try {
            const result = await api(base + "/proposals/" + p.id + "/review", "POST",
              { version: p.version, decision, reason: decision === "deny" ? r : "", suggestion: decision === "deny" ? s : "" });
            reviewDialog.close();
            notice(result.status === "applied" ? "Propuesta aplicada." : "Revisión guardada. La propuesta sigue abierta.");
            await window.KoguiApp?.refresh(); await refreshAccount(); await openPanel(mode, offset);
          } catch (error) { errorAt("#review-error", error.message); }
        };
        detail.append(button("Aprobar", () => perform("approve")), button("Denegar", () => perform("deny")));
      }
      if (p.status === "open" && account.role === "admin") {
        const reason = field("Motivo de cierre (opcional)", "closeReason", "", true, false);
        detail.append(reason, button("Cerrar sin aplicar", async () => {
          try {
            await api(base + "/proposals/" + p.id + "/close", "POST",
              { version: p.version, reason: reason.querySelector("textarea").value });
            reviewDialog.close(); notice("Propuesta cerrada."); await refreshAccount(); await openPanel(mode, offset);
          } catch (error) { errorAt("#review-error", error.message); }
        }));
      }
      content.replaceChildren(detail);
    } catch (error) { content.replaceChildren(el("p", error.message)); }
  }
  $("#reload-entry").addEventListener("click", async () => {
    if (!context?.entry) return;
    try {
      const entry = await api(base + "/entries/" + context.entry.id);
      if (context.operation === "update_translation") {
        const translation = entry.translations.find(t => t.id === context.translation?.id);
        if (!translation) throw Error("La traducción ya no está disponible.");
        context.translation = translation;
      }
      context.entry = entry;
      if ($("#entry-reference")) $("#entry-reference").textContent = "Entrada actual · " + describe(entry);
      $("#reload-entry").hidden = true;
      errorAt("#change-error", "Entrada actualizada. Revisa tus datos antes de enviar.");
    } catch (error) { errorAt("#change-error", error.message); }
  });
  $("#change-form").addEventListener("submit", submit);
  $("#change-cancel").addEventListener("click", () => changeDialog.close());
  $("#save-draft").addEventListener("click", () => {
    if (saveDraft()) { changeDialog.close(); updateDraftButton(); notice("Borrador guardado en este dispositivo."); }
  });
  $("#login-link").addEventListener("click", event => {
    if (!navigator.onLine) { event.preventDefault(); notice("Necesitas conexión para iniciar sesión."); }
  });
  $("#saved-draft").addEventListener("click", restoreDraft);
  $("#my-proposals").addEventListener("click", () => openPanel("mine"));
  $("#notifications").addEventListener("click", () => openPanel("review"));
  $("#manage-users").addEventListener("click", () => openPanel("members"));
  $("#panel-close").addEventListener("click", () => { panelRequest++; panel.close(); });
  $("#review-close").addEventListener("click", () => { reviewDialog.close(); openPanel(panelMode, panelOffset); });
  reviewDialog.addEventListener("cancel", () => { setTimeout(() => openPanel(panelMode, panelOffset), 0); });
  $("#logout").addEventListener("click", async () => {
    try {
      await api("/api/auth/logout", "POST", {});
      await refreshAccount(); notice("Sesión cerrada.");
    } catch (error) { notice(error.message); }
  });
  if (new URL(location.href).searchParams.has("auth_error")) {
    notice("No se pudo iniciar sesión. Inténtalo de nuevo.");
    history.replaceState(null, "", location.pathname);
  }
  setInterval(refreshCount, 90000);
  window.addEventListener("online", refreshAccount);
  window.addEventListener("offline", refreshAccount);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshAccount(); });
  refreshAccount();
  return { open };
})();
