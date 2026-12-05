import {
  Children,
  isValidElement,
  useId,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Button } from './ui.tsx';

type TabProps = { label: string; children: ReactNode };
export function Tab({ children }: TabProps) {
  return <>{children}</>;
}

export function Tabs({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  const [active, setActive] = useState(0);
  const buttons = useRef<HTMLDivElement>(null);
  const tabs = Children.toArray(children).filter(
    (child): child is ReactElement<TabProps> => isValidElement<TabProps>(child),
  );
  return (
    <div className="vc-tabs">
      <div className="section-tabs" ref={buttons} role="tablist" aria-label={label}>
        {tabs.map((tab, index) => (
          <Button
            key={tab.key}
            className="section-tab"
            role="tab"
            id={id + '-tab-' + index}
            aria-controls={id + '-panel-' + index}
            aria-selected={active === index}
            tabIndex={active === index ? 0 : -1}
            onClick={() => setActive(index)}
            onKeyDown={(event) => {
              const next = (
                {
                  ArrowLeft: (index + tabs.length - 1) % tabs.length,
                  ArrowRight: (index + 1) % tabs.length,
                  Home: 0,
                  End: tabs.length - 1,
                } as Record<string, number>
              )[event.key];
              if (next === undefined) return;
              event.preventDefault();
              setActive(next);
              buttons.current
                ?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
                [next]?.focus();
            }}
          >
            {tab.props.label}
          </Button>
        ))}
      </div>
      {tabs.map((tab, index) => (
        <section
          key={tab.key}
          className="panel"
          role="tabpanel"
          id={id + '-panel-' + index}
          aria-labelledby={id + '-tab-' + index}
          hidden={active !== index}
          onInvalidCapture={(event) => {
            if (active === index) return;
            event.preventDefault();
            setActive(index);
            const input = event.target as HTMLInputElement;
            requestAnimationFrame(() => input.focus());
          }}
        >
          {tab.props.children}
        </section>
      ))}
    </div>
  );
}
