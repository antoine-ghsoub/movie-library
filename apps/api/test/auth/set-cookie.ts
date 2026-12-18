// Reads the Set-Cookie header of a supertest response, for assertions on cookie attributes.
import type { Response } from 'supertest';

export interface SetCookie {
  name: string;
  value: string;
  /** Attribute names lower-cased (`httponly`, `samesite`...); flags map to `true`. */
  attributes: Record<string, string | true>;
}

function parse(header: string): SetCookie {
  const [pair = '', ...rest] = header.split(';').map((part) => part.trim());
  const separator = pair.indexOf('=');
  const attributes: Record<string, string | true> = {};
  for (const attribute of rest) {
    const equals = attribute.indexOf('=');
    if (equals === -1) {
      attributes[attribute.toLowerCase()] = true;
    } else {
      attributes[attribute.slice(0, equals).toLowerCase()] = attribute.slice(equals + 1);
    }
  }
  return { name: pair.slice(0, separator), value: pair.slice(separator + 1), attributes };
}

/** The one cookie the response sets; fails the test when there is not exactly one. */
export function setCookieOf(response: Response): SetCookie {
  const raw = response.headers['set-cookie'] as unknown;
  const headers = Array.isArray(raw) ? (raw as string[]) : [];
  if (headers.length !== 1) {
    throw new Error(`Expected one Set-Cookie header, got ${headers.length}`);
  }
  return parse(headers[0] as string);
}
