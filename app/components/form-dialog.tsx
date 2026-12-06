import { useId, useState, type ComponentProps, type ReactNode } from 'react';
import { Button, JsonForm, Modal } from './ui.tsx';

type FormOptions = Pick<
  ComponentProps<typeof JsonForm>,
  'action' | 'method' | 'transform'
>;
export function FormDialog({
  title,
  children,
  submitLabel,
  onClose,
  danger = false,
  ...options
}: FormOptions & {
  title: string;
  children: ReactNode;
  submitLabel: string;
  onClose: () => void;
  danger?: boolean;
}) {
  const id = useId();
  const [pending, setPending] = useState(false);
  return (
    <Modal
      title={title}
      onClose={onClose}
      actions={
        <Button
          form={id}
          type="submit"
          disabled={pending}
          aria-busy={pending}
          className={danger ? 'button button-danger' : 'button'}
        >
          {submitLabel}
        </Button>
      }
    >
      <JsonForm id={id} {...options} onPending={setPending} onSuccess={onClose}>
        {children}
      </JsonForm>
    </Modal>
  );
}
