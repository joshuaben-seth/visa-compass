export class HttpError extends Error {
  status: number;
  declare details?: Record<string, unknown>;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function requireValue<Value>(
  value: Value | null | undefined,
  message: string,
  status = 500,
): Value {
  if (value === null || value === undefined) throw new HttpError(status, message);
  return value;
}
