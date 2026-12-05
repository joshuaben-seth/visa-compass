import { z } from 'zod';
import { body, HttpError } from './http.ts';

export const emailAddress = z.string().trim().email().toLowerCase();
export const countryCode = z.string().regex(/^[A-Z]{2}$/);
export const pathwayId = z.string().regex(/^[a-z0-9-]{3,70}$/);
export const uuid = z.uuid();
export const pageNumber = z.coerce.number().int().min(1).max(1_000_000).default(1);
export const nonEmptyText = (maximum: number) => z.string().trim().min(1).max(maximum);
export const optionalText = (maximum: number) =>
  z.string().trim().max(maximum).default('');

export function validate<Schema extends z.ZodType>(
  schema: Schema,
  value: unknown,
  status = 400,
): z.output<Schema> {
  const result = schema.safeParse(value);
  if (!result.success) {
    const issues = result.error.issues.map((issue) => ({
      field: issue.path.map(String).join('.'),
      message: issue.message,
    }));
    const error = new HttpError(
      status,
      issues[0]?.message ?? 'Invalid request payload.',
    );
    error.details = { issues };
    throw error;
  }
  return result.data;
}

export async function payload<Schema extends z.ZodType>(
  request: Request,
  schema: Schema,
  maximum?: number,
): Promise<z.output<Schema>> {
  return validate(schema, await body(request, maximum));
}
