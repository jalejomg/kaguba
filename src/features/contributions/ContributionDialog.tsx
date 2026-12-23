import { useDictionaryContext } from "../dictionary/context";
import { useRef, useState } from "preact/hooks";
import type { Account } from "../../infrastructure/api";
import { clearDraftOnSuccess, saveDraft } from "./drafts";
import type { Draft } from "./drafts";
import { Modal } from "./Modal";
import { changePayload, describeEntry, errorMessage, formDefaults, formValues, operationLabels } from "./model";
import type { ChangeValues } from "./model";

interface Props {
  initial: Draft;
  restoredKey?: string;
  account: Account | null;
  onDismiss: () => void;
  onDraftChange: () => void;
  notify: (message: string) => void;
  onSubmitted: () => void;
}

export function ContributionDialog({ initial, restoredKey, account, onDismiss, onDraftChange, notify, onSubmitted }: Props) {
  const {api,login,summary} = useDictionaryContext();
  const [context, setContext] = useState(initial.context);
  const [defaults] = useState(() => formDefaults(initial.context, initial.values));
  const [mode, setMode] = useState(defaults.mode ?? "direct");
  const [message, setMessage] = useState("");
  const [canReload, setCanReload] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const { operation, entry, proposal } = context;
  const userId = account?.user?.id;
  const editor = account?.role === "editor" || account?.role === "admin";
  const title = proposal ? "Editar propuesta" : operationLabels[operation];
  const submitLabel = proposal ? "Guardar nueva versión" : !userId ? "Entrar para enviar" :
    editor && mode === "direct" ? "Aplicar cambio" : "Enviar propuesta";

  function store(values: ChangeValues) {
    if (!saveDraft({ context, values }, userId,summary.id)) {
      setMessage("No se pudo guardar el borrador en este dispositivo.");
      return false;
    }
    onDraftChange();
    return true;
  }

  async function submit(values: ChangeValues) {
    if (pending.current) return;
    if (!userId) {
      if (!navigator.onLine || !account?.loginConfigured) {
        setMessage("El inicio de sesión no está disponible. Puedes guardar un borrador.");
      } else if (store(values)) location.assign(login);
      return;
    }

    pending.current = true;
    setBusy(true);
    setMessage("");
    const direct = editor && values.mode === "direct";
    const clearDraft = clearDraftOnSuccess(userId,restoredKey,summary.id);
    try {
      const payload = changePayload(context, values);
      if (proposal) await api.updateProposal(proposal.id, proposal.version, payload);
      else if (direct) await api.publish(payload);
      else await api.createProposal(payload);
    } catch (error) {
      setMessage(errorMessage(error, "No se pudo enviar."));
      setCanReload(!!entry);
      return;
    } finally {
      pending.current = false;
      setBusy(false);
    }
    clearDraft();
    onDraftChange();
    notify(proposal ? "Nueva versión guardada. Las revisiones anteriores ya no cuentan." :
      direct ? "Cambio publicado." : "Propuesta enviada.");
    onSubmitted();
  }

  async function reloadEntry() {
    if (!entry || pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      const latest = await api.getEntry(entry.id);
      const translation = operation === "update_translation"
        ? latest.translations.find(item => item.id === context.translation?.id)
        : null;
      if (operation === "update_translation" && !translation) throw Error("La traducción ya no está disponible.");
      setContext({ ...context, entry: latest, translation: translation ?? null });
      setCanReload(false);
      setMessage("Entrada actualizada. Revisa tus datos antes de enviar.");
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <Modal id="change-dialog" title={title} onDismiss={onDismiss} busy={busy}>
      <form id="change-form" ref={form} onSubmit={event => {
        event.preventDefault();
        void submit(formValues(new FormData(event.currentTarget)));
      }}>
        <div id="change-fields" class="field-list">
          {proposal && entry && proposal.base_version !== entry.version && (
            <p class="notice">La entrada cambió. Revisa los datos antes de enviar una nueva versión.</p>
          )}
          {entry && <p id="entry-reference" class="notice">Entrada actual · {describeEntry(entry)}</p>}
          {(operation === "create_entry" || operation === "update_word") && (
            <label>Palabra
              <input type="text" name="word" defaultValue={defaults.word ?? ""} required maxLength={200} />
            </label>
          )}
          {operation === "create_entry" && (
            <label>Traducciones, una por línea (opcional)
              <textarea name="translations" defaultValue={defaults.translations ?? ""} maxLength={4000} />
            </label>
          )}
          {(operation === "add_translation" || operation === "update_translation") && (
            <label>Traducción
              <textarea name="text" defaultValue={defaults.text ?? ""} required maxLength={4000} />
            </label>
          )}
          {editor && !proposal && (
            <label>Publicación
              <select name="mode" value={mode} onChange={event => {
                setMode(event.currentTarget.value === "proposal" ? "proposal" : "direct");
              }}>
                <option value="direct">Aplicar directamente</option>
                <option value="proposal">Enviar para revisión</option>
              </select>
            </label>
          )}
          {!userId && <p>Inicia sesión para enviar. Puedes guardar un borrador en este dispositivo.</p>}
        </div>
        <p id="change-error" role="alert" hidden={!message}>{message}</p>
        <button id="reload-entry" class="suggestion-button" type="button" hidden={!canReload} disabled={busy}
          onClick={() => void reloadEntry()}>Actualizar entrada de referencia</button>
        <div class="dialog-actions">
          <button id="change-cancel" class="suggestion-button secondary-button" type="button" disabled={busy}
            onClick={onDismiss}>Cancelar</button>
          <button id="save-draft" class="suggestion-button secondary-button" type="button" disabled={busy}
            onClick={() => {
              if (pending.current || !form.current || !store(formValues(new FormData(form.current)))) return;
              onDismiss();
              notify("Borrador guardado en este dispositivo.");
            }}>Guardar borrador</button>
          <button id="change-submit" class="suggestion-button primary-button" type="submit" disabled={busy}>
            {submitLabel}
          </button>
        </div>
      </form>
    </Modal>
  );
}
