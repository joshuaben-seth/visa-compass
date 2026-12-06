import { useState } from 'react';
import { Button } from '@/components/ui.tsx';
import { Link } from 'react-router';
import type { PathwayCard } from '@shared/types.ts';
import { CountryPrint } from '@/components/pathway-card.tsx';
import { Icon } from '@/components/icon.tsx';

export function DestinationResults({ pathways }: { pathways: PathwayCard[] }) {
  const [collapsedCountries, setCollapsedCountries] = useState<Set<string>>(
    () => new Set(),
  );
  function toggleCountry(code: string) {
    setCollapsedCountries((current) => {
      const next = new Set(current);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  }

  const groups = new Map<string, PathwayCard[]>();
  for (const pathway of pathways) {
    const group = groups.get(pathway.country_code);
    if (group) group.push(pathway);
    else groups.set(pathway.country_code, [pathway]);
  }

  return (
    <div id="results" className="destination-results">
      {Array.from(groups, ([code, routes]) => {
        const expanded = !collapsedCountries.has(code);
        const panelId = 'destination-routes-' + code;
        const first = routes[0];
        const sharedSummary =
          routes.length > 1 && routes.every((route) => route.summary === first.summary)
            ? first.summary
            : '';
        const hasPrint = first.image_id || ['AU', 'GB', 'CA', 'DE'].includes(code);
        return (
          <section
            className={'destination-group' + (routes.length > 1 ? ' many-routes' : '')}
            data-collapsed={!expanded || undefined}
            key={code}
            aria-labelledby={'destination-' + code}
          >
            <div className="destination-cover">
              <h2 id={'destination-' + code}>
                <Button
                  className="destination-toggle"
                  aria-expanded={expanded}
                  aria-controls={panelId}
                  onClick={() => toggleCountry(code)}
                >
                  <img
                    className="destination-flag"
                    src={'/flags/' + code.toLowerCase() + '.svg'}
                    width="32"
                    height="32"
                    alt=""
                  />
                  <span>{first.country}</span>
                  <Icon name="down" />
                </Button>
              </h2>
              {expanded && hasPrint && (
                <CountryPrint pathway={first} className="destination-print" lazy />
              )}
            </div>
            <div id={panelId} hidden={!expanded}>
              {sharedSummary && <p className="destination-summary">{sharedSummary}</p>}
              <ul className="destination-routes">
                {routes.map((route) => (
                  <li key={route.id}>
                    <Link to={'/pathway/' + route.id} className="destination-route">
                      <span className="route-purpose">{route.category}</span>
                      <h3>{route.title}</h3>
                      <Icon name="next" />
                      {!sharedSummary && route.summary && <p>{route.summary}</p>}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        );
      })}
    </div>
  );
}
