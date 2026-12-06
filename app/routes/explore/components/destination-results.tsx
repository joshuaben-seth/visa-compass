import { Link } from 'react-router';
import type { PathwayCard } from '@shared/types.ts';
import { CountryPrint } from '@/components/pathway-card.tsx';
import { Icon } from '@/components/icon.tsx';

export function DestinationResults({ pathways }: { pathways: PathwayCard[] }) {
  const groups = new Map<string, PathwayCard[]>();
  for (const pathway of pathways) {
    const group = groups.get(pathway.country_code);
    if (group) group.push(pathway);
    else groups.set(pathway.country_code, [pathway]);
  }

  return (
    <div id="results" className="destination-results">
      {Array.from(groups, ([code, routes]) => {
        const first = routes[0];
        const sharedSummary =
          routes.length > 1 && routes.every((route) => route.summary === first.summary)
            ? first.summary
            : '';
        const hasPrint = first.image_id || ['AU', 'GB', 'CA', 'DE'].includes(code);
        return (
          <section
            className={'destination-group' + (routes.length > 1 ? ' many-routes' : '')}
            key={code}
            aria-labelledby={'destination-' + code}
          >
            <div className="destination-cover">
              <h2 id={'destination-' + code}>
                <img
                  className="destination-flag"
                  src={'/flags/' + code.toLowerCase() + '.svg'}
                  width="32"
                  height="32"
                  alt=""
                />
                {first.country}
              </h2>
              {hasPrint && (
                <CountryPrint pathway={first} className="destination-print" lazy />
              )}
            </div>
            <div>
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
