import { useDictionaryContext } from "../dictionary/context";
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { Entry, Operation, Translation } from "../../../backend/types";
import type { Account } from "../../infrastructure/api";
import { ContributionDialog } from "./ContributionDialog";
import { draftKey, findDraft } from "./drafts";
import type { Draft } from "./drafts";
import { errorMessage } from "./model";
import type { ChangeContext } from "./model";
import { ProposalPanel } from "./ProposalPanel";
import type { PanelLocation, PanelMode } from "./ProposalPanel";
import { ProposalReviewDialog } from "./ProposalReviewDialog";

interface Options {
  account: Account | null;
  refreshDictionary: () => Promise<void> | void;
  refreshAccount: () => Promise<void> | void;
  notify: (message: string) => void;
}

type PrivateDialog =
  | { kind: "panel"; location: PanelLocation; userId: string }
  | { kind: "review"; id: string; location: PanelLocation; userId: string };
type DialogState = PrivateDialog | { kind: "change"; id: number; draft: Draft; restoredKey?: string };

function panelAllowed(mode: PanelMode, account: Account | null): boolean {
  if (!account?.user) return false;
  if (mode === "members") return account.role === "admin";
  return mode === "mine" || account.role === "editor" || account.role === "admin";
}

export function useContributions({ account, refreshDictionary, refreshAccount, notify }: Options) {
  const {summary} = useDictionaryContext();
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [draftVersion, setDraftVersion] = useState(0);
  const changeId = useRef(0);
  const userId = account?.user?.id;
  const hasDraft = useMemo(() => !!findDraft(userId,summary.id), [draftVersion,userId,summary.id]);
  const privateDialogAllowed = !dialog || dialog.kind === "change" ||
    (dialog.userId === userId && panelAllowed(dialog.location.mode, account));

  useEffect(() => {
    function storageChanged(event: StorageEvent) {
      if (event.key === null || event.key === draftKey(userId,summary.id) || event.key === draftKey(null,summary.id)) {
        setDraftVersion(version => version + 1);
      }
    }
    window.addEventListener("storage", storageChanged);
    return () => window.removeEventListener("storage", storageChanged);
  }, [userId,summary.id]);

  useEffect(() => {
    if (!privateDialogAllowed) setDialog(current => current === dialog ? null : current);
  }, [dialog, privateDialogAllowed]);

  const open = useCallback((operation: Operation, entry: Entry | null = null, translation: Translation | null = null, initialWord = "") => {
    setDialog({
      kind: "change",
      id: ++changeId.current,
      draft: {
        context: { operation, entry, translation, proposal: null },
        values: operation === "create_entry" ? { word: initialWord } : {},
      },
    });
  }, []);

  function openPanel(mode: PanelMode) {
    if (userId && panelAllowed(mode, account)) setDialog({ kind: "panel", location: { mode, offset: 0 }, userId });
  }

  function restoreDraft() {
    const restored = findDraft(userId,summary.id);
    if (!restored) {
      setDraftVersion(version => version + 1);
      return;
    }
    setDialog({ kind: "change", id: ++changeId.current, draft: restored.draft, restoredKey: restored.key });
    notify("Borrador restaurado. Revisa los datos antes de enviarlo.");
  }

  function navigate(next: DialogState | null) {
    setDialog(current => current === dialog ? next : current);
  }

  function editProposal(context: ChangeContext) {
    navigate({ kind: "change", id: ++changeId.current, draft: { context, values: {} } });
  }

  async function refresh(synchronize: boolean) {
    try {
      if (synchronize) await refreshDictionary();
    } finally {
      await refreshAccount();
    }
  }

  function refreshAfterMutation(synchronize: boolean) {
    void refresh(synchronize).catch(error => notify(errorMessage(error)));
  }

  let dialogs = null;
  if (dialog?.kind === "change") {
    dialogs = (
      <ContributionDialog key={dialog.id} initial={dialog.draft} restoredKey={dialog.restoredKey} account={account}
        notify={notify} onDismiss={() => navigate(null)}
        onDraftChange={() => setDraftVersion(version => version + 1)}
        onSubmitted={() => {
          navigate(null);
          refreshAfterMutation(true);
        }} />
    );
  } else if (dialog?.kind === "panel" && privateDialogAllowed) {
    dialogs = (
      <ProposalPanel location={dialog.location} onDismiss={() => navigate(null)}
        onNavigate={offset => navigate({ ...dialog, location: { ...dialog.location, offset } })}
        onReview={id => navigate({ ...dialog, kind: "review", id })}
        notify={notify} />
    );
  } else if (dialog?.kind === "review" && privateDialogAllowed && account) {
    const back = () => navigate({ kind: "panel", location: dialog.location, userId: dialog.userId });
    dialogs = (
      <ProposalReviewDialog key={dialog.id} id={dialog.id} account={account} onBack={back} onEdit={editProposal}
        onReviewed={(message, synchronize) => {
          notify(message);
          back();
          refreshAfterMutation(synchronize);
        }} />
    );
  }

  return { open, openPanel, restoreDraft, hasDraft, dialogs };
}
