import type { ComponentChildren } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";

interface ModalProps {
  id: string;
  title: string;
  onDismiss: () => void;
  busy?: boolean;
  children: ComponentChildren;
}

export function Modal({ id, title, onDismiss, busy, children }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = id.replace("-dialog", "-title");
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);

  return (
    <dialog id={id} ref={ref} aria-labelledby={titleId} onCancel={event => {
      event.preventDefault();
      if (!busy) onDismiss();
    }}>
      <h2 id={titleId}>{title}</h2>
      {children}
    </dialog>
  );
}
