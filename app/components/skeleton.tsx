import type { CSSProperties, ReactNode } from 'react';

export type SkeletonVariant =
  | 'lines'
  | 'rows'
  | 'cards'
  | 'table'
  | 'fields'
  | 'stats'
  | 'chart'
  | 'document'
  | 'image'
  | 'profile'
  | 'checklist';

type BlockShape = 'line' | 'short' | 'title' | 'field' | 'media' | 'avatar';

export function SkeletonBlock({
  shape = 'line',
  width,
}: {
  shape?: BlockShape;
  width?: string;
}) {
  return (
    <span
      className={'sk-block sk-' + shape}
      style={width ? ({ width } satisfies CSSProperties) : undefined}
      aria-hidden="true"
    />
  );
}

export function SkeletonTableRows({
  count = 4,
  columns = 4,
}: {
  count?: number;
  columns?: number;
}) {
  return (
    <>
      {Array.from({ length: count }, (_, row) => (
        <tr key={row} aria-hidden="true">
          {Array.from({ length: columns }, (_, column) => (
            <td key={column}>
              <SkeletonBlock shape={column ? 'short' : 'line'} />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

/** One announced status, with decorative placeholders hidden from assistive technology. */
export function Skeleton({
  label = 'Loading content',
  variant = 'lines',
  count = 3,
  columns = 4,
  inline = false,
  compact = false,
}: {
  label?: string;
  inline?: boolean;
  compact?: boolean;
  variant?: SkeletonVariant;
  count?: number;
  columns?: number;
}) {
  const Container = inline ? 'span' : 'div';
  const items = Array.from({ length: count }, (_, index) => index);
  let content: ReactNode;
  if (variant === 'document' || variant === 'image') {
    content = <span className={'sk-block sk-' + variant} />;
  } else if (variant === 'table') {
    content = (
      <div className="member-table-wrap">
        <table className="member-table" aria-hidden="true">
          <tbody>
            <SkeletonTableRows count={count} columns={columns} />
          </tbody>
        </table>
      </div>
    );
  } else if (variant === 'profile') {
    content = (
      <div className="profile-cover" aria-hidden="true">
        <SkeletonBlock shape="avatar" />
        <div className="profile-heading sk-stack">
          <SkeletonBlock shape="title" />
          <SkeletonBlock />
          <SkeletonBlock shape="short" />
        </div>
      </div>
    );
  } else if (variant === 'chart') {
    content = (
      <div className="sk-chart" aria-hidden="true">
        {[35, 65, 45, 80, 55, 95, 70].map((height, index) => (
          <span key={index} className="sk-block" style={{ height: height + '%' }} />
        ))}
      </div>
    );
  } else if (variant === 'stats') {
    content = (
      <div className="stat-cards" aria-hidden="true">
        {items.map((item) => (
          <div key={item} className="sk-stack">
            <SkeletonBlock shape="short" />
            <SkeletonBlock shape="title" />
          </div>
        ))}
      </div>
    );
  } else if (variant === 'cards') {
    content = (
      <div className="entries" aria-hidden="true">
        {items.map((item) => (
          <div
            key={item}
            className={'entry sk-card sk-stack' + (compact ? ' sk-card-compact' : '')}
          >
            <SkeletonBlock shape="short" />
            <SkeletonBlock shape="media" />
            <SkeletonBlock shape="title" />
            <SkeletonBlock />
            <SkeletonBlock />
            <SkeletonBlock shape="short" />
          </div>
        ))}
      </div>
    );
  } else if (variant === 'fields') {
    content = (
      <div className="sk-stack" aria-hidden="true">
        {items.map((item) => (
          <div className="field sk-stack" key={item}>
            <SkeletonBlock shape="short" />
            <SkeletonBlock shape="field" />
          </div>
        ))}
      </div>
    );
  } else if (variant === 'rows' || variant === 'checklist') {
    content = (
      <ul
        className={variant === 'checklist' ? 'checklist' : 'files'}
        aria-hidden="true"
      >
        {items.map((item) => (
          <li key={item} className="sk-row">
            <div className="sk-stack">
              <SkeletonBlock />
              <SkeletonBlock shape="short" />
            </div>
            <SkeletonBlock shape="short" />
          </li>
        ))}
      </ul>
    );
  } else {
    content = (
      <div className="sk-stack" aria-hidden="true">
        {items.map((item) => (
          <SkeletonBlock key={item} shape={item === count - 1 ? 'short' : 'line'} />
        ))}
      </div>
    );
  }
  return (
    <Container
      className={'sk-status sk-content-' + variant}
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label={label}
    >
      <span className="sk-label">{label}</span>
      {content}
    </Container>
  );
}
