// Request auth, two modes (deployment plan §4.1):
//   • Supabase mode — enabled when SUPABASE_JWT_SECRET or SUPABASE_URL is set.
//     Every request must carry a Supabase Auth JWT (HS256 via the project JWT
//     secret, or asymmetric keys via the project JWKS endpoint); the verified
//     identity maps to an Account through services/auth.service.ts.
//   • Demo mode (default) — the seeded demo account attached to every request,
//     optionally gated by a static DEV_BEARER_TOKEN. Keeps the offline demo
//     and the test suite working with no Supabase project.
// Env is read per request so tests can flip modes without rebuilding the app.
import {
  ACCOUNT_MODE_HEADER,
  AccountModeSchema,
  ALL_MEMBER_PERMISSIONS,
  type AccountMode,
  type MemberPermission,
  type UserRole,
} from '@hearth/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';
import { HttpError } from '../lib/errors';
import { prisma } from '../lib/prisma';
import { mcpResourceMetadataUrl } from '../lib/public-url';
import { resolveAccountForIdentity } from '../services/auth.service';
import { assertHomeSpaceEnabled } from '../services/home-space.service';
import { DEMO_EMAIL } from '../../prisma/seed-constants';

declare module 'fastify' {
  interface FastifyRequest {
    accountId: string;
    // Which side of the account this request runs in (docs/PLAN-MYHOME.md §3):
    // from the X-Account-Mode header, 'rental' when absent. accountId above is
    // already the home space's id when this is 'home'.
    accountMode: AccountMode;
    // Set only in Supabase mode (the User row this identity resolved to) —
    // used for per-identity records like policy-consent acceptance. Absent
    // in demo mode, where there is no User row at all.
    userId: string | null;
    // Authorization context (docs/WHATS_NEXT.md §4). In demo mode there is no
    // User row, so the single operator is treated as an owner with every
    // permission and all guards no-op.
    userRole: UserRole;
    userPermissions: MemberPermission[];
    // The verified Supabase identity behind this request (Supabase mode only),
    // kept so a surface can resolve the *other* side for the same caller —
    // the MCP `mode` argument does (resolveRequestSpace). Null in demo mode.
    authSubject: { sub: string; email: string | undefined } | null;
  }
}

let cachedAccountId: string | null = null;
let cachedHomeAccountId: string | null = null;

export async function getDemoAccountId(): Promise<string> {
  if (cachedAccountId) return cachedAccountId;
  const account = await prisma.account.findUnique({ where: { email: DEMO_EMAIL } });
  if (!account) {
    throw new Error(`Demo account ${DEMO_EMAIL} not found — run \`npm run db:setup -w apps/api\``);
  }
  cachedAccountId = account.id;
  return account.id;
}

/** Demo mode's home space (the seeded one linked to the demo account), or a
 *  404 when it hasn't been created. Only a found id is cached. */
export async function getDemoHomeAccountId(): Promise<string> {
  if (cachedHomeAccountId) return cachedHomeAccountId;
  const parentAccountId = await getDemoAccountId();
  const home = await prisma.account.findUnique({
    where: { parentAccountId },
    select: { id: true },
  });
  if (!home) {
    throw new HttpError(404, 'home_space_not_found', 'This account has no Home space yet.');
  }
  cachedHomeAccountId = home.id;
  return home.id;
}

/** A Home-mode account id, refused with 403 home_disabled when the owner has
 *  the Home side turned off. Checked on every call (not cached). */
export async function homeAccountIdOrRefuse(homeAccountId: string): Promise<string> {
  await assertHomeSpaceEnabled(homeAccountId);
  return homeAccountId;
}

/** Test helper: forget the cached account id (seed re-runs create a new one). */
export function resetAuthCache(): void {
  cachedAccountId = null;
  cachedHomeAccountId = null;
}

function supabaseModeEnabled(): boolean {
  return Boolean(process.env.SUPABASE_JWT_SECRET || process.env.SUPABASE_URL);
}

// JWKS is cached per URL; jose re-fetches on unknown-kid misses, which covers
// Supabase's (rare) signing-key rotations.
let jwksCache: { url: string; keySet: ReturnType<typeof createRemoteJWKSet> } | null = null;

async function verifySupabaseToken(token: string): Promise<JWTPayload> {
  const audience = 'authenticated';
  const secret = process.env.SUPABASE_JWT_SECRET;
  if (secret) {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), { audience });
    return payload;
  }
  const url = new URL('/auth/v1/.well-known/jwks.json', process.env.SUPABASE_URL).toString();
  if (jwksCache?.url !== url) {
    jwksCache = { url, keySet: createRemoteJWKSet(new URL(url)) };
  }
  const { payload } = await jwtVerify(token, jwksCache.keySet, { audience });
  return payload;
}

/** The remote MCP endpoint, ignoring any query string. */
function isMcpRequest(url: string): boolean {
  const path = url.split('?')[0];
  return path === '/mcp' || path === '/mcp/';
}

function unauthorized(req: FastifyRequest, reply: FastifyReply, message: string): FastifyReply {
  // RFC 9728 §5.1: an MCP client's whole OAuth discovery starts from this
  // header, so a bare 401 leaves Claude with no way in.
  if (isMcpRequest(req.url)) {
    reply.header('WWW-Authenticate', `Bearer resource_metadata="${mcpResourceMetadataUrl(req)}"`);
  }
  return reply.code(401).send({ error: { code: 'unauthorized', message } });
}

/** X-Account-Mode → mode. Absent = 'rental' (every pre-Home client); a
 *  repeated or unknown value is a client bug → null (400). */
function parseAccountMode(raw: string | string[] | undefined): AccountMode | null {
  if (raw === undefined) return 'rental';
  const parsed = AccountModeSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export function registerAuth(app: FastifyInstance): void {
  app.decorateRequest('accountId', '');
  app.decorateRequest('userId', null);
  app.decorateRequest('userRole', 'owner');
  // Fastify forbids reference-type decorator defaults (shared-state hazard), so
  // seed with null and let the onRequest hook assign the real array per request
  // before any handler runs.
  app.decorateRequest('userPermissions', null as unknown as MemberPermission[]);
  app.decorateRequest('accountMode', 'rental');
  app.decorateRequest('authSubject', null);
  app.addHook('onRequest', async (req, reply) => {
    if (req.url.startsWith('/api/v1/healthz')) return;
    // Internal automation endpoints authenticate with their own shared secret
    // (routes/internal.ts) — cron callers have no user JWT.
    if (req.url.startsWith('/api/v1/internal/')) return;
    // OAuth discovery (routes/well-known.ts) necessarily precedes any token.
    if (req.url.startsWith('/.well-known/oauth-protected-resource')) return;

    const mode = parseAccountMode(req.headers[ACCOUNT_MODE_HEADER]);
    if (mode === null) {
      return reply.code(400).send({
        error: {
          code: 'invalid_account_mode',
          message: 'X-Account-Mode must be "rental" or "home".',
        },
      });
    }
    req.accountMode = mode;

    if (supabaseModeEnabled()) {
      const header = req.headers.authorization;
      if (!header?.startsWith('Bearer ')) {
        return unauthorized(req, reply, 'Missing bearer token');
      }
      let payload: JWTPayload;
      try {
        payload = await verifySupabaseToken(header.slice('Bearer '.length));
      } catch {
        return unauthorized(req, reply, 'Invalid or expired token');
      }
      if (!payload.sub) return unauthorized(req, reply, 'Token has no subject');
      // Supabase's OAuth 2.1 server stamps `client_id` on the tokens it issues
      // to third-party clients, and only those: gotrue's AccessTokenClaims
      // declares it `omitempty` and populates it solely from the session's
      // OAuth client id (supabase/auth internal/tokens/service.go), so
      // first-party web/iOS sessions never carry the claim. Dynamic client
      // registration is open, so a token obtained that way must stay confined
      // to the MCP surface the user consented to — it is not a general REST
      // credential.
      if (typeof payload.client_id === 'string' && payload.client_id && !isMcpRequest(req.url)) {
        return unauthorized(req, reply, 'OAuth client tokens are only accepted on /mcp');
      }
      const email = typeof payload.email === 'string' ? payload.email : undefined;
      const identity = await resolveAccountForIdentity(payload.sub, email, mode);
      if (mode === 'home') await assertHomeSpaceEnabled(identity.accountId);
      req.accountId = identity.accountId;
      req.authSubject = { sub: payload.sub, email };
      req.userId = identity.userId;
      req.userRole = identity.role;
      req.userPermissions = identity.permissions;
      return;
    }

    const token = process.env.DEV_BEARER_TOKEN;
    if (token && req.headers.authorization !== `Bearer ${token}`) {
      return unauthorized(req, reply, 'Missing or invalid bearer token');
    }
    req.accountId =
      mode === 'home'
        ? await homeAccountIdOrRefuse(await getDemoHomeAccountId())
        : await getDemoAccountId();
    req.userId = null;
    // Demo mode: no User row → the single operator is an owner with everything.
    req.userRole = 'owner';
    req.userPermissions = [...ALL_MEMBER_PERMISSIONS];
  });
}

/** The caller's account + authorization on a given side, for a surface that
 *  picks the side per call rather than per request (the MCP `mode` argument).
 *  Same rules as the onRequest hook: Supabase mode re-resolves the identity
 *  (404 no Home space, 403 no User row there); demo mode is an all-permission
 *  owner on either side. */
export async function resolveRequestSpace(
  req: FastifyRequest,
  mode: AccountMode,
): Promise<{ accountId: string; role: UserRole; permissions: MemberPermission[] }> {
  if (mode === req.accountMode) {
    return { accountId: req.accountId, role: req.userRole, permissions: req.userPermissions };
  }
  if (req.authSubject) {
    const identity = await resolveAccountForIdentity(req.authSubject.sub, req.authSubject.email, mode);
    if (mode === 'home') await assertHomeSpaceEnabled(identity.accountId);
    return { accountId: identity.accountId, role: identity.role, permissions: identity.permissions };
  }
  const accountId =
    mode === 'home'
      ? await homeAccountIdOrRefuse(await getDemoHomeAccountId())
      : await getDemoAccountId();
  return { accountId, role: 'owner', permissions: [...ALL_MEMBER_PERMISSIONS] };
}
