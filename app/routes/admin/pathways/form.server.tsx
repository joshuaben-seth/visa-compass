import {
  createPathway,
  getAdminPathway,
  updatePathway,
} from '@/routes/api/pathways/functions/index.ts';
import { apiRequest, memberResource } from '@/routes/api/shared/resource.ts';
import {
  data,
  redirect,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from 'react-router';

export async function loader(args: LoaderFunctionArgs) {
  return args.params.pathwayId
    ? memberResource(
        args,
        '/api/admin/pathways/' + args.params.pathwayId,
        getAdminPathway,
      )
    : {};
}

export async function action(args: ActionFunctionArgs) {
  const form = await args.request.formData();
  const payload = Object.fromEntries(form) as any;
  payload.requirements = JSON.parse(String(form.get('requirements') || '[]'));
  payload.passport_countries = form.getAll('passport_countries');
  payload.published = form.get('published') === 'on';
  payload.revision = Number(form.get('revision'));
  payload.facts = {};
  for (const [key, value] of form)
    if (key.startsWith('fact-') && value !== '') {
      const type = String(form.get('type-' + key.slice(5)));
      payload.facts[key.slice(5)] = ['integer', 'decimal', 'money'].includes(type)
        ? Number(value)
        : value;
    }
  const id = args.params.pathwayId;
  const response = await apiRequest(
    args,
    '/api/admin/pathways' + (id ? '/' + id : ''),
    id ? updatePathway : createPathway,
    id ? 'PUT' : 'POST',
    payload,
  );
  const result = (await response.json()) as any;
  return response.ok
    ? redirect('/admin/pathways')
    : data(result, { status: response.status });
}
