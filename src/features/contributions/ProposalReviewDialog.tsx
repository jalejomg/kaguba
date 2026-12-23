import { useDictionaryContext } from "../dictionary/context";
import { useEffect, useRef, useState } from "preact/hooks";
import type { Account, Proposal, ReviewDecision } from "../../infrastructure/api";
import { Modal } from "./Modal";
import { describeEntry, errorMessage, operationLabels, proposalStatuses, proposedText } from "./model";
import type { ChangeContext } from "./model";

interface Props {
  id: string;
  account: Account;
  onBack: () => void;
  onEdit: (context: ChangeContext) => void;
  onReviewed: (message: string, synchronize: boolean) => void;
}

export function ProposalReviewDialog({ id, account, onBack, onEdit, onReviewed }: Props) {
  const {api} = useDictionaryContext();
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const reason = useRef<HTMLTextAreaElement>(null);
  const suggestion = useRef<HTMLTextAreaElement>(null);
  const closure = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    void api.getProposal(id, controller.signal).then(result => {
      if (!controller.signal.aborted) setProposal(result);
    }).catch(error => {
      if (!controller.signal.aborted) setLoadError(errorMessage(error));
    });
    return () => controller.abort();
  }, [api,id]);

  async function doAction(action: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setActionError("");
    try {
      await action();
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  function edit(current: Proposal) {
    void doAction(async () => {
      const entry = current.entry_id ? await api.getEntry(current.entry_id) : current.base;
      const translationId = current.operation === "update_translation" ? current.payload.translationId : null;
      const translation = translationId ? entry?.translations.find(item => item.id === translationId) : null;
      if (translationId && !translation) throw Error("La traducción ya no está disponible.");
      onEdit({ operation: current.operation, entry, translation: translation ?? null, proposal: current });
    });
  }

  function review(current: Proposal, decision: ReviewDecision) {
    void doAction(async () => {
      const status = await api.review(current.id, {
        version: current.version,
        decision,
        reason: decision === "deny" ? reason.current?.value ?? "" : "",
        suggestion: decision === "deny" ? suggestion.current?.value ?? "" : "",
      });
      onReviewed(status.status === "applied" ? "Propuesta aplicada." : "Revisión guardada. La propuesta sigue abierta.", true);
    });
  }

  function close(current: Proposal) {
    void doAction(async () => {
      await api.close(current.id, { version: current.version, reason: closure.current?.value ?? "" });
      onReviewed("Propuesta cerrada.", false);
    });
  }

  const ownProposal = proposal?.author_id === account.user?.id;
  const canReview = account.role === "editor" || account.role === "admin";
  return (
    <Modal id="review-dialog" title={proposal ? operationLabels[proposal.operation] : "Propuesta"} onDismiss={onBack} busy={busy}>
      <div id="review-content">
        {!proposal && (loadError ? <p role="alert">{loadError}</p> : <p role="status">Cargando…</p>)}
        {proposal && (
          <div class="review-detail">
            <p>{proposalStatuses[proposal.status]} · {proposal.author_name} · versión {proposal.version}</p>
            <section><strong>Estado al proponer</strong><p>{describeEntry(proposal.base)}</p></section>
            <section><strong>Cambio propuesto</strong><p>{proposedText(proposal)}</p></section>
            <p>{proposal.approvals} aprobación(es) de editores</p>
            {proposal.reviews.map(item => (
              <section key={item.reviewerId}>
                <strong>{item.name} · {item.decision === "approve" ? "Aprobó" : "Denegó"}</strong>
                {item.reason && <p>Motivo: {item.reason}</p>}
                {item.suggestion && <p>Sugerencia: {item.suggestion}</p>}
              </section>
            ))}
            {proposal.closure_reason && <p>Motivo de cierre: {proposal.closure_reason}</p>}
            {proposal.status === "open" && ownProposal && (
              <button class="suggestion-button" type="button" disabled={busy} onClick={() => edit(proposal)}>Editar propuesta</button>
            )}
            {proposal.status === "open" && canReview && !ownProposal && (
              <>
                <label>Motivo de denegación (opcional)
                  <textarea ref={reason} name="reason" maxLength={4000} />
                </label>
                <label>Corrección sugerida (opcional)
                  <textarea ref={suggestion} name="suggestion" maxLength={4000} />
                </label>
                <button class="suggestion-button" type="button" disabled={busy} onClick={() => review(proposal, "approve")}>Aprobar</button>
                <button class="suggestion-button" type="button" disabled={busy} onClick={() => review(proposal, "deny")}>Denegar</button>
              </>
            )}
            {proposal.status === "open" && account.role === "admin" && (
              <>
                <label>Motivo de cierre (opcional)
                  <textarea ref={closure} name="closeReason" maxLength={4000} />
                </label>
                <button class="suggestion-button" type="button" disabled={busy} onClick={() => close(proposal)}>Cerrar sin aplicar</button>
              </>
            )}
          </div>
        )}
      </div>
      <p id="review-error" role="alert" hidden={!actionError}>{actionError}</p>
      <div class="dialog-actions">
        <button id="review-close" class="suggestion-button secondary-button" type="button" disabled={busy} onClick={onBack}>Volver</button>
      </div>
    </Modal>
  );
}
