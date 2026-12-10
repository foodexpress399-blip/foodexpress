import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { adminAccounts, adminSessions, auditLogs, platformSettings } from '../db/schema.ts';

export const ADMIN_PERMISSIONS = [
  'businesses',
  'customers',
  'riders',
  'menus',
  'orders',
  'finance',
  'marketing',
  'settings',
  'admins',
  'audit',
] as const;

export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number];

export interface AdminPrincipal {
  id: number;
  email: string;
  username: string;
  fullName: string;
  role: string;
  permissions: string[];
  twoFactorEnabled: boolean;
  mustChangePassword: boolean;
  isActive: boolean;
  sessionId: number;
  expiresAt: Date;
}

export interface AdminRequest extends Request {
  admin?: AdminPrincipal;
}

export function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || req.ip || 'unknown';
}

// ============================================================================
// PASSWORD HASHING (Node crypto scrypt + per-user random salt)
// ============================================================================

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexKey] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hexKey, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function validateStrongPassword(password: string): string | null {
  if (password.length < 10) return 'New password must be at least 10 characters long.';
  if (!/[A-Z]/.test(password)) return 'New password must contain at least one uppercase letter.';
  if (!/[a-z]/.test(password)) return 'New password must contain at least one lowercase letter.';
  if (!/[0-9]/.test(password)) return 'New password must contain at least one number.';
  if (!/[^A-Za-z0-9]/.test(password)) return 'New password must contain at least one special character (e.g., !@#$%).';
  return null;
}

// ============================================================================
// SESSION TOKEN HELPERS
// ============================================================================

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function parseCookie(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const k = pair.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(pair.slice(idx + 1).trim());
    }
  }
  return null;
}

export function extractAdminToken(req: Request): string | null {
  const headerToken = req.headers['x-admin-session'];
  if (typeof headerToken === 'string' && headerToken.trim()) {
    return headerToken.trim();
  }
  return parseCookie(req.headers.cookie, 'fe_admin_session');
}

// ============================================================================
// RFC 6238 TOTP TWO-FACTOR AUTHENTICATION (Google Authenticator / Authy)
// ============================================================================

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateBase32Secret(bytes = 20): string {
  const buf = crypto.randomBytes(bytes);
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < buf.length; i++) {
    value = (value << 8) | buf[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function base32ToBuffer(base32: string): Buffer {
  const cleaned = base32.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (let i = 0; i < cleaned.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpCode(secret: string, timeStepOffset = 0): string {
  const counter = Math.floor(Date.now() / 1000 / 30) + timeStepOffset;
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  counterBuf.writeUInt32BE(counter >>> 0, 4);

  const key = base32ToBuffer(secret);
  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    (((hmac[offset] & 0x7f) << 24) |
      ((hmac[offset + 1] & 0xff) << 16) |
      ((hmac[offset + 2] & 0xff) << 8) |
      (hmac[offset + 3] & 0xff)) %
    1_000_000;
  return String(code).padStart(6, '0');
}

export function verifyTotpCode(secret: string, code: string): boolean {
  const normalized = code.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(normalized)) return false;
  for (const offset of [-1, 0, 1]) {
    const expected = generateTotpCode(secret, offset);
    if (crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(normalized))) {
      return true;
    }
  }
  return false;
}

export function buildOtpAuthUri(email: string, secret: string, issuer = 'Food Express Admin'): string {
  return `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(email)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&digits=6&period=30`;
}

// ============================================================================
// PLATFORM SETTINGS & INITIAL BOOTSTRAP HELPERS
// ============================================================================

export async function getOrCreatePlatformSettings() {
  const existing = await db.select().from(platformSettings).limit(1);
  if (existing.length > 0) return existing[0];
  const [created] = await db.insert(platformSettings).values({}).returning();
  return created;
}

export async function ensureEnvBootstrapAdmin() {
  const existing = await db.select({ id: adminAccounts.id }).from(adminAccounts).limit(1);
  if (existing.length > 0) return;

  // Initial server-side temporary Super Admin bootstrap (stored ONLY as scrypt salted hash;
  // NEVER exposed in frontend code or API responses; forced immediate rotation on first login).
  const bootstrapEmail = (process.env.ADMIN_INITIAL_EMAIL || 'admin@foodexpress.bd').trim().toLowerCase();
  const bootstrapUsername =
    process.env.ADMIN_INITIAL_USERNAME?.trim().toLowerCase() || 'superadmin';
  const initialTempPassword = (process.env.ADMIN_INITIAL_PASSWORD || '272751').trim();

  await db
    .insert(adminAccounts)
    .values({
      email: bootstrapEmail,
      username: bootstrapUsername,
      fullName: 'Master Super Admin',
      passwordHash: hashPassword(initialTempPassword),
      role: 'super_admin',
      permissionsJson: [...ADMIN_PERMISSIONS],
      mustChangePassword: true,
      isActive: true,
    })
    .onConflictDoNothing();
}

// ============================================================================
// SERVER-SIDE RBAC MIDDLEWARE & AUDIT LOGGER
// ============================================================================

export async function resolveAdminPrincipal(req: Request): Promise<AdminPrincipal | null> {
  const rawToken = extractAdminToken(req);
  if (!rawToken) return null;

  const tokenHash = hashSessionToken(rawToken);
  const now = new Date();

  const rows = await db
    .select({
      sessionId: adminSessions.id,
      expiresAt: adminSessions.expiresAt,
      adminId: adminAccounts.id,
      email: adminAccounts.email,
      username: adminAccounts.username,
      fullName: adminAccounts.fullName,
      role: adminAccounts.role,
      permissionsJson: adminAccounts.permissionsJson,
      twoFactorEnabled: adminAccounts.twoFactorEnabled,
      mustChangePassword: adminAccounts.mustChangePassword,
      isActive: adminAccounts.isActive,
    })
    .from(adminSessions)
    .innerJoin(adminAccounts, eq(adminSessions.adminId, adminAccounts.id))
    .where(
      and(
        eq(adminSessions.tokenHash, tokenHash),
        isNull(adminSessions.revokedAt),
        gt(adminSessions.expiresAt, now)
      )
    )
    .limit(1);

  if (rows.length === 0) return null;
  const row = rows[0];
  if (!row.isActive) return null;

  return {
    id: row.adminId,
    email: row.email,
    username: row.username,
    fullName: row.fullName,
    role: row.role,
    permissions: row.role === 'super_admin' ? [...ADMIN_PERMISSIONS] : row.permissionsJson,
    twoFactorEnabled: row.twoFactorEnabled,
    mustChangePassword: row.mustChangePassword,
    isActive: row.isActive,
    sessionId: row.sessionId,
    expiresAt: row.expiresAt,
  };
}

export function hasAdminPermission(admin: AdminPrincipal, permission?: AdminPermission): boolean {
  if (admin.role === 'super_admin') return true;
  if (!permission) return true;
  return admin.permissions.includes(permission);
}

export function requireAdmin(
  permission?: AdminPermission,
  options?: { allowPasswordChangeRequired?: boolean }
) {
  return async (req: AdminRequest, res: Response, next: NextFunction) => {
    try {
      const principal = await resolveAdminPrincipal(req);
      if (!principal) {
        return res.status(401).json({
          error: 'Master Admin authentication required. Please sign in to continue.',
          code: 'ADMIN_AUTH_REQUIRED',
        });
      }
      if (principal.mustChangePassword && !options?.allowPasswordChangeRequired) {
        return res.status(403).json({
          error:
            'Security requirement: You must replace your initial temporary Super Admin password before accessing the Admin Control Center.',
          code: 'PASSWORD_CHANGE_REQUIRED',
        });
      }
      if (!hasAdminPermission(principal, permission)) {
        return res.status(403).json({
          error: `Access denied. Your admin role does not have '${permission}' permission.`,
          code: 'ADMIN_PERMISSION_DENIED',
        });
      }
      req.admin = principal;
      next();
    } catch (error) {
      console.error('Admin auth verification error:', error);
      res.status(500).json({ error: 'Unable to verify admin authorization.' });
    }
  };
}

export async function recordAdminAudit(params: {
  req: AdminRequest;
  action: string;
  entityType: string;
  entityId: string | number;
  previousValue?: Record<string, unknown> | null;
  newValue?: Record<string, unknown> | null;
  details?: Record<string, unknown>;
}) {
  const admin = params.req.admin;
  await db.insert(auditLogs).values({
    adminId: admin?.id ?? null,
    actorUid: admin ? `admin:${admin.id}:${admin.username}` : 'system',
    actorRole: admin?.role ?? 'system',
    action: params.action,
    entityType: params.entityType,
    entityId: String(params.entityId),
    previousValueJson: params.previousValue ?? null,
    newValueJson: params.newValue ?? null,
    ipAddress: getClientIp(params.req),
    detailsJson: params.details ?? {},
  });
}
