import { useEffect, useRef, useState } from "react";

const EVENT_NAME = "lechona:confirm";

export function requestConfirm(options) {
  return new Promise((resolve) => {
    window.dispatchEvent(new CustomEvent(EVENT_NAME, {
      detail: { ...options, resolve },
    }));
  });
}

export default function ConfirmDialog() {
  const [dialog, setDialog] = useState(null);
  const cancelRef = useRef(null);

  useEffect(() => {
    const open = (event) => setDialog(event.detail);
    window.addEventListener(EVENT_NAME, open);
    return () => window.removeEventListener(EVENT_NAME, open);
  }, []);

  useEffect(() => {
    if (!dialog) return undefined;
    cancelRef.current?.focus();
    const onKeyDown = (event) => {
      if (event.key === "Escape") finish(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dialog]);

  const finish = (answer) => {
    if (!dialog) return;
    dialog.resolve(answer);
    setDialog(null);
  };

  if (!dialog) return null;
  return <div className="confirm-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && finish(false)}>
    <section className="confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-description">
      <div className="confirm-icon" aria-hidden="true">!</div>
      <div className="confirm-copy">
        <span className="eyebrow">CONFIRMACIÓN REQUERIDA</span>
        <h2 id="confirm-title">{dialog.title || "¿Estás seguro?"}</h2>
        <p id="confirm-description">{dialog.message || "Esta acción no se puede deshacer."}</p>
        {dialog.detail && <small>{dialog.detail}</small>}
      </div>
      <div className="confirm-actions">
        <button ref={cancelRef} type="button" onClick={() => finish(false)}>Cancelar</button>
        <button type="button" className="confirm-danger" onClick={() => finish(true)}>{dialog.confirmText || "Sí, eliminar"}</button>
      </div>
    </section>
  </div>;
}
