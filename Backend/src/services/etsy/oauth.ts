/**
 * Etsy shop connection — OAuth 2.0 authorization-code flow with PKCE (S256),
 * encrypted token storage and automatic refresh.
 * Exports: ETSY_SCOPES, etsyRedirectUri, pkcePair, startEtsyConnect, completeEtsyConnect,
 * getEtsyConnection, getEtsyAccessToken, disconnectEtsy, etsyClientId, EtsyConnectionView.
 *
 * Flow: admin presses "Connect Etsy Shop" -> startEtsyConnect stores a random
 * state + encrypted code_verifier (EtsyOAuthState, 10 min) and returns the
 * etsy.com/oauth/connect URL -> Etsy redirects the browser to the public
 * callback (routes/etsyOAuthCallback.ts) -> completeEtsyConnect checks the
 * state, exchanges the code, reads the user/shop and stores the tokens
 * (utils/secretBox.ts) in the singleton EtsyConnection row.
 * Access tokens live 1 h; getEtsyAccessToken refreshes 2 min before expiry
 * (or when forced after a 401) behind a single-flight lock so parallel
 * publish jobs never refresh twice (a refresh token is single-use).
 */
import crypto from 'crypto';
import { prisma } from '../../lib/prisma';
import { BACKEND_URL } from '../../utils/env';
import { openSecret, sealSecret } from '../../utils/secretBox';
import { etsyApiKeyHeader } from '../trendIntel/sources/etsy';

export const ETSY_SCOPES = ['listings_r', 'listings_w', 'shops_r', ...(process.env.ETSY_CMO_ANALYTICS_SCOPE === 'true' ? ['transactions_r'] : [])];
const AUTHORIZE_URL = 'https://www.etsy.com/oauth/connect';
const TOKEN_URL = 'https://api.etsy.com/v3/public/oauth/token';
const API = 'https://api.etsy.com/v3/application';
const STATE_TTL_MS = 10 * 60_000;
const REFRESH_MARGIN_MS = 2 * 60_000;

/** Exact URL to register in the Etsy app (cdc-studio-bot -> Callback URLs). */
export function etsyRedirectUri(): string {
  return (process.env.ETSY_REDIRECT_URI || `${BACKEND_URL}/api/integrations/etsy/callback`).trim();
}

/** The app keystring (client_id) — ETSY_API_KEY without any ":secret" part. */
export function etsyClientId(): string {
  return (process.env.ETSY_API_KEY || '').trim().split(':')[0];
}

const b64url = (b: Buffer) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export function pkcePair(): { verifier: string; challenge: string } {
  const verifier = b64url(crypto.randomBytes(48)); // 64 chars, within RFC 7636's 43–128
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  return { verifier, challenge };
}

export async function startEtsyConnect(adminUserId: string | null): Promise<{ url: string; redirectUri: string }> {
  if (!etsyClientId()) throw new Error('ETSY_API_KEY is not set.');
  const { verifier, challenge } = pkcePair();
  const state = b64url(crypto.randomBytes(24));
  await prisma.etsyOAuthState.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - STATE_TTL_MS) } } });
  await prisma.etsyOAuthState.create({ data: { state, codeVerifierEnc: sealSecret(verifier), adminUserId } });
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: etsyClientId(),
    redirect_uri: etsyRedirectUri(),
    scope: ETSY_SCOPES.join(' '),
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });
  return { url: `${AUTHORIZE_URL}?${params}`, redirectUri: etsyRedirectUri() };
}

interface TokenResponse {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  token_type: string;
}

async function tokenRequest(body: Record<string, string>, fetchImpl: typeof fetch): Promise<TokenResponse> {
  const res = await fetchImpl(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'x-api-key': etsyApiKeyHeader() ?? '' },
    body: new URLSearchParams(body).toString(),
  });
  const json = (await res.json().catch(() => ({}))) as Partial<TokenResponse> & { error?: string; error_description?: string };
  if (!res.ok || !json.access_token || !json.refresh_token) {
    throw new Error(`Etsy token request failed (HTTP ${res.status}): ${json.error_description || json.error || 'no token in response'}`);
  }
  return json as TokenResponse;
}

async function etsyGet<T>(path: string, accessToken: string, fetchImpl: typeof fetch): Promise<T> {
  const res = await fetchImpl(`${API}${path}`, { headers: { 'x-api-key': etsyApiKeyHeader() ?? '', Authorization: `Bearer ${accessToken}` } });
  if (!res.ok) throw new Error(`Etsy GET ${path} failed (HTTP ${res.status})`);
  return (await res.json()) as T;
}

/** Callback: validates the state (one-time, 10 min), exchanges the code, stores the shop connection. */
export async function completeEtsyConnect(code: string, state: string, fetchImpl: typeof fetch = fetch): Promise<{ shopName: string | null }> {
  const row = await prisma.etsyOAuthState.findUnique({ where: { state } });
  if (row) await prisma.etsyOAuthState.delete({ where: { state } }); // one-time use
  if (!row || Date.now() - row.createdAt.getTime() > STATE_TTL_MS) throw new Error('Invalid or expired Etsy connect state. Start again from the admin page.');
  const tokens = await tokenRequest(
    { grant_type: 'authorization_code', client_id: etsyClientId(), redirect_uri: etsyRedirectUri(), code, code_verifier: openSecret(row.codeVerifierEnc) },
    fetchImpl
  );
  // Etsy access tokens are "<user_id>.<token>"; getMe confirms the user and shop.
  const me = await etsyGet<{ user_id: number; shop_id?: number }>('/users/me', tokens.access_token, fetchImpl);
  if (!me.shop_id) throw new Error('This Etsy account has no shop.');
  const shop = await etsyGet<{ shop_name?: string; currency_code?: string }>(`/shops/${me.shop_id}`, tokens.access_token, fetchImpl).catch(() => ({}) as { shop_name?: string; currency_code?: string });
  const data = {
    etsyUserId: String(me.user_id),
    shopId: String(me.shop_id),
    shopName: shop.shop_name ?? null,
    currencyCode: shop.currency_code ?? null,
    accessTokenEnc: sealSecret(tokens.access_token),
    refreshTokenEnc: sealSecret(tokens.refresh_token),
    expiresAt: new Date(Date.now() + tokens.expires_in * 1000),
    scopes: ETSY_SCOPES.join(' '),
    connectedById: row.adminUserId,
  };
  const existing = await prisma.etsyConnection.findFirst({ select: { id: true } });
  if (existing) await prisma.etsyConnection.update({ where: { id: existing.id }, data });
  else await prisma.etsyConnection.create({ data });
  return { shopName: data.shopName };
}

export interface EtsyConnectionView {
  connected: boolean;
  shopId?: string;
  shopName?: string | null;
  currencyCode?: string | null;
  expiresAt?: Date;
  autoPublishOnApprove?: boolean;
  alwaysUsePortal?: boolean;
  redirectUri: string;
  apiKeyConfigured: boolean;
}

export async function getEtsyConnection(): Promise<EtsyConnectionView> {
  const c = await prisma.etsyConnection.findFirst();
  const base = { redirectUri: etsyRedirectUri(), apiKeyConfigured: !!etsyClientId() };
  if (!c) return { connected: false, ...base };
  return { connected: true, shopId: c.shopId, shopName: c.shopName, currencyCode: c.currencyCode, expiresAt: c.expiresAt, autoPublishOnApprove: c.autoPublishOnApprove, alwaysUsePortal: c.alwaysUsePortal, ...base };
}

export async function disconnectEtsy(): Promise<void> {
  await prisma.etsyConnection.deleteMany({});
}

let refreshing: Promise<string> | null = null;

/** A valid access token + shop id; refreshes when close to expiry or when `force` (after a 401). */
export async function getEtsyAccessToken(opts: { force?: boolean; fetchImpl?: typeof fetch } = {}): Promise<{ token: string; shopId: string; currencyCode: string | null }> {
  const c = await prisma.etsyConnection.findFirst();
  if (!c) throw new Error('Etsy shop is not connected.');
  const fresh = c.expiresAt.getTime() - Date.now() > REFRESH_MARGIN_MS;
  if (fresh && !opts.force) return { token: openSecret(c.accessTokenEnc), shopId: c.shopId, currencyCode: c.currencyCode };
  // Single flight: every caller waits for the same refresh.
  if (!refreshing) {
    refreshing = (async () => {
      const t = await tokenRequest({ grant_type: 'refresh_token', client_id: etsyClientId(), refresh_token: openSecret(c.refreshTokenEnc) }, opts.fetchImpl ?? fetch);
      await prisma.etsyConnection.update({
        where: { id: c.id },
        data: { accessTokenEnc: sealSecret(t.access_token), refreshTokenEnc: sealSecret(t.refresh_token), expiresAt: new Date(Date.now() + t.expires_in * 1000) },
      });
      return t.access_token;
    })().finally(() => {
      refreshing = null;
    });
  }
  return { token: await refreshing, shopId: c.shopId, currencyCode: c.currencyCode };
}
