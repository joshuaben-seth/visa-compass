/** A diagnostic safe to display to staff. Never pass provider response bodies here. */
export class CatalogueError extends Error {
  constructor(
    message: string,
    readonly retryable = false,
  ) {
    super(message);
  }

  static response(status: number, authenticated = false) {
    if (authenticated && status === 401)
      return new CatalogueError(
        'Provider rejected the API key (HTTP 401). Check that the key is valid.',
      );
    if (authenticated && status === 403)
      return new CatalogueError(
        'Provider denied access (HTTP 403). Check API key permissions and catalogue access.',
      );
    if (status === 429)
      return new CatalogueError('Provider rate limit reached (HTTP 429).', true);
    return new CatalogueError('Provider returned HTTP ' + status + '.', status >= 500);
  }
}
