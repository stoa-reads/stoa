// Input checks for the API. Each returns a cleaned value or throws a ValidationError (a 400).

export class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ValidationError';
  }
}

export class HttpError extends Error {
  /** `code` is optional: a word the app can act on, such as 'sign-in' (sent as { error, code }). */
  constructor(status, message, code = null) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function text(value, field, { max = 200, required = false } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) throw new ValidationError(`${field} is required`);
    return null;
  }
  if (typeof value !== 'string') throw new ValidationError(`${field} must be text`);
  const v = value.trim();
  if (!v && required) throw new ValidationError(`${field} is required`);
  if (v.length > max) throw new ValidationError(`${field} must be ${max} characters or fewer`);
  return v || null;
}

export function email(value) {
  const v = text(value, 'Email', { max: 254 });
  if (v === null) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw new ValidationError('That email address does not look right');
  return v.toLowerCase();
}

export function timezone(value) {
  const v = text(value, 'Time zone', { max: 64, required: true });
  try {
    new Intl.DateTimeFormat('en', { timeZone: v });
  } catch {
    throw new ValidationError('Unknown time zone');
  }
  return v;
}

const PHOTO = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/;

/** A profile photo as a small data: URL (the browser resizes it before upload). */
export function photo(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !PHOTO.test(value)) throw new ValidationError('Photo must be a JPEG, PNG or WebP image');
  if (value.length > 200_000) throw new ValidationError('Photo is too large');
  return value;
}

/** Up to 8 short topics, as a list. */
export function topics(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new ValidationError('Topics must be a list');
  const out = [];
  for (const t of value) {
    const v = text(t, 'Topic', { max: 40 });
    if (v && !out.includes(v)) out.push(v);
  }
  if (out.length > 8) throw new ValidationError('Pick up to 8 topics');
  return out;
}

export async function readJson(request) {
  const type = request.headers.get('content-type') || '';
  // Requiring JSON also keeps other sites' plain HTML forms from posting here.
  if (!type.startsWith('application/json')) throw new HttpError(415, 'Send JSON');
  try {
    const body = await request.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body;
  } catch {
    throw new ValidationError('The request body is not valid JSON');
  }
}
