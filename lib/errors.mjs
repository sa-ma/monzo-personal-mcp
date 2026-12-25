export class ConfigurationError extends Error {
  constructor(field, message) {
    super(message);
    this.name = 'ConfigurationError';
    this.field = field;
  }
}

export class CursorError extends Error {
  constructor() {
    super('Invalid transaction cursor');
    this.name = 'CursorError';
    this.status = 400;
  }
}

export function logError(operation, error) {
  const name = typeof error?.name === 'string' && /^[A-Za-z][A-Za-z0-9]{0,63}$/.test(error.name) ? error.name : 'Error';
  const status = Number.isInteger(error?.status) && error.status >= 400 && error.status <= 599 ? error.status : 500;
  const field = error instanceof ConfigurationError && /^[A-Z_]+$/.test(error.field) ? error.field : undefined;
  console.error(JSON.stringify({ operation, name, status, ...(field ? { field } : {}) }));
}

export function toolErrorMessage(error) {
  if (error instanceof CursorError) return 'The transaction cursor is invalid or expired. Restart with the original account and date range.';
  switch (error?.status) {
    case 400:
      return 'Monzo rejected the request. Check the account, transaction ID or date range before trying again.';
    case 401:
    case 403:
      return 'Monzo approval is required. Reconnect the MCP server and retry immediately.';
    case 404:
      return 'Monzo could not find the requested account or transaction. Check the ID.';
    case 429:
      return Number.isFinite(error.retryAfter) ? `Monzo is rate limiting requests. Wait at least ${error.retryAfter} seconds before retrying.` : 'Monzo is rate limiting requests. Wait before retrying.';
    default:
      if (error?.status >= 500 || error?.name === 'TimeoutError' || error?.name === 'TypeError') return 'Monzo is temporarily unavailable. Retry later.';
      return 'The Monzo request could not be completed. Check the input and server diagnostics before retrying.';
  }
}
