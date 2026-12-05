import { useRef, type ReactNode } from 'react';
import { Icon } from './icon.tsx';
import { Button } from './ui.tsx';

export function SidePanel({ title, children }: { title: string; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  return (
    <div className="vc-side-panel">
      <Button
        className="panel-trigger"
        aria-haspopup="dialog"
        onClick={() => {
          dialog.current?.showModal();
          heading.current?.focus({ preventScroll: true });
        }}
      >
        <span>{title}</span>
        <Icon name="next" />
      </Button>
      <dialog ref={dialog} className="side-sheet" aria-label={title}>
        <header className="modal-header">
          <h2 ref={heading} tabIndex={-1}>
            {title}
          </h2>
          <Button
            className="icon-button"
            aria-label="Close dialog"
            onClick={() => dialog.current?.close()}
          >
            <Icon name="close" />
          </Button>
        </header>
        <div className="sheet-body">{children}</div>
      </dialog>
    </div>
  );
}
