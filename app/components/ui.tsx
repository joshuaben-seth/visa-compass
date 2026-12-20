import countries from '@shared/countries.json';
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import {
  Form as RouterForm,
  Link,
  useFetcher,
  useLocation,
  useNavigation,
  useResolvedPath,
} from 'react-router';
import { Skeleton } from './skeleton.tsx';
import { Icon } from './icon.tsx';

const FormPendingContext = createContext(false);

export function Button({
  type = 'button',
  className = 'button',
  ...props
}: React.ComponentPropsWithRef<'button'>) {
  const pending = useContext(FormPendingContext);
  return (
    <button
      type={type}
      className={className}
      aria-busy={(type === 'submit' && pending) || undefined}
      {...props}
    />
  );
}

const FieldContext = createContext<{ id: string; label: string; hint?: string } | null>(
  null,
);

export function Field({
  label,
  children,
  hint,
  className = '',
}: {
  label: string;
  children: ReactNode;
  hint?: string;
  className?: string;
}) {
  const id = useId();
  return (
    <div className={'field ' + className} role="group" aria-labelledby={id + '-label'}>
      <label id={id + '-label'} htmlFor={id}>
        {label}
      </label>
      <FieldContext.Provider
        value={{ id, label: id + '-label', hint: hint ? id + '-hint' : undefined }}
      >
        {children}
      </FieldContext.Provider>
      {hint && <small id={id + '-hint'}>{hint}</small>}
    </div>
  );
}

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  const field = useContext(FieldContext);
  return <input id={field?.id} aria-describedby={field?.hint} {...props} />;
}

export function SearchInput({
  value,
  onChange,
  ...props
}: Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'type' | 'value' | 'defaultValue' | 'onChange'
> & {
  value: string;
  onChange: (value: string) => void;
}) {
  const field = useContext(FieldContext);
  const input = useRef<HTMLInputElement>(null);
  return (
    <span className="search-input">
      <input
        id={field?.id}
        aria-describedby={field?.hint}
        {...props}
        ref={input}
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {value && (
        <Button
          className="icon-button search-clear"
          aria-label="Clear search"
          disabled={props.disabled || props.readOnly}
          onClick={() => {
            onChange('');
            input.current?.focus({ preventScroll: true });
          }}
        >
          <Icon name="close" />
        </Button>
      )}
    </span>
  );
}

export function TextArea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const field = useContext(FieldContext);
  return <textarea id={field?.id} aria-describedby={field?.hint} {...props} />;
}

export function Panel({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return <section className={'panel ' + className}>{children}</section>;
}

export function PageHead({
  title,
  description,
}: {
  title: string;
  description?: string;
}) {
  return (
    <header className="page-head">
      <h1>{title}</h1>
      {description && <p className="muted">{description}</p>}
    </header>
  );
}

export function ErrorMessage({ message }: { message?: string }) {
  return message ? (
    <p role="alert" className="error">
      {message}
    </p>
  ) : null;
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <Panel>
      <p>{children}</p>
    </Panel>
  );
}

export function SignInRequired({
  action = 'access your workspace',
}: {
  action?: string;
}) {
  return (
    <Panel>
      <p>Sign in to {action}.</p>
      <div className="actions">
        <Link className="button" to="/sign-in">
          Sign in
        </Link>
      </div>
    </Panel>
  );
}

export function Checkbox({
  label,
  className = 'row',
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label?: ReactNode }) {
  return (
    <label className={className}>
      <span className="checkbox">
        <input type="checkbox" {...props} />
        <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
          <path d="m5 12 4 4L19 6" fill="none" stroke="currentColor" strokeWidth="2" />
        </svg>
      </span>
      {label}
    </label>
  );
}

export type Choice = readonly [string, string];

export function Select({
  name,
  options,
  value,
  defaultValue = '',
  onChange,
  multiple = false,
  searchable = false,
  placeholder = 'Choose an option',
}: {
  name: string;
  options: readonly Choice[];
  value?: string | string[];
  defaultValue?: string | string[];
  onChange?: (value: any) => void;
  multiple?: boolean;
  searchable?: boolean;
  placeholder?: string;
}) {
  const field = useContext(FieldContext);
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<string[]>(
    Array.isArray(defaultValue) ? defaultValue : [defaultValue],
  );
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const values =
    value === undefined ? selected : Array.isArray(value) ? value : [value];
  const dialog = searchable || multiple;
  const matchingOptions = options.filter(([, label]) =>
    label.toLocaleLowerCase().includes(search.toLocaleLowerCase()),
  );
  useEffect(() => {
    if (!open) return;
    const button = trigger.current;
    const node = popup.current;
    if (!button || !node) return;
    const viewport = window.visualViewport;
    const touchLayout = window.matchMedia('(max-width: 767px), (pointer: coarse)');
    const position = () => {
      const compact = searchable && touchLayout.matches;
      const gutter = 12;
      const visibleWidth = viewport?.width ?? window.innerWidth;
      const visibleHeight = viewport?.height ?? window.innerHeight;
      const leftEdge = (viewport?.offsetLeft ?? 0) + gutter;
      const topEdge = (viewport?.offsetTop ?? 0) + gutter;
      const availableWidth = Math.max(0, visibleWidth - gutter * 2);
      const availableHeight = Math.max(0, visibleHeight - gutter * 2);
      const rect = button.getBoundingClientRect();
      const width = compact
        ? availableWidth
        : Math.min(Math.max(280, rect.width), availableWidth);
      const height = Math.min(compact ? 420 : 320, availableHeight);
      const left = compact
        ? leftEdge
        : Math.max(leftEdge, Math.min(rect.left, leftEdge + availableWidth - width));
      const top = compact
        ? topEdge
        : Math.max(
            topEdge,
            Math.min(rect.bottom + 4, topEdge + availableHeight - height),
          );
      node.style.left = left + 'px';
      node.style.top = top + 'px';
      node.style.width = width + 'px';
      node.style.maxHeight = height + 'px';
    };

    position();
    node.showPopover();
    // On touch screens, show the choices before the browser opens the keyboard.
    if (searchable && !touchLayout.matches)
      node.querySelector('input')?.focus({ preventScroll: true });

    viewport?.addEventListener('resize', position);
    viewport?.addEventListener('scroll', position);
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position);
    return () => {
      viewport?.removeEventListener('resize', position);
      viewport?.removeEventListener('scroll', position);
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position);
    };
  }, [open, searchable]);

  const close = () => {
    popup.current?.hidePopover();
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  };
  const choose = (key: string) => {
    const next = multiple
      ? values.includes(key)
        ? values.filter((v) => v !== key)
        : [...values, key]
      : [key];
    setSelected(next);
    onChange?.(multiple ? next : key);
    if (!multiple) close();
  };
  const labels = options
    .filter(([key]) => values.includes(key))
    .map(([, label]) => label);
  return (
    <div className="vc-picker">
      {values.filter(Boolean).map((value) => (
        <input key={value} type="hidden" name={name} value={value} />
      ))}
      <Button
        ref={trigger}
        id={field?.id}
        aria-labelledby={field?.label}
        className="select-trigger"
        aria-haspopup={dialog ? 'dialog' : 'listbox'}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <span className="select-value">
          {labels.length ? labels.join(', ') : placeholder}
        </span>
        <Icon name="down" />
      </Button>
      <div
        id={id}
        ref={popup}
        className="picker-popup country-menu"
        popover="auto"
        onToggle={(event) => {
          if (event.newState === 'closed') setOpen(false);
        }}
        role={dialog ? 'dialog' : 'listbox'}
        aria-labelledby={field?.label}
        aria-label={field ? undefined : name}
      >
        {searchable && (
          <SearchInput
            aria-label={'Search ' + name}
            placeholder="Search"
            value={search}
            onChange={setSearch}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing)
                event.preventDefault();
            }}
          />
        )}
        <div
          className="country-options"
          role={searchable && !multiple ? 'listbox' : undefined}
          aria-label={searchable && !multiple ? 'Search results' : undefined}
        >
          {matchingOptions.map(([key, label]) =>
            multiple ? (
              <Checkbox
                key={key}
                className="country-option"
                label={label}
                checked={values.includes(key)}
                onChange={() => choose(key)}
              />
            ) : (
              <Button
                key={key}
                className="country-option"
                role="option"
                aria-selected={values.includes(key)}
                onClick={() => choose(key)}
              >
                {label}
              </Button>
            ),
          )}
        </div>
        {!matchingOptions.length && searchable && (
          <p role="status">No matching options.</p>
        )}
        {multiple && <Button onClick={close}>Done</Button>}
      </div>
    </div>
  );
}

export function flag(code: string) {
  return /^[A-Z]{2}$/.test(code)
    ? String.fromCodePoint(...[...code].map((c) => 127397 + c.charCodeAt(0)))
    : '';
}

export function countryName(code: string) {
  const country = countries.find((c) => c.code === code || c.name === code);
  return country ? flag(country.code) + ' ' + country.name : code;
}

export function CountryPicker(
  props: Omit<Parameters<typeof Select>[0], 'options' | 'searchable'> & {
    codes?: string[];
    leadingOptions?: readonly Choice[];
  },
) {
  return (
    <Select
      {...props}
      searchable
      options={[
        ...(props.leadingOptions ?? []),
        ...countries
          .filter((c) => !props.codes || props.codes.includes(c.code))
          .map((c): Choice => [c.code, flag(c.code) + ' ' + c.name]),
      ]}
    />
  );
}

export function RadioChoice({
  label,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode }) {
  return (
    <label className="quiz-choice">
      <input type="radio" {...props} />
      <span>{label}</span>
    </label>
  );
}

export function FileField({
  name = 'document',
  label = 'File',
  required = true,
  accept = 'application/pdf,image/png,image/jpeg',
  onChange,
}: {
  name?: string;
  label?: string;
  required?: boolean;
  accept?: string;
  onChange?: React.ChangeEventHandler<HTMLInputElement>;
}) {
  const [filename, setFilename] = useState('No file selected');
  return (
    <Field label={label}>
      <span className="file-field">
        <Input
          name={name}
          type="file"
          accept={accept}
          required={required}
          onChange={(event) => {
            setFilename(event.target.files?.[0]?.name || 'No file selected');
            onChange?.(event);
          }}
        />
        <span className="file-trigger">Choose file</span>
        <span className="filename">{filename}</span>
      </span>
    </Field>
  );
}

export function JsonForm<
  Result extends { error?: string; link?: string } = { error?: string; link?: string },
>({
  action,
  method = 'POST',
  children,
  transform,
  className = 'flow',
  onSuccess,
  id,
  onPending,
}: {
  action: string;
  method?: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  children: ReactNode;
  transform?: (fields: FormData) => unknown;
  className?: string;
  onSuccess?: (
    result: NonNullable<ReturnType<typeof useFetcher<Result>>['data']>,
  ) => void;
  id?: string;
  onPending?: (pending: boolean) => void;
}) {
  const fetcher = useFetcher<Result>();
  useEffect(() => onPending?.(fetcher.state !== 'idle'), [fetcher.state]);
  useEffect(() => {
    if (fetcher.data && !fetcher.data.error && fetcher.state === 'idle')
      onSuccess?.(fetcher.data);
  }, [fetcher.data, fetcher.state]);
  return (
    <fetcher.Form
      id={id}
      className={className}
      method={method.toLowerCase() as 'post'}
      action={action}
      onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        fetcher.submit(
          (transform ? transform(fields) : Object.fromEntries(fields)) as any,
          { method, action, encType: 'application/json' },
        );
      }}
    >
      <FormPendingContext.Provider value={fetcher.state !== 'idle'}>
        <fieldset
          disabled={fetcher.state !== 'idle'}
          className={'form-fields ' + (className === 'flow' ? 'flow' : '')}
        >
          {children}
        </fieldset>
      </FormPendingContext.Provider>
      {fetcher.state !== 'idle' && (
        <FormProgress
          label={method === 'DELETE' ? 'Removing, please wait' : 'Saving changes'}
        />
      )}
      <ErrorMessage message={fetcher.data?.error} />
      {fetcher.data?.link && (
        <Field label="Invitation link">
          <Input value={fetcher.data.link} readOnly />
        </Field>
      )}
    </fetcher.Form>
  );
}

export function FormProgress({ label = 'Saving changes' }: { label?: string }) {
  return (
    <div className="form-progress">
      <Skeleton label={label} count={1} />
    </div>
  );
}

/** Framework forms retain their inputs while only their own submission is busy. */
export function PendingForm({
  children,
  ...props
}: React.ComponentProps<typeof RouterForm>) {
  const navigation = useNavigation();
  const [submitted, setSubmitted] = useState(false);
  useEffect(() => {
    if (navigation.state === 'idle') setSubmitted(false);
  }, [navigation.state]);
  const location = useLocation();
  const resolved = useResolvedPath(props.action ?? location.pathname);
  const actionPath = navigation.formAction
    ? new URL(navigation.formAction, 'https://visacompass.app').pathname
    : '';
  const mutation = (props.method ?? 'get').toLowerCase() !== 'get';
  const pending =
    submitted &&
    mutation &&
    navigation.state !== 'idle' &&
    actionPath === resolved.pathname;
  return (
    <RouterForm
      {...props}
      aria-busy={pending}
      onSubmit={(event) => {
        props.onSubmit?.(event);
        if (!event.defaultPrevented) setSubmitted(true);
      }}
    >
      <FormPendingContext.Provider value={pending}>
        <fieldset className="form-fields" disabled={pending}>
          {children}
        </fieldset>
      </FormPendingContext.Provider>
      {pending && <FormProgress label="Submitting, please wait" />}
    </RouterForm>
  );
}

export function Modal({
  title,
  children,
  onClose,
  actions,
  size = 'medium',
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  actions?: ReactNode;
  size?: 'medium' | 'large';
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [container, setContainer] = useState<HTMLElement | null>(null);
  useEffect(() => setContainer(document.body), []);
  useEffect(() => {
    if (!container) return;
    const opener = document.activeElement;
    ref.current?.showModal();
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected)
        opener.focus({ preventScroll: true });
    };
  }, [container]);
  if (!container) return null;
  return createPortal(
    <dialog
      style={
        { '--modal-width': size === 'large' ? '48rem' : '32rem' } as React.CSSProperties
      }
      id="dialog"
      aria-labelledby="dialog-title"
      ref={ref}
      onClose={onClose}
    >
      <header className="modal-header">
        <h2 id="dialog-title" tabIndex={-1}>
          {title}
        </h2>
        <Button
          className="icon-button"
          aria-label="Close dialog"
          onClick={() => ref.current?.close()}
        >
          <Icon name="close" />
        </Button>
      </header>
      <div className="modal-content">
        <div className="modal-body flow">{children}</div>
        {actions && <footer className="modal-footer">{actions}</footer>}
      </div>
    </dialog>,
    container,
  );
}

export { DocumentLink } from './document-preview.tsx';
