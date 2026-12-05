import { countryName } from '@/components/countries.ts';
import { memberResource } from '@/routes/api/shared/resource.ts';
import { getStatistics } from '@/routes/api/statistics/functions/index.ts';
import { type LoaderFunctionArgs, useLoaderData } from 'react-router';

export async function loader(args: LoaderFunctionArgs) {
  return memberResource(args, '/api/admin/statistics', getStatistics);
}

type Day = { day: string; signups: number; saves: number };
const number = new Intl.NumberFormat();
const dayLabel = new Intl.DateTimeFormat('en', { weekday: 'short', timeZone: 'UTC' });
const dateLabel = new Intl.DateTimeFormat('en', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

function Trend({
  title,
  metric,
  days,
}: {
  title: string;
  metric: 'signups' | 'saves';
  days: Day[];
}) {
  const week = days.slice(7);
  const total = week.reduce((sum, day) => sum + day[metric], 0);
  const difference =
    total - days.slice(0, 7).reduce((sum, day) => sum + day[metric], 0);
  const change = difference
    ? number.format(Math.abs(difference)) + ' ' + (difference > 0 ? 'more' : 'fewer')
    : 'No change';
  const peak = Math.max(1, ...week.map((day) => day[metric]));
  return (
    <section className={'stat-chart ' + metric}>
      <h3>{title}</h3>
      <p>
        <strong>{number.format(total)}</strong> <span>{change} vs previous 7 days</span>
      </p>
      <ol>
        {week.map((day) => {
          const date = new Date(day.day + 'T00:00:00Z');
          const height = Math.round((54 * day[metric]) / peak);
          return (
            <li key={day.day} aria-label={dateLabel.format(date) + ', ' + day[metric]}>
              <span>{number.format(day[metric])}</span>
              <svg aria-hidden="true" width="22" height="54" viewBox="0 0 22 54">
                <rect y={54 - height} width="22" height={height} />
              </svg>
              <small>{dayLabel.format(date)}</small>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export default function Statistics() {
  const stats = useLoaderData<typeof loader>();
  if (!stats) return null;
  const week = stats.days.slice(7);
  return (
    <div className="statistics">
      <h1>User statistics</h1>
      <dl className="stat-cards">
        {[
          ['Registered users', stats.accounts],
          ['Current subscribers', stats.subscribers],
          ['Users with applications', stats.preparing],
          ['Saved applications', stats.applications],
        ].map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{number.format(Number(value))}</dd>
          </div>
        ))}
      </dl>
      <header>
        <h2>Weekly activity</h2>
        <small>
          {dateLabel.format(new Date(week[0].day))} to{' '}
          {dateLabel.format(new Date(week[6].day))} · UTC · Today so far
        </small>
      </header>
      <div className="stat-charts">
        <Trend title="New users" metric="signups" days={stats.days} />
        <Trend
          title="Applications created and still saved"
          metric="saves"
          days={stats.days}
        />
      </div>
      <section className="stat-ranking">
        <h2>Most saved pathways</h2>
        {stats.pathways.length ? (
          <table aria-label="Top five pathways by current saved applications">
            <thead>
              <tr>
                <th>Pathway</th>
                <th>Destination</th>
                <th>Applications</th>
              </tr>
            </thead>
            <tbody>
              {stats.pathways.map((pathway) => (
                <tr key={pathway.title}>
                  <th scope="row">{pathway.title}</th>
                  <td>{countryName(pathway.country)}</td>
                  <td>{number.format(pathway.saves)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p>No saved applications yet.</p>
        )}
      </section>
    </div>
  );
}

export { PageError as ErrorBoundary } from '@/components/page-error.tsx';
