/**
 * Baseline security response headers for the JSON API (security audit F8, 2026-12-05).
 * Exports: securityHeaders.
 *
 * The API returns JSON, uploads and a few downloads, never pages meant to be framed or sniffed:
 *  - nosniff: a user-uploaded file served from /uploads can never be reinterpreted as script/HTML by the browser;
 *  - X-Frame-Options DENY + CSP frame-ancestors 'none': no API response can be clickjacked inside another site
 *    (only that CSP directive: a stricter default-src would break the Swagger UI and in-browser PDF viewing);
 *  - Referrer-Policy no-referrer: signed/secret URLs in a response are never leaked onward;
 *  - HSTS: browsers stay on https for the API host (the host is https-only in production).
 * Deliberately NOT set: Cross-Origin-Resource-Policy, because the site embeds /uploads images from another origin.
 */
import { Request, Response, NextFunction } from 'express';

export function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "frame-ancestors 'none'");
  res.setHeader('Strict-Transport-Security', 'max-age=15552000');
  next();
}
