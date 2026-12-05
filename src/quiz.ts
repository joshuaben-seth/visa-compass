import type { Env } from './env.ts';
import type { Member } from './types.ts';
import { body, first, HttpError, json, rate, rows, write } from './http.ts';
import { quizSteps } from './quiz-options.ts';

export async function saveQuiz(request: Request, env: Env, guest) {
  const answers = await body(request);
  const countries = answers.countries;
  if (!Array.isArray(countries) || countries.length > 250 || new Set(countries).size !== countries.length ||
      countries.some(code => typeof code !== 'string' || !/^(?:[A-Z]{2}|unsure)$/.test(code)) ||
      (countries.includes('unsure') && countries.length !== 1)) throw new HttpError(400,'Choose a listed destination.');
  for (const { key, options } of quizSteps) {
    if (options && answers[key] != null && !options.some(([id]) => id === answers[key])) {
      throw new HttpError(400,'Choose one of the listed answers.');
    }
  }
  await rate(env,'welcome-quiz:' + (request.headers.get('CF-Connecting-IP') || 'local'),120,3600000);
  const selected = countries.filter(code => code !== 'unsure');
  if (selected.length) {
    const known = await first(env.DB,'SELECT count(DISTINCT country_code) AS n FROM pathways WHERE published=1 AND archived=0 AND country_code IN (SELECT value FROM json_each(?))',JSON.stringify(selected));
    if (known.n !== selected.length) throw new HttpError(400,'Unknown destination.');
  }
  const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode('welcome-quiz:'+guest.id));
  const key = btoa(String.fromCharCode(...new Uint8Array(digest)));
  await write(env.DB,`INSERT INTO welcome_responses(browser_key,purpose,countries,timing,budget) VALUES(?,?,?,?,?)
    ON CONFLICT(browser_key) DO UPDATE SET purpose=excluded.purpose,countries=excluded.countries,timing=excluded.timing,budget=excluded.budget`,
    key,answers.purpose ?? null,JSON.stringify(countries),answers.timing ?? null,answers.budget ?? null);
  const response = json({saved:true});
  if (guest.cookie) response.headers.set('Set-Cookie',guest.cookie);
  return response;
}

export async function quizInsights(env: Env, user: Member) {
  if (user?.role !== 'admin') throw new HttpError(user ? 403 : 401,'Staff access required.');
  const totals = await Promise.all(quizSteps.map(({key,options}) => options
    ? rows(env.DB,`SELECT coalesce(${key},'skipped') AS value,count(*) AS n FROM welcome_responses GROUP BY 1 ORDER BY n DESC`)
    : rows(env.DB,`SELECT coalesce(c.name,j.value,'skipped') AS value,count(*) AS n FROM welcome_responses w
        LEFT JOIN json_each(w.countries) j ON true LEFT JOIN countries c ON c.code=j.value GROUP BY 1 ORDER BY n DESC`)));
  return json({total:(await first(env.DB,'SELECT count(*) AS n FROM welcome_responses')).n, totals});
}
