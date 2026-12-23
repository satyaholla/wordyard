import { useEffect, useRef, type ReactNode } from "react";
import { describeSettings, type Settings } from "../shared/settings";

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }}
      onPointerDown={(e) => e.target === ref.current && onClose()}>
      <div className="dialog-body">
        <header>
          <h2>{title}</h2>
          <button className="quiet" onClick={onClose}>Close</button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

export function SettingsList({ settings }: { settings: Settings }) {
  return (
    <dl className="settings">
      {describeSettings(settings).map(({ label, text }) => (
        <div key={label}><dt>{label}</dt><dd>{text}</dd></div>
      ))}
    </dl>
  );
}

export const ErrorText = ({ children }: { children: string | null }) => (children ? <p className="error" role="alert">{children}</p> : null);
