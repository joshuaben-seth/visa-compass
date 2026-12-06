import { LoadingImage } from './loading-image.tsx';
import type { PathwayCard } from '@shared/types.ts';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { countryName } from './countries.ts';
import { Icon } from './icon.tsx';

export function CountryPrint({
  pathway,
  className,
  lazy = false,
}: {
  pathway: Pick<PathwayCard, 'country_code'> & Partial<Pick<PathwayCard, 'image_id'>>;
  className: string;
  lazy?: boolean;
}) {
  const illustrated = ['CA', 'GB', 'DE', 'AU'].includes(pathway.country_code);
  const fallback = !pathway.image_id && !illustrated;
  const source = pathway.image_id
    ? '/pathway-images/' + encodeURIComponent(pathway.image_id) + '.jpg'
    : illustrated
      ? '/prints/' + pathway.country_code.toLowerCase() + '.webp'
      : '/guide-mark.svg';
  return (
    <LoadingImage
      key={source}
      thumbnail
      label="Loading pathway image"
      className={'country-print ' + className + (fallback ? ' print-fallback' : '')}
      src={source}
      width="768"
      height="512"
      alt=""
      loading={lazy ? 'lazy' : undefined}
      onError={(event) => {
        event.currentTarget.hidden = true;
      }}
    />
  );
}

export function PathwayCardView({
  pathway,
  to = '/pathway/' + pathway.id,
  compact = false,
  action = 'View pathway',
  children,
}: {
  pathway: Pick<PathwayCard, 'country' | 'country_code' | 'category' | 'title'> &
    Partial<Pick<PathwayCard, 'id' | 'summary' | 'image_id'>>;
  to?: string;
  compact?: boolean;
  action?: string;
  children?: ReactNode;
}) {
  return (
    <article className={'entry' + (compact ? ' entry-compact' : '')}>
      <Link className="entry-link" to={to}>
        <div className="entry-heading">
          <p className="country-name" title={pathway.country}>
            {countryName(pathway.country_code)}
          </p>
          <span className="category">{pathway.category}</span>
        </div>
        <CountryPrint pathway={pathway} className="entry-print" lazy />
        <h3>{pathway.title}</h3>
        {children ?? <p className="muted">{pathway.summary}</p>}
        <span className="entry-action">
          {action}
          <Icon name="next" />
        </span>
      </Link>
    </article>
  );
}
