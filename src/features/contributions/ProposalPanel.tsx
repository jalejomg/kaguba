import { useDictionaryContext } from "../dictionary/context";
import { useEffect, useRef, useState } from "preact/hooks";
import type { Member, Page, Proposal, ProposalMode } from "../../infrastructure/api";
import { Modal } from "./Modal";
import { errorMessage, operationLabels, proposalStatuses } from "./model";

export type PanelMode = ProposalMode | "members";

export interface PanelLocation {
  mode: PanelMode;
  offset: number;
}

type PanelPage = { mode: "members"; page: Page<Member> } | { mode: ProposalMode; page: Page<Proposal> };
type PanelResult = { key: string; page: PanelPage } | { key: string; error: string };

const titles: Record<PanelMode, string> = {
  mine: "Mis propuestas",
  review: "Propuestas pendientes",
  members: "Administrar usuarios",
};

interface Props {
  location: PanelLocation;
  onDismiss: () => void;
  onNavigate: (offset: number) => void;
  onReview: (id: string) => void;
  notify: (message: string) => void;
}

export function ProposalPanel({ location: { mode, offset }, onDismiss, onNavigate, onReview, notify }: Props) {
  const {api} = useDictionaryContext();
  const [result, setResult] = useState<PanelResult | null>(null);
  const [reload, setReload] = useState(0);
  const [roleError, setRoleError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const key = `${mode}:${offset}:${reload}`;
  const response = result?.key === key ? result : null;

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const page: PanelPage = mode === "members"
          ? { mode, page: await api.listMembers(offset, controller.signal) }
          : { mode, page: await api.listProposals(mode, offset, controller.signal) };
        if (!controller.signal.aborted) setResult({ key, page });
      } catch (error) {
        if (!controller.signal.aborted) setResult({ key, error: errorMessage(error) });
      }
    }
    void load();
    return () => controller.abort();
  }, [api,key,mode,offset]);

  async function changeRole(member: Member) {
    if (pending.current || member.role === "admin") return;
    pending.current = true;
    setBusy(true);
    setRoleError("");
    try {
      await api.setRole(member.id, member.role === "editor" ? "reader" : "editor");
      notify("Permisos actualizados.");
      setReload(previous => previous + 1);
    } catch (error) {
      setRoleError(errorMessage(error));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const data = response && "page" in response ? response.page : null;
  return (
    <Modal id="panel-dialog" title={titles[mode]} onDismiss={onDismiss} busy={busy}>
      <div id="panel-content">
        {!response && <p role="status">Cargando…</p>}
        {response && "error" in response && <p role="alert">{response.error}</p>}
        {data && (
          <div class="panel-list">
            {!data.page.items.length && <p>No hay elementos disponibles.</p>}
            {data.mode === "members" ? data.page.items.map(member => (
              <section key={member.id} class="panel-item">
                <strong>{member.display_name}</strong>
                <span>{member.email ?? ""}</span>
                <span>{member.role}</span>
                {member.role !== "admin" && (
                  <button class="suggestion-button" type="button" disabled={busy} onClick={() => void changeRole(member)}>
                    {member.role === "editor" ? "Quitar permiso de editor" : "Dar permiso de editor"}
                  </button>
                )}
              </section>
            )) : data.page.items.map(proposal => (
              <section key={proposal.id} class="panel-item">
                <strong>{operationLabels[proposal.operation]} · {
                  proposal.operation === "create_entry" || proposal.operation === "update_word"
                    ? proposal.payload.word : proposal.base.word
                }</strong>
                <span>{proposalStatuses[proposal.status]} · {proposal.approvals} aprobación(es) de editores</span>
                <span>{proposal.author_name}</span>
                <button class="suggestion-button" type="button" onClick={() => onReview(proposal.id)}>Ver propuesta</button>
              </section>
            ))}
            {offset > 0 && (
              <button class="suggestion-button" type="button" disabled={busy}
                onClick={() => onNavigate(Math.max(0, offset - (mode === "members" ? 100 : 50)))}>Anterior</button>
            )}
            {data.page.nextOffset !== null && (
              <button class="suggestion-button" type="button" disabled={busy}
                onClick={() => {
                  const nextOffset = data.page.nextOffset;
                  if (nextOffset !== null) onNavigate(nextOffset);
                }}>Siguiente</button>
            )}
          </div>
        )}
      </div>
      {roleError && <p role="alert">{roleError}</p>}
      <div class="dialog-actions">
        <button id="panel-close" class="suggestion-button secondary-button" type="button" disabled={busy}
          onClick={onDismiss}>Cerrar</button>
      </div>
    </Modal>
  );
}
