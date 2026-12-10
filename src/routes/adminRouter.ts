import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { and, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  adminAccounts,
  adminLoginAttempts,
  adminSessions,
  auditLogs,
  coupons,
  customerProfiles,
  deliveryPricingRules,
  deliveryZones,
  financialTransactions,
  foodAddons,
  foodCategories,
  foodItems,
  foodVariants,
  notifications,
  orderItems,
  orders,
  orderStatusHistory,
  payments,
  platformSettings,
  promotions,
  refunds,
  restaurantLocations,
  restaurantPartnerships,
  restaurants,
  restaurantSettlements,
  restaurantVerification,
  riderEarnings,
  riderPayouts,
  riders,
  supportTickets,
  users,
} from '../db/schema.ts';
import { ensureSeeded } from '../db/seed.ts';
import {
  ADMIN_PERMISSIONS,
  AdminRequest,
  buildOtpAuthUri,
  ensureEnvBootstrapAdmin,
  extractAdminToken,
  generateBase32Secret,
  generateSessionToken,
  getClientIp,
  getOrCreatePlatformSettings,
  hashPassword,
  hashSessionToken,
  recordAdminAudit,
  requireAdmin,
  resolveAdminPrincipal,
  validateStrongPassword,
  verifyPassword,
  verifyTotpCode,
} from '../lib/adminAuth.ts';
import { calculateRefund } from '../lib/financialEngine.ts';
import { runFraudAudit } from '../lib/gemini.ts';
import { formatPricingRuleDto } from './mapsRouter.ts';

interface VerificationChecklistMeta {
  stepReviewed?: boolean;
  stepBusinessVerified?: boolean;
  stepPartnerAccountCreated?: boolean;
  stepCommissionConfigured?: boolean;
  ownerConsentName?: string;
}

function parseChecklistMeta(consentNotes: string | null | undefined): VerificationChecklistMeta {
  if (!consentNotes) return {};
  try {
    const parsed = JSON.parse(consentNotes);
    if (parsed && typeof parsed === 'object') return parsed as VerificationChecklistMeta;
  } catch {
    return { ownerConsentName: consentNotes };
  }
  return {};
}

function formatVerificationDto(v: typeof restaurantVerification.$inferSelect | undefined | null) {
  if (!v) return null;
  const meta = parseChecklistMeta(v.consentNotes);
  return {
    id: v.id,
    restaurantId: v.restaurantId,
    stepDiscovered: true,
    stepReviewed: Boolean(meta.stepReviewed),
    stepContacted: Boolean(v.contactedAt),
    stepOwnerConsent: Boolean(v.ownerConsentObtained),
    stepBusinessVerified: Boolean(meta.stepBusinessVerified),
    stepPartnerAccountCreated: Boolean(meta.stepPartnerAccountCreated),
    stepMenuAdded: Boolean(v.menuVerified),
    stepPricesVerified: Boolean(v.pricesVerified),
    stepCommissionConfigured: Boolean(meta.stepCommissionConfigured),
    stepActivated: v.verificationStatus === 'verified',
    tradeLicenseNumber: v.tradeLicenseNumber ?? '',
    ownerConsentName: meta.ownerConsentName ?? '',
    verificationNotes: v.notes ?? '',
    status: v.verificationStatus,
    verifiedAt: v.verifiedAt ? v.verifiedAt.toISOString() : null,
  };
}

function slugify(str: string): string {
  return (
    str
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || `item-${Date.now()}`
  );
}

function setAdminSessionCookie(res: Response, rawToken: string, maxAgeMs: number) {
  const isProd = process.env.NODE_ENV === 'production';
  const parts = [
    `fe_admin_session=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(maxAgeMs / 1000)}`,
  ];
  if (isProd) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearAdminSessionCookie(res: Response) {
  res.setHeader('Set-Cookie', 'fe_admin_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
}

export function createAdminRouter(
  broadcast: (event: string, payload: unknown) => void,
  enrichOrders: (orderRows: (typeof orders.$inferSelect)[]) => Promise<any[]>
) {
  const router = Router();

  // ==========================================================================
  // ADMIN AUTHENTICATION, BOOTSTRAP, 2FA & SESSION MANAGEMENT
  // ==========================================================================

  router.get('/auth/status', async (req: Request, res: Response) => {
    try {
      await ensureSeeded();
      await ensureEnvBootstrapAdmin();
      const [countRow] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(adminAccounts);
      const hasAdminAccount = (countRow?.count ?? 0) > 0;
      const principal = await resolveAdminPrincipal(req);
      const settings = await getOrCreatePlatformSettings();

      res.json({
        hasAdminAccount,
        authenticated: Boolean(principal),
        admin: principal,
        platformName: settings.platformName,
        logoUrl: settings.logoUrl,
        primaryColor: settings.primaryColor,
      });
    } catch (error) {
      console.error('Admin auth status error:', error);
      res.status(500).json({ error: 'Unable to check Master Admin status.' });
    }
  });

  // First-time Super Admin bootstrap (only permitted when zero admin accounts exist)
  router.post('/auth/setup', async (req: Request, res: Response) => {
    try {
      await ensureSeeded();
      await ensureEnvBootstrapAdmin();
      const existing = await db.select({ id: adminAccounts.id }).from(adminAccounts).limit(1);
      if (existing.length > 0) {
        return res.status(403).json({
          error: 'Master Admin has already been initialized. Please sign in with your credentials.',
        });
      }

      const schema = z.object({
        fullName: z.string().min(2).max(80).optional(),
        email: z.string().email().optional(),
        username: z.string().min(3).max(40).regex(/^[a-zA-Z0-9._-]+$/, 'Letters, numbers, ., _, - only').optional(),
        password: z.string().min(10),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid setup input.' });
      }

      const passErr = validateStrongPassword(parsed.data.password);
      if (passErr) return res.status(400).json({ error: passErr });

      const email = (parsed.data.email || 'superadmin@foodexpress.internal').trim().toLowerCase();
      const username = (parsed.data.username || 'superadmin').trim().toLowerCase();
      const fullName = (parsed.data.fullName || 'Master Super Admin').trim();

      const [created] = await db
        .insert(adminAccounts)
        .values({
          email,
          username,
          fullName,
          passwordHash: hashPassword(parsed.data.password),
          role: 'super_admin',
          permissionsJson: [...ADMIN_PERMISSIONS],
          mustChangePassword: false,
          isActive: true,
          lastLoginAt: new Date(),
        })
        .returning();

      const settings = await getOrCreatePlatformSettings();
      const rawToken = generateSessionToken();
      const ttlMs = (settings.sessionTimeoutMinutes || 480) * 60_000;
      const expiresAt = new Date(Date.now() + ttlMs);

      const [session] = await db
        .insert(adminSessions)
        .values({
          adminId: created.id,
          tokenHash: hashSessionToken(rawToken),
          ipAddress: getClientIp(req),
          userAgent: String(req.headers['user-agent'] || '').slice(0, 240),
          expiresAt,
        })
        .returning();

      setAdminSessionCookie(res, rawToken, ttlMs);

      await db.insert(auditLogs).values({
        adminId: created.id,
        actorUid: `admin:${created.id}:${created.username}`,
        actorRole: 'super_admin',
        action: 'master_admin_initialized',
        entityType: 'admin_account',
        entityId: String(created.id),
        newValueJson: { username: created.username, role: 'super_admin' },
        ipAddress: getClientIp(req),
        detailsJson: { source: 'first_run_password_setup' },
      });

      res.status(201).json({
        sessionToken: rawToken,
        admin: {
          id: created.id,
          email: created.email,
          username: created.username,
          fullName: created.fullName,
          role: created.role,
          permissions: [...ADMIN_PERMISSIONS],
          twoFactorEnabled: created.twoFactorEnabled,
          mustChangePassword: created.mustChangePassword,
          isActive: created.isActive,
          sessionId: session.id,
          expiresAt,
        },
      });
    } catch (error: any) {
      console.error('Admin setup error:', error);
      res.status(500).json({ error: error?.message || 'Unable to initialize Super Admin.' });
    }
  });

  router.post('/auth/login', async (req: Request, res: Response) => {
    try {
      await ensureSeeded();
      await ensureEnvBootstrapAdmin();
      const schema = z.object({
        identifier: z.string().optional(),
        password: z.string().min(1, 'Please enter your Admin password.'),
        totpCode: z.string().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Please enter your Admin password.' });
      }

      const settings = await getOrCreatePlatformSettings();
      const maxAttempts = settings.maxLoginAttempts || 5;
      const lockoutMins = settings.lockoutMinutes || 15;
      const normalizedId = (parsed.data.identifier || '').trim().toLowerCase();
      const ip = getClientIp(req);
      const attemptKey = `${normalizedId || 'super_admin_password_only'}|${ip}`;

      // Check lockout state
      const [attemptRow] = await db
        .select()
        .from(adminLoginAttempts)
        .where(eq(adminLoginAttempts.identifier, attemptKey))
        .limit(1);

      if (attemptRow?.lockedUntil && attemptRow.lockedUntil.getTime() > Date.now()) {
        const minsLeft = Math.ceil((attemptRow.lockedUntil.getTime() - Date.now()) / 60_000);
        return res.status(429).json({
          error: `Too many failed login attempts. Admin access locked for ${minsLeft} more minute(s).`,
          lockedUntil: attemptRow.lockedUntil,
        });
      }

      const recordFailure = async () => {
        const nextCount = (attemptRow?.failedCount ?? 0) + 1;
        const lockedUntil =
          nextCount >= maxAttempts ? new Date(Date.now() + lockoutMins * 60_000) : null;
        if (attemptRow) {
          await db
            .update(adminLoginAttempts)
            .set({
              failedCount: nextCount,
              lockedUntil,
              lastAttemptAt: new Date(),
              ipAddress: ip,
            })
            .where(eq(adminLoginAttempts.id, attemptRow.id));
        } else {
          await db.insert(adminLoginAttempts).values({
            identifier: attemptKey,
            ipAddress: ip,
            failedCount: nextCount,
            lockedUntil,
          });
        }
        return Math.max(0, maxAttempts - nextCount);
      };

      // Server-side password-only verification (no email required in UI).
      // Prioritizes active super_admin account, then checks any other active admin staff account.
      let admin: (typeof adminAccounts.$inferSelect) | undefined;
      if (normalizedId) {
        const candidates = await db
          .select()
          .from(adminAccounts)
          .where(
            sql`lower(${adminAccounts.email}) = ${normalizedId} OR lower(${adminAccounts.username}) = ${normalizedId}`
          )
          .limit(1);
        const cand = candidates[0];
        if (cand && verifyPassword(parsed.data.password, cand.passwordHash)) {
          admin = cand;
        }
      } else {
        const allAdmins = await db
          .select()
          .from(adminAccounts)
          .orderBy(sql`CASE WHEN ${adminAccounts.role} = 'super_admin' THEN 0 ELSE 1 END`, adminAccounts.id);
        for (const cand of allAdmins) {
          if (verifyPassword(parsed.data.password, cand.passwordHash)) {
            admin = cand;
            break;
          }
        }
      }

      if (!admin) {
        const remaining = await recordFailure();
        await db.insert(auditLogs).values({
          actorUid: normalizedId || 'admin_password_login',
          actorRole: 'anonymous',
          action: 'admin_login_failed',
          entityType: 'admin_auth',
          entityId: normalizedId || 'password_only',
          ipAddress: ip,
          detailsJson: { remainingAttempts: remaining, mode: normalizedId ? 'identifier' : 'password_only' },
        });
        return res.status(401).json({
          error:
            remaining > 0
              ? `Incorrect admin password. ${remaining} attempt(s) remaining before temporary lockout.`
              : `Admin login temporarily locked for ${lockoutMins} minutes due to repeated failed attempts.`,
        });
      }

      if (!admin.isActive) {
        return res.status(403).json({
          error: 'This administrator account has been deactivated by a Super Admin.',
        });
      }

      // Optional 2FA TOTP Verification
      if (admin.twoFactorEnabled && admin.twoFactorSecret) {
        if (!parsed.data.totpCode?.trim()) {
          return res.status(200).json({
            requiresTwoFactor: true,
            message: 'Enter the 6-digit verification code from your authenticator app.',
          });
        }
        if (!verifyTotpCode(admin.twoFactorSecret, parsed.data.totpCode)) {
          const remaining = await recordFailure();
          return res.status(401).json({
            requiresTwoFactor: true,
            error: `Invalid 2FA verification code. ${remaining} attempt(s) remaining.`,
          });
        }
      }

      // Clear failed login attempts on success
      if (attemptRow) {
        await db.delete(adminLoginAttempts).where(eq(adminLoginAttempts.id, attemptRow.id));
      }

      const rawToken = generateSessionToken();
      const ttlMs = (settings.sessionTimeoutMinutes || 480) * 60_000;
      const expiresAt = new Date(Date.now() + ttlMs);

      const [session] = await db
        .insert(adminSessions)
        .values({
          adminId: admin.id,
          tokenHash: hashSessionToken(rawToken),
          ipAddress: ip,
          userAgent: String(req.headers['user-agent'] || '').slice(0, 240),
          expiresAt,
        })
        .returning();

      await db
        .update(adminAccounts)
        .set({ lastLoginAt: new Date(), updatedAt: new Date() })
        .where(eq(adminAccounts.id, admin.id));

      await db.insert(auditLogs).values({
        adminId: admin.id,
        actorUid: `admin:${admin.id}:${admin.username}`,
        actorRole: admin.role,
        action: 'admin_login_success',
        entityType: 'admin_session',
        entityId: String(session.id),
        ipAddress: ip,
        detailsJson: { twoFactorUsed: admin.twoFactorEnabled },
      });

      setAdminSessionCookie(res, rawToken, ttlMs);

      res.json({
        sessionToken: rawToken,
        mustChangePassword: admin.mustChangePassword,
        admin: {
          id: admin.id,
          email: admin.email,
          username: admin.username,
          fullName: admin.fullName,
          role: admin.role,
          permissions: admin.role === 'super_admin' ? [...ADMIN_PERMISSIONS] : admin.permissionsJson,
          twoFactorEnabled: admin.twoFactorEnabled,
          mustChangePassword: admin.mustChangePassword,
          isActive: admin.isActive,
          sessionId: session.id,
          expiresAt,
        },
      });
    } catch (error) {
      console.error('Admin login error:', error);
      res.status(500).json({ error: 'Unable to sign in right now.' });
    }
  });

  router.post('/auth/logout', async (req: Request, res: Response) => {
    try {
      const rawToken = extractAdminToken(req);
      const principal = await resolveAdminPrincipal(req);
      if (rawToken) {
        await db
          .update(adminSessions)
          .set({ revokedAt: new Date() })
          .where(eq(adminSessions.tokenHash, hashSessionToken(rawToken)));
      }
      if (principal) {
        await db.insert(auditLogs).values({
          adminId: principal.id,
          actorUid: `admin:${principal.id}:${principal.username}`,
          actorRole: principal.role,
          action: 'admin_logout',
          entityType: 'admin_session',
          entityId: String(principal.sessionId),
          ipAddress: getClientIp(req),
        });
      }
      clearAdminSessionCookie(res);
      res.json({ ok: true });
    } catch (error) {
      console.error('Admin logout error:', error);
      res.status(500).json({ error: 'Logout failed.' });
    }
  });

  router.patch('/auth/profile', requireAdmin(), async (req: AdminRequest, res: Response) => {
    try {
      const admin = req.admin!;
      const schema = z.object({
        fullName: z.string().min(2).max(80).optional(),
        email: z.string().email().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid profile fields.' });

      const [prev] = await db.select().from(adminAccounts).where(eq(adminAccounts.id, admin.id)).limit(1);
      const [updated] = await db
        .update(adminAccounts)
        .set({
          ...(parsed.data.fullName ? { fullName: parsed.data.fullName.trim() } : {}),
          ...(parsed.data.email ? { email: parsed.data.email.trim().toLowerCase() } : {}),
          updatedAt: new Date(),
        })
        .where(eq(adminAccounts.id, admin.id))
        .returning();

      await recordAdminAudit({
        req,
        action: 'update_admin_profile',
        entityType: 'admin_account',
        entityId: admin.id,
        previousValue: { fullName: prev?.fullName, email: prev?.email },
        newValue: { fullName: updated.fullName, email: updated.email },
      });

      res.json({
        id: updated.id,
        email: updated.email,
        username: updated.username,
        fullName: updated.fullName,
        role: updated.role,
      });
    } catch (error: any) {
      res.status(400).json({ error: error?.message || 'Unable to update admin profile.' });
    }
  });

  router.post(
    '/auth/change-password',
    requireAdmin(undefined, { allowPasswordChangeRequired: true }),
    async (req: AdminRequest, res: Response) => {
      try {
        const admin = req.admin!;
        const schema = z.object({
          currentPassword: z.string().min(1),
          newPassword: z.string().min(10),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          return res.status(400).json({
            error: 'Enter your current password and a new password (min 10 chars, upper, lower, number, symbol).',
          });
        }

        if (parsed.data.newPassword === parsed.data.currentPassword) {
          return res.status(400).json({
            error: 'New password must be different from your current/temporary password.',
          });
        }

        const passErr = validateStrongPassword(parsed.data.newPassword);
        if (passErr) return res.status(400).json({ error: passErr });

        const [account] = await db
          .select()
          .from(adminAccounts)
          .where(eq(adminAccounts.id, admin.id))
          .limit(1);
        if (!account || !verifyPassword(parsed.data.currentPassword, account.passwordHash)) {
          return res.status(401).json({ error: 'Current password is incorrect.' });
        }

        const [updatedAccount] = await db
          .update(adminAccounts)
          .set({
            passwordHash: hashPassword(parsed.data.newPassword),
            mustChangePassword: false,
            passwordChangedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(adminAccounts.id, admin.id))
          .returning();

        // Revoke all other sessions for security
        await db
          .update(adminSessions)
          .set({ revokedAt: new Date() })
          .where(and(eq(adminSessions.adminId, admin.id), ne(adminSessions.id, admin.sessionId)));

        await recordAdminAudit({
          req,
          action: 'change_admin_password',
          entityType: 'admin_account',
          entityId: admin.id,
          details: { revokedOtherSessions: true, clearedInitialPasswordFlag: account.mustChangePassword },
        });

        res.json({
          ok: true,
          admin: {
            ...admin,
            mustChangePassword: updatedAccount.mustChangePassword,
          },
        });
      } catch (error) {
        res.status(500).json({ error: 'Unable to update password.' });
      }
    }
  );

  router.post('/auth/2fa/setup', requireAdmin(), async (req: AdminRequest, res: Response) => {
    try {
      const admin = req.admin!;
      const secret = generateBase32Secret();
      const settings = await getOrCreatePlatformSettings();
      await db
        .update(adminAccounts)
        .set({ twoFactorSecret: secret, updatedAt: new Date() })
        .where(eq(adminAccounts.id, admin.id));

      res.json({
        secret,
        otpauthUri: buildOtpAuthUri(admin.email, secret, `${settings.platformName} Admin`),
      });
    } catch (error) {
      res.status(500).json({ error: 'Unable to initialize 2FA setup.' });
    }
  });

  router.post('/auth/2fa/verify', requireAdmin(), async (req: AdminRequest, res: Response) => {
    try {
      const admin = req.admin!;
      const code = String(req.body?.code || '').trim();
      const [account] = await db.select().from(adminAccounts).where(eq(adminAccounts.id, admin.id)).limit(1);
      if (!account?.twoFactorSecret) {
        return res.status(400).json({ error: 'Generate a 2FA secret first.' });
      }
      if (!verifyTotpCode(account.twoFactorSecret, code)) {
        return res.status(400).json({ error: 'Invalid 6-digit code. Check your authenticator clock and retry.' });
      }

      await db
        .update(adminAccounts)
        .set({ twoFactorEnabled: true, updatedAt: new Date() })
        .where(eq(adminAccounts.id, admin.id));

      await recordAdminAudit({
        req,
        action: 'enable_admin_2fa',
        entityType: 'admin_account',
        entityId: admin.id,
        previousValue: { twoFactorEnabled: false },
        newValue: { twoFactorEnabled: true },
      });

      res.json({ twoFactorEnabled: true });
    } catch (error) {
      res.status(500).json({ error: 'Unable to verify 2FA.' });
    }
  });

  router.post('/auth/2fa/disable', requireAdmin(), async (req: AdminRequest, res: Response) => {
    try {
      const admin = req.admin!;
      const password = String(req.body?.password || '');
      const [account] = await db.select().from(adminAccounts).where(eq(adminAccounts.id, admin.id)).limit(1);
      if (!account || !verifyPassword(password, account.passwordHash)) {
        return res.status(401).json({ error: 'Enter your current password to disable 2FA.' });
      }

      await db
        .update(adminAccounts)
        .set({ twoFactorEnabled: false, twoFactorSecret: null, updatedAt: new Date() })
        .where(eq(adminAccounts.id, admin.id));

      await recordAdminAudit({
        req,
        action: 'disable_admin_2fa',
        entityType: 'admin_account',
        entityId: admin.id,
        previousValue: { twoFactorEnabled: true },
        newValue: { twoFactorEnabled: false },
      });

      res.json({ twoFactorEnabled: false });
    } catch (error) {
      res.status(500).json({ error: 'Unable to disable 2FA.' });
    }
  });

  // ==========================================================================
  // MASTER ADMIN CENTRAL OVERVIEW (STRICTLY AUTHORIZED)
  // ==========================================================================

  router.get('/overview', requireAdmin(), async (_req: AdminRequest, res: Response) => {
    try {
      await ensureSeeded();
      const [
        userRows,
        profileRows,
        restRows,
        riderRows,
        orderRows,
        catRows,
        itemRows,
        variantRows,
        addonRows,
        refundRows,
        settlementRows,
        payoutRows,
        couponRows,
        promoRows,
        zoneRows,
        ticketRows,
        auditRows,
        adminRows,
        pricingRuleRows,
        verificationRows,
        settings,
      ] = await Promise.all([
        db.select().from(users).orderBy(desc(users.createdAt)),
        db.select().from(customerProfiles),
        db.select().from(restaurants).orderBy(desc(restaurants.createdAt)),
        db.select().from(riders).orderBy(desc(riders.id)),
        db.select().from(orders).orderBy(desc(orders.createdAt)),
        db.select().from(foodCategories).orderBy(foodCategories.sortOrder),
        db.select().from(foodItems).orderBy(desc(foodItems.id)),
        db.select().from(foodVariants),
        db.select().from(foodAddons),
        db.select().from(refunds).orderBy(desc(refunds.createdAt)),
        db.select().from(restaurantSettlements).orderBy(desc(restaurantSettlements.createdAt)),
        db.select().from(riderPayouts).orderBy(desc(riderPayouts.createdAt)),
        db.select().from(coupons).orderBy(desc(coupons.id)),
        db.select().from(promotions).orderBy(promotions.sortOrder),
        db.select().from(deliveryZones).orderBy(deliveryZones.name),
        db.select().from(supportTickets).orderBy(desc(supportTickets.createdAt)),
        db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(100),
        db
          .select({
            id: adminAccounts.id,
            email: adminAccounts.email,
            username: adminAccounts.username,
            fullName: adminAccounts.fullName,
            role: adminAccounts.role,
            permissionsJson: adminAccounts.permissionsJson,
            twoFactorEnabled: adminAccounts.twoFactorEnabled,
            mustChangePassword: adminAccounts.mustChangePassword,
            isActive: adminAccounts.isActive,
            lastLoginAt: adminAccounts.lastLoginAt,
            createdAt: adminAccounts.createdAt,
          })
          .from(adminAccounts)
          .orderBy(adminAccounts.id),
        db.select().from(deliveryPricingRules).orderBy(deliveryPricingRules.id),
        db.select().from(restaurantVerification),
        getOrCreatePlatformSettings(),
      ]);

      const enrichedOrders = await enrichOrders(orderRows);
      const restMap = new Map(restRows.map((r) => [r.id, r]));
      const riderMap = new Map(riderRows.map((r) => [r.id, r]));
      const profileByUser = new Map(profileRows.map((p) => [p.userId, p]));
      const verificationByRest = new Map(verificationRows.map((v) => [v.restaurantId, v]));

      const validOrders = orderRows.filter((o) => o.status !== 'cancelled');
      const grossOrderValue = validOrders.reduce((s, o) => s + o.totalAmount, 0);
      const commissionRevenue = validOrders.reduce((s, o) => {
        if (o.commissionAmount && Number(o.commissionAmount) > 0) return s + Number(o.commissionAmount);
        const rate = restMap.get(o.restaurantId)?.commissionRate ?? 0.18;
        return s + o.subtotal * rate;
      }, 0);
      const deliveryRevenue = validOrders.reduce((s, o) => s + o.deliveryFee, 0);
      const serviceRevenue = validOrders.reduce((s, o) => s + o.serviceFee, 0);
      const taxCollected = validOrders.reduce((s, o) => s + o.taxAmount, 0);
      const totalRefunds = refundRows
        .filter((r) => r.status === 'approved' || r.status === 'processed')
        .reduce((s, r) => s + r.amount, 0);

      // REAL-TIME 7-DAY SERIES STRICTLY FROM REAL DATABASE ORDERS (0 when empty — zero synthetic data)
      const dayLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      const financialSeries = Array.from({ length: 7 }, (_, i) => {
        const d = new Date();
        d.setDate(d.getDate() - (6 - i));
        const key = d.toISOString().slice(0, 10);
        const dayOrders = validOrders.filter((o) => o.createdAt.toISOString().slice(0, 10) === key);
        const dayGmv = dayOrders.reduce((s, o) => s + o.totalAmount, 0);
        const dayComm = dayOrders.reduce((s, o) => {
          if (o.commissionAmount && Number(o.commissionAmount) > 0) return s + Number(o.commissionAmount);
          const rate = restMap.get(o.restaurantId)?.commissionRate ?? 0.18;
          return s + o.subtotal * rate;
        }, 0);
        const dayDelivery = dayOrders.reduce((s, o) => s + o.deliveryFee, 0);
        return {
          day: dayLabels[d.getDay()],
          date: key,
          gmv: Math.round(dayGmv * 100) / 100,
          commission: Math.round(dayComm * 100) / 100,
          delivery: Math.round(dayDelivery * 100) / 100,
        };
      });

      const enrichedItems = itemRows.map((item) => ({
        ...item,
        restaurantName: restMap.get(item.restaurantId)?.name ?? 'Unknown',
        variants: variantRows.filter((v) => v.foodItemId === item.id),
        addons: addonRows.filter((a) => a.foodItemId === item.id),
      }));

      const todayKey = new Date().toISOString().slice(0, 10);
      const todaysOrdersCount = orderRows.filter((o) => o.createdAt.toISOString().slice(0, 10) === todayKey).length;

      res.json({
        kpis: {
          totalCustomers: userRows.length,
          totalRestaurants: restRows.length,
          activeRestaurants: restRows.filter((r) => r.approvalStatus === 'approved' && r.isVerified && r.isOpen).length,
          pendingRestaurants: restRows.filter((r) => r.approvalStatus === 'pending').length,
          totalRiders: riderRows.length,
          activeRiders: riderRows.filter((r) => r.isActive && r.status !== 'offline').length,
          todaysOrders: todaysOrdersCount,
          totalOrders: orderRows.length,
          pendingOrders: orderRows.filter((o) => !['delivered', 'cancelled'].includes(o.status)).length,
          completedOrders: orderRows.filter((o) => o.status === 'delivered').length,
          cancelledOrders: orderRows.filter((o) => o.status === 'cancelled').length,
          grossOrderValue: Math.round(grossOrderValue * 100) / 100,
          commissionRevenue: Math.round(commissionRevenue * 100) / 100,
          deliveryRevenue: Math.round(deliveryRevenue * 100) / 100,
          serviceRevenue: Math.round(serviceRevenue * 100) / 100,
          taxCollected: Math.round(taxCollected * 100) / 100,
          platformRevenue: Math.round((commissionRevenue + deliveryRevenue + serviceRevenue) * 100) / 100,
          totalRefunds: Math.round(totalRefunds * 100) / 100,
        },
        financialSeries,
        users: userRows.map((u) => {
          const prof = profileByUser.get(u.id);
          const userOrderCount = orderRows.filter((o) => o.customerId === u.id).length;
          return {
            ...u,
            walletBalance: prof?.walletBalance ?? 0,
            loyaltyPoints: prof?.loyaltyPoints ?? 0,
            orderCount: userOrderCount,
          };
        }),
        restaurants: restRows.map((r) => ({
          ...r,
          verification: formatVerificationDto(verificationByRest.get(r.id)),
        })),
        riders: riderRows,
        orders: enrichedOrders,
        categories: catRows,
        foodItems: enrichedItems,
        refunds: refundRows,
        settlements: settlementRows.map((s) => ({
          ...s,
          restaurantName: restMap.get(s.restaurantId)?.name ?? 'Partner',
        })),
        riderPayouts: payoutRows.map((p) => ({
          ...p,
          riderName: riderMap.get(p.riderId)?.fullName ?? 'Rider',
        })),
        coupons: couponRows,
        promotions: promoRows,
        zones: zoneRows,
        deliveryPricingRules: pricingRuleRows.map(formatPricingRuleDto),
        tickets: ticketRows,
        auditLogs: auditRows,
        adminAccounts: adminRows,
        platformSettings: settings,
      });
    } catch (error) {
      console.error('Admin overview error:', error);
      res.status(500).json({ error: 'Unable to load Master Admin overview.' });
    }
  });

  // ==========================================================================
  // BUSINESS MANAGEMENT (ADMIN-ONLY RESTAURANT PUBLISHING)
  // ==========================================================================

  router.post('/restaurants', requireAdmin('businesses'), async (req: AdminRequest, res: Response) => {
    try {
      const schema = z.object({
        name: z.string().min(2),
        logoUrl: z.string().optional().default(''),
        logoText: z.string().max(4).optional(),
        coverImageUrl: z.string().optional().default('/src/assets/images/dish_kacchi_biryani_1795293018282.jpg'),
        ownerName: z.string().min(2),
        ownerPhone: z.string().min(6),
        ownerEmail: z.string().email(),
        address: z.string().min(4),
        division: z.string().min(2).default('Dhaka'),
        district: z.string().min(2).default('Dhaka'),
        area: z.string().min(2),
        lat: z.number().min(-90).max(90).default(23.7925),
        lng: z.number().min(-180).max(180).default(90.4078),
        cuisineTypes: z.array(z.string()).min(1),
        openingHours: z.string().min(3).default('10:00 AM – 11:30 PM'),
        deliveryRadiusKm: z.number().min(0.5).max(50).default(6),
        deliveryFee: z.number().min(0).default(45),
        minOrderAmount: z.number().min(0).default(180),
        commissionRate: z.number().min(0).max(0.6).default(0.18),
        description: z.string().min(4),
        approvalStatus: z.enum(['approved', 'pending', 'rejected']).default('approved'),
        isOpen: z.boolean().default(true),
        isFeatured: z.boolean().default(false),
        freeDelivery: z.boolean().default(false),
        discountLabel: z.string().nullable().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid restaurant details.' });
      }
      const d = parsed.data;
      const initials =
        d.logoText?.trim().toUpperCase() ||
        d.name
          .split(' ')
          .map((w) => w[0])
          .join('')
          .slice(0, 2)
          .toUpperCase();

      const [created] = await db
        .insert(restaurants)
        .values({
          name: d.name.trim(),
          slug: `${slugify(d.name)}-${Date.now().toString().slice(-4)}`,
          description: d.description.trim(),
          logoText: initials,
          logoUrl: d.logoUrl || null,
          coverImageUrl: d.coverImageUrl || '/src/assets/images/dish_kacchi_biryani_1795293018282.jpg',
          ownerName: d.ownerName.trim(),
          ownerPhone: d.ownerPhone.trim(),
          ownerEmail: d.ownerEmail.trim().toLowerCase(),
          cuisineTypes: d.cuisineTypes,
          address: d.address.trim(),
          division: d.division.trim(),
          district: d.district.trim(),
          area: d.area.trim(),
          lat: d.lat,
          lng: d.lng,
          phone: d.ownerPhone.trim(),
          openingHours: d.openingHours.trim(),
          deliveryRadiusKm: d.deliveryRadiusKm,
          deliveryFee: d.deliveryFee,
          minOrderAmount: d.minOrderAmount,
          commissionRate: d.commissionRate,
          approvalStatus: d.approvalStatus,
          isVerified: d.approvalStatus === 'approved',
          isOpen: d.approvalStatus === 'approved' ? d.isOpen : false,
          isFeatured: d.isFeatured,
          freeDelivery: d.freeDelivery,
          discountLabel: d.discountLabel || null,
        })
        .returning();

      await recordAdminAudit({
        req,
        action: 'create_restaurant',
        entityType: 'restaurant',
        entityId: created.id,
        newValue: {
          name: created.name,
          area: created.area,
          approvalStatus: created.approvalStatus,
          commissionRate: created.commissionRate,
        },
      });

      broadcast('catalog:updated', { restaurantId: created.id });
      res.status(201).json(created);
    } catch (error: any) {
      console.error('Admin create restaurant error:', error);
      res.status(500).json({ error: error?.message || 'Unable to create restaurant.' });
    }
  });

  router.patch('/restaurants/:id', requireAdmin('businesses'), async (req: AdminRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      const [prev] = await db.select().from(restaurants).where(eq(restaurants.id, id)).limit(1);
      if (!prev) return res.status(404).json({ error: 'Restaurant not found.' });

      const body = req.body || {};
      const patch: Record<string, any> = {};
      const allowedFields = [
        'name',
        'logoText',
        'logoUrl',
        'coverImageUrl',
        'ownerName',
        'ownerPhone',
        'ownerEmail',
        'description',
        'cuisineTypes',
        'address',
        'division',
        'district',
        'area',
        'lat',
        'lng',
        'phone',
        'openingHours',
        'deliveryRadiusKm',
        'deliveryFee',
        'minOrderAmount',
        'commissionRate',
        'discountLabel',
        'freeDelivery',
        'isOpen',
        'isTemporarilyClosed',
        'isVerified',
        'approvalStatus',
        'isFeatured',
      ];
      for (const f of allowedFields) {
        if (body[f] !== undefined) patch[f] = body[f];
      }

      if (patch.approvalStatus === 'approved') {
        patch.isVerified = true;
      } else if (patch.approvalStatus === 'rejected' || patch.approvalStatus === 'pending') {
        patch.isVerified = false;
        patch.isOpen = false;
      }

      const [updated] = await db
        .update(restaurants)
        .set(patch)
        .where(eq(restaurants.id, id))
        .returning();

      await recordAdminAudit({
        req,
        action: 'update_restaurant',
        entityType: 'restaurant',
        entityId: id,
        previousValue: {
          name: prev.name,
          approvalStatus: prev.approvalStatus,
          isVerified: prev.isVerified,
          isOpen: prev.isOpen,
          commissionRate: prev.commissionRate,
          deliveryFee: prev.deliveryFee,
          isFeatured: prev.isFeatured,
        },
        newValue: {
          name: updated.name,
          approvalStatus: updated.approvalStatus,
          isVerified: updated.isVerified,
          isOpen: updated.isOpen,
          commissionRate: updated.commissionRate,
          deliveryFee: updated.deliveryFee,
          isFeatured: updated.isFeatured,
        },
      });

      broadcast('catalog:updated', { restaurantId: id });
      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: 'Unable to update restaurant.' });
    }
  });

  router.delete('/restaurants/:id', requireAdmin('businesses'), async (req: AdminRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      const [prev] = await db.select().from(restaurants).where(eq(restaurants.id, id)).limit(1);
      if (!prev) return res.status(404).json({ error: 'Restaurant not found.' });

      await db.delete(restaurants).where(eq(restaurants.id, id));
      await recordAdminAudit({
        req,
        action: 'delete_restaurant',
        entityType: 'restaurant',
        entityId: id,
        previousValue: { name: prev.name, area: prev.area, ownerEmail: prev.ownerEmail },
      });

      broadcast('catalog:updated', { deletedRestaurantId: id });
      res.json({ deleted: true });
    } catch (error) {
      res.status(500).json({ error: 'Unable to delete restaurant.' });
    }
  });

  // ==========================================================================
  // REAL RESTAURANT ONBOARDING FROM GOOGLE PLACES + 10-STEP VERIFICATION
  // ==========================================================================

  router.post('/restaurants/import-place', requireAdmin('businesses'), async (req: AdminRequest, res: Response) => {
    try {
      const schema = z.object({
        googlePlaceId: z.string().min(4),
        name: z.string().min(2),
        address: z.string().min(4),
        lat: z.number().min(-90).max(90),
        lng: z.number().min(-180).max(180),
        area: z.string().min(2).default('Verified Area'),
        phone: z.string().nullable().optional(),
        websiteUrl: z.string().nullable().optional(),
        googleMapsUrl: z.string().nullable().optional(),
        googleRating: z.number().nullable().optional(),
        googleReviewCount: z.number().int().optional().default(0),
        openingHours: z.string().optional().default('Verify hours with owner'),
        coverImageUrl: z.string().nullable().optional(),
        cuisineTypes: z.array(z.string()).optional().default(['Restaurant']),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid Google Place payload.' });
      }
      const d = parsed.data;

      const existing = await db
        .select()
        .from(restaurants)
        .where(eq(restaurants.googlePlaceId, d.googlePlaceId))
        .limit(1);
      if (existing.length > 0) {
        return res.status(409).json({
          error: `${existing[0].name} has already been imported for partner onboarding.`,
          restaurant: existing[0],
        });
      }

      const initials = d.name
        .split(' ')
        .map((w) => w[0])
        .join('')
        .slice(0, 2)
        .toUpperCase();

      const [created] = await db
        .insert(restaurants)
        .values({
          googlePlaceId: d.googlePlaceId,
          discoverySource: 'google_places',
          partnershipStatus: 'verification_in_progress',
          name: d.name.trim(),
          slug: `${slugify(d.name)}-${Date.now().toString().slice(-4)}`,
          description: `Real restaurant discovered via Google Maps (${d.address}). Awaiting Food Express partner verification and verified menu upload.`,
          logoText: initials || 'FE',
          coverImageUrl: d.coverImageUrl || '/src/assets/images/dish_kacchi_biryani_1795293018282.jpg',
          cuisineTypes: d.cuisineTypes.length > 0 ? d.cuisineTypes : ['Restaurant'],
          address: d.address.trim(),
          area: d.area.trim(),
          lat: d.lat,
          lng: d.lng,
          phone: d.phone || 'Pending owner verification',
          websiteUrl: d.websiteUrl || '',
          googleMapsUrl: d.googleMapsUrl || '',
          googleRating: d.googleRating !== null && d.googleRating !== undefined ? d.googleRating.toFixed(2) : null,
          googleReviewCount: d.googleReviewCount ?? 0,
          rating: 0,
          reviewCount: 0,
          openingHours: d.openingHours || 'Verify hours with owner',
          approvalStatus: 'pending',
          isVerified: false,
          isDataVerified: false,
          isOpen: false,
        })
        .returning();

      await db.insert(restaurantLocations).values({
        restaurantId: created.id,
        googlePlaceId: d.googlePlaceId,
        formattedAddress: d.address.trim(),
        thana: d.area.trim(),
        lat: d.lat,
        lng: d.lng,
        mapsUri: d.googleMapsUrl || '',
        isVerified: true,
      });

      const initialMeta: VerificationChecklistMeta = {
        stepReviewed: true,
        stepBusinessVerified: false,
        stepPartnerAccountCreated: false,
        stepCommissionConfigured: false,
        ownerConsentName: '',
      };

      const [verification] = await db
        .insert(restaurantVerification)
        .values({
          restaurantId: created.id,
          ownerConsentObtained: false,
          consentNotes: JSON.stringify(initialMeta),
          menuVerified: false,
          pricesVerified: false,
          verificationStatus: 'in_review',
          verifiedByAdminId: req.admin!.id,
          notes: 'Imported from Google Places API for 10-step Food Express partner onboarding.',
        })
        .returning();

      await db.insert(restaurantPartnerships).values({
        restaurantId: created.id,
        status: 'pending',
        commissionPercent: '18.00',
        settlementCycle: 'weekly',
      });

      await recordAdminAudit({
        req,
        action: 'import_google_place_restaurant',
        entityType: 'restaurant',
        entityId: created.id,
        newValue: { name: created.name, googlePlaceId: d.googlePlaceId, partnershipStatus: 'verification_in_progress' },
      });

      res.status(201).json({ restaurant: created, verification: formatVerificationDto(verification) });
    } catch (error: any) {
      console.error('Import Google Place error:', error);
      res.status(500).json({ error: error?.message || 'Unable to import Google Place restaurant.' });
    }
  });

  router.patch('/restaurants/:id/onboarding', requireAdmin('businesses'), async (req: AdminRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      const [rest] = await db.select().from(restaurants).where(eq(restaurants.id, id)).limit(1);
      if (!rest) return res.status(404).json({ error: 'Restaurant not found.' });

      const schema = z.object({
        stepReviewed: z.boolean().optional(),
        stepContacted: z.boolean().optional(),
        stepOwnerConsent: z.boolean().optional(),
        stepBusinessVerified: z.boolean().optional(),
        stepPartnerAccountCreated: z.boolean().optional(),
        stepMenuAdded: z.boolean().optional(),
        stepPricesVerified: z.boolean().optional(),
        stepCommissionConfigured: z.boolean().optional(),
        activatePartner: z.boolean().optional(),
        tradeLicenseNumber: z.string().max(100).optional(),
        ownerConsentName: z.string().max(100).optional(),
        verificationNotes: z.string().max(500).optional(),
        commissionRate: z.number().min(0).max(0.5).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid onboarding checklist payload.' });
      const d = parsed.data;

      let [verif] = await db
        .select()
        .from(restaurantVerification)
        .where(eq(restaurantVerification.restaurantId, id))
        .limit(1);

      if (!verif) {
        const [inserted] = await db
          .insert(restaurantVerification)
          .values({
            restaurantId: id,
            verificationStatus: 'in_review',
            consentNotes: JSON.stringify({ stepReviewed: true }),
          })
          .returning();
        verif = inserted;
      }

      const prevMeta = parseChecklistMeta(verif.consentNotes);
      const nextMeta: VerificationChecklistMeta = {
        stepReviewed: d.stepReviewed ?? Boolean(prevMeta.stepReviewed),
        stepBusinessVerified: d.stepBusinessVerified ?? Boolean(prevMeta.stepBusinessVerified),
        stepPartnerAccountCreated: d.stepPartnerAccountCreated ?? Boolean(prevMeta.stepPartnerAccountCreated),
        stepCommissionConfigured: d.stepCommissionConfigured ?? Boolean(prevMeta.stepCommissionConfigured),
        ownerConsentName: d.ownerConsentName ?? prevMeta.ownerConsentName ?? '',
      };

      const nextContactedAt =
        d.stepContacted !== undefined ? (d.stepContacted ? verif.contactedAt ?? new Date() : null) : verif.contactedAt;
      const nextOwnerConsent = d.stepOwnerConsent ?? verif.ownerConsentObtained;
      const nextMenuVerified = d.stepMenuAdded ?? verif.menuVerified;
      const nextPricesVerified = d.stepPricesVerified ?? verif.pricesVerified;

      const readyToActivate =
        nextOwnerConsent &&
        Boolean(nextMeta.stepBusinessVerified) &&
        nextMenuVerified &&
        nextPricesVerified &&
        Boolean(nextMeta.stepCommissionConfigured);

      if (d.activatePartner && !readyToActivate) {
        return res.status(400).json({
          error:
            'Cannot activate as Food Express Partner yet. Owner Consent, Business Verification, Menu Added, Prices Verified, and Commission Configured must all be confirmed first.',
        });
      }

      const stepActivated = d.activatePartner ? true : verif.verificationStatus === 'verified';
      const [updatedVerif] = await db
        .update(restaurantVerification)
        .set({
          contactedAt: nextContactedAt,
          ownerConsentObtained: nextOwnerConsent,
          consentNotes: JSON.stringify(nextMeta),
          tradeLicenseNumber: d.tradeLicenseNumber ?? verif.tradeLicenseNumber,
          menuVerified: nextMenuVerified,
          pricesVerified: nextPricesVerified,
          notes: d.verificationNotes ?? verif.notes,
          verificationStatus: stepActivated ? 'verified' : 'in_review',
          verifiedByAdminId: req.admin!.id,
          verifiedAt: stepActivated ? verif.verifiedAt ?? new Date() : verif.verifiedAt,
          updatedAt: new Date(),
        })
        .where(eq(restaurantVerification.id, verif.id))
        .returning();

      const restPatch: Record<string, any> = {};
      if (d.commissionRate !== undefined) restPatch.commissionRate = d.commissionRate;
      if (stepActivated) {
        restPatch.partnershipStatus = 'active_partner';
        restPatch.approvalStatus = 'approved';
        restPatch.isVerified = true;
        restPatch.isDataVerified = true;
        restPatch.isOpen = true;
      }

      const [updatedRest] =
        Object.keys(restPatch).length > 0
          ? await db.update(restaurants).set(restPatch).where(eq(restaurants.id, id)).returning()
          : [rest];

      if (d.commissionRate !== undefined || stepActivated) {
        await db
          .update(restaurantPartnerships)
          .set({
            ...(d.commissionRate !== undefined
              ? { commissionPercent: (d.commissionRate * 100).toFixed(2) }
              : {}),
            ...(stepActivated
              ? { status: 'active', approvedAt: new Date(), approvedByAdminId: req.admin!.id }
              : {}),
            updatedAt: new Date(),
          })
          .where(eq(restaurantPartnerships.restaurantId, id));
      }

      await recordAdminAudit({
        req,
        action: stepActivated ? 'activate_verified_partner_restaurant' : 'update_restaurant_onboarding',
        entityType: 'restaurant',
        entityId: id,
        newValue: { stepActivated, readyToActivate, commissionRate: updatedRest.commissionRate },
      });

      broadcast('catalog:updated', { restaurantId: id });
      res.json({ restaurant: updatedRest, verification: formatVerificationDto(updatedVerif) });
    } catch (error) {
      console.error('Restaurant onboarding update error:', error);
      res.status(500).json({ error: 'Unable to update onboarding verification workflow.' });
    }
  });

  // ==========================================================================
  // CUSTOMER MANAGEMENT
  // ==========================================================================

  router.patch('/customers/:id', requireAdmin('customers'), async (req: AdminRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      const [prev] = await db.select().from(users).where(eq(users.id, id)).limit(1);
      if (!prev) return res.status(404).json({ error: 'Customer not found.' });

      const { fullName, phone, isActive, walletBalance } = req.body || {};
      const [updated] = await db
        .update(users)
        .set({
          ...(fullName !== undefined ? { fullName: String(fullName).trim() } : {}),
          ...(phone !== undefined ? { phone: String(phone).trim() } : {}),
          ...(isActive !== undefined ? { isActive: Boolean(isActive) } : {}),
        })
        .where(eq(users.id, id))
        .returning();

      if (walletBalance !== undefined && Number.isFinite(Number(walletBalance))) {
        await db
          .update(customerProfiles)
          .set({ walletBalance: Math.max(0, Number(walletBalance)), updatedAt: new Date() })
          .where(eq(customerProfiles.userId, id));
      }

      await recordAdminAudit({
        req,
        action: isActive !== undefined && isActive !== prev.isActive
          ? isActive
            ? 'activate_customer'
            : 'suspend_customer'
          : 'update_customer',
        entityType: 'customer',
        entityId: id,
        previousValue: { fullName: prev.fullName, phone: prev.phone, isActive: prev.isActive },
        newValue: { fullName: updated.fullName, phone: updated.phone, isActive: updated.isActive, walletBalance },
      });

      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: 'Unable to update customer.' });
    }
  });

  // ==========================================================================
  // RIDER MANAGEMENT
  // ==========================================================================

  router.post('/riders', requireAdmin('riders'), async (req: AdminRequest, res: Response) => {
    try {
      const schema = z.object({
        fullName: z.string().min(2),
        phone: z.string().min(6),
        vehicleType: z.string().default('Motorbike'),
        vehicleNumber: z.string().min(3),
        commissionRate: z.number().min(0).max(0.5).default(0.15),
        approvalStatus: z.enum(['approved', 'pending', 'rejected']).default('approved'),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid rider details.' });

      const [created] = await db
        .insert(riders)
        .values({
          fullName: parsed.data.fullName.trim(),
          phone: parsed.data.phone.trim(),
          vehicleType: parsed.data.vehicleType,
          vehicleNumber: parsed.data.vehicleNumber.trim(),
          commissionRate: parsed.data.commissionRate,
          approvalStatus: parsed.data.approvalStatus,
          isVerified: parsed.data.approvalStatus === 'approved',
          isActive: parsed.data.approvalStatus === 'approved',
          status: parsed.data.approvalStatus === 'approved' ? 'available' : 'offline',
          totalDeliveries: 0,
        })
        .returning();

      await recordAdminAudit({
        req,
        action: 'create_rider',
        entityType: 'rider',
        entityId: created.id,
        newValue: { fullName: created.fullName, vehicleNumber: created.vehicleNumber, commissionRate: created.commissionRate },
      });

      res.status(201).json(created);
    } catch (error) {
      res.status(500).json({ error: 'Unable to create rider.' });
    }
  });

  router.patch('/riders/:id', requireAdmin('riders'), async (req: AdminRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      const [prev] = await db.select().from(riders).where(eq(riders.id, id)).limit(1);
      if (!prev) return res.status(404).json({ error: 'Rider not found.' });

      const { fullName, phone, vehicleType, vehicleNumber, commissionRate, approvalStatus, isActive, status } = req.body || {};
      const patch: Record<string, any> = { updatedAt: new Date() };
      if (fullName !== undefined) patch.fullName = String(fullName).trim();
      if (phone !== undefined) patch.phone = String(phone).trim();
      if (vehicleType !== undefined) patch.vehicleType = String(vehicleType);
      if (vehicleNumber !== undefined) patch.vehicleNumber = String(vehicleNumber).trim();
      if (commissionRate !== undefined) patch.commissionRate = Number(commissionRate);
      if (approvalStatus !== undefined) {
        patch.approvalStatus = approvalStatus;
        patch.isVerified = approvalStatus === 'approved';
        if (approvalStatus !== 'approved') patch.status = 'offline';
      }
      if (isActive !== undefined) {
        patch.isActive = Boolean(isActive);
        if (!isActive) patch.status = 'offline';
      }
      if (status !== undefined) patch.status = status;

      const [updated] = await db.update(riders).set(patch).where(eq(riders.id, id)).returning();

      await recordAdminAudit({
        req,
        action: 'update_rider',
        entityType: 'rider',
        entityId: id,
        previousValue: {
          fullName: prev.fullName,
          approvalStatus: prev.approvalStatus,
          isActive: prev.isActive,
          commissionRate: prev.commissionRate,
        },
        newValue: {
          fullName: updated.fullName,
          approvalStatus: updated.approvalStatus,
          isActive: updated.isActive,
          commissionRate: updated.commissionRate,
        },
      });

      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: 'Unable to update rider.' });
    }
  });

  // ==========================================================================
  // FOOD CATEGORIES & MENU MANAGEMENT
  // ==========================================================================

  router.post('/categories', requireAdmin('menus'), async (req: AdminRequest, res: Response) => {
    try {
      const name = String(req.body?.name || '').trim();
      const imageUrl = String(req.body?.imageUrl || '/src/assets/images/dish_smash_burger_1795293018487.jpg').trim();
      if (name.length < 2) return res.status(400).json({ error: 'Category name is required.' });

      const [created] = await db
        .insert(foodCategories)
        .values({ name, slug: slugify(name), imageUrl, sortOrder: Number(req.body?.sortOrder || 20) })
        .returning();

      await recordAdminAudit({
        req,
        action: 'create_category',
        entityType: 'food_category',
        entityId: created.id,
        newValue: { name: created.name, slug: created.slug },
      });
      broadcast('catalog:updated', { categoryId: created.id });
      res.status(201).json(created);
    } catch (error: any) {
      res.status(400).json({ error: error?.message || 'Unable to create category.' });
    }
  });

  router.patch('/categories/:id', requireAdmin('menus'), async (req: AdminRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      const [prev] = await db.select().from(foodCategories).where(eq(foodCategories.id, id)).limit(1);
      if (!prev) return res.status(404).json({ error: 'Category not found.' });

      const name = req.body?.name ? String(req.body.name).trim() : prev.name;
      const imageUrl = req.body?.imageUrl !== undefined ? String(req.body.imageUrl) : prev.imageUrl;
      const [updated] = await db
        .update(foodCategories)
        .set({ name, slug: slugify(name), imageUrl })
        .where(eq(foodCategories.id, id))
        .returning();

      await recordAdminAudit({
        req,
        action: 'update_category',
        entityType: 'food_category',
        entityId: id,
        previousValue: { name: prev.name },
        newValue: { name: updated.name },
      });
      broadcast('catalog:updated', { categoryId: id });
      res.json(updated);
    } catch (error) {
      res.status(400).json({ error: 'Unable to update category.' });
    }
  });

  router.delete('/categories/:id', requireAdmin('menus'), async (req: AdminRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      const [prev] = await db.select().from(foodCategories).where(eq(foodCategories.id, id)).limit(1);
      if (!prev) return res.status(404).json({ error: 'Category not found.' });
      await db.delete(foodCategories).where(eq(foodCategories.id, id));
      await recordAdminAudit({
        req,
        action: 'delete_category',
        entityType: 'food_category',
        entityId: id,
        previousValue: { name: prev.name },
      });
      broadcast('catalog:updated', { deletedCategoryId: id });
      res.json({ deleted: true });
    } catch (error) {
      res.status(500).json({ error: 'Unable to delete category.' });
    }
  });

  router.post('/menu-items', requireAdmin('menus'), async (req: AdminRequest, res: Response) => {
    try {
      const schema = z.object({
        restaurantId: z.number().int(),
        categoryId: z.number().int().nullable().optional(),
        menuSection: z.string().min(1).default('Signature'),
        name: z.string().min(2),
        description: z.string().min(3),
        imageUrl: z.string().optional().default('/src/assets/images/dish_smash_burger_1795293018487.jpg'),
        basePrice: z.number().positive(),
        discountPercent: z.number().min(0).max(90).default(0),
        isAvailable: z.boolean().default(true),
        isFeatured: z.boolean().default(false),
        isTrending: z.boolean().default(false),
        isVeg: z.boolean().default(false),
        prepTimeMins: z.number().int().min(5).max(120).default(18),
        variants: z.array(z.object({ name: z.string().min(1), priceDelta: z.number() })).optional(),
        addons: z.array(z.object({ name: z.string().min(1), price: z.number().min(0) })).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid menu item.' });
      const d = parsed.data;

      const [created] = await db
        .insert(foodItems)
        .values({
          restaurantId: d.restaurantId,
          categoryId: d.categoryId ?? null,
          menuSection: d.menuSection,
          name: d.name.trim(),
          description: d.description.trim(),
          imageUrl: d.imageUrl || '/src/assets/images/dish_smash_burger_1795293018487.jpg',
          basePrice: d.basePrice,
          discountPercent: d.discountPercent,
          isAvailable: d.isAvailable,
          isFeatured: d.isFeatured,
          isTrending: d.isTrending,
          isVeg: d.isVeg,
          prepTimeMins: d.prepTimeMins,
        })
        .returning();

      if (d.variants && d.variants.length > 0) {
        await db.insert(foodVariants).values(
          d.variants.map((v, i) => ({
            foodItemId: created.id,
            name: v.name.trim(),
            priceDelta: v.priceDelta,
            isDefault: i === 0,
          }))
        );
      }
      if (d.addons && d.addons.length > 0) {
        await db.insert(foodAddons).values(
          d.addons.map((a) => ({
            foodItemId: created.id,
            name: a.name.trim(),
            price: a.price,
            isAvailable: true,
          }))
        );
      }

      await recordAdminAudit({
        req,
        action: 'create_menu_item',
        entityType: 'food_item',
        entityId: created.id,
        newValue: { name: created.name, restaurantId: created.restaurantId, basePrice: created.basePrice },
      });
      broadcast('catalog:updated', { foodItemId: created.id });
      res.status(201).json(created);
    } catch (error) {
      res.status(500).json({ error: 'Unable to create menu item.' });
    }
  });

  router.patch('/menu-items/:id', requireAdmin('menus'), async (req: AdminRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      const [prev] = await db.select().from(foodItems).where(eq(foodItems.id, id)).limit(1);
      if (!prev) return res.status(404).json({ error: 'Menu item not found.' });

      const b = req.body || {};
      const patch: Record<string, any> = {};
      for (const k of [
        'name',
        'description',
        'menuSection',
        'imageUrl',
        'basePrice',
        'discountPercent',
        'isAvailable',
        'isFeatured',
        'isTrending',
        'isVeg',
        'categoryId',
        'prepTimeMins',
      ]) {
        if (b[k] !== undefined) patch[k] = b[k];
      }

      const [updated] = await db.update(foodItems).set(patch).where(eq(foodItems.id, id)).returning();

      if (Array.isArray(b.variants)) {
        await db.delete(foodVariants).where(eq(foodVariants.foodItemId, id));
        if (b.variants.length > 0) {
          await db.insert(foodVariants).values(
            b.variants.map((v: any, idx: number) => ({
              foodItemId: id,
              name: String(v.name),
              priceDelta: Number(v.priceDelta || 0),
              isDefault: idx === 0,
            }))
          );
        }
      }
      if (Array.isArray(b.addons)) {
        await db.delete(foodAddons).where(eq(foodAddons.foodItemId, id));
        if (b.addons.length > 0) {
          await db.insert(foodAddons).values(
            b.addons.map((a: any) => ({
              foodItemId: id,
              name: String(a.name),
              price: Number(a.price || 0),
              isAvailable: true,
            }))
          );
        }
      }

      await recordAdminAudit({
        req,
        action: 'update_menu_item',
        entityType: 'food_item',
        entityId: id,
        previousValue: {
          name: prev.name,
          basePrice: prev.basePrice,
          discountPercent: prev.discountPercent,
          isAvailable: prev.isAvailable,
          isFeatured: prev.isFeatured,
        },
        newValue: {
          name: updated.name,
          basePrice: updated.basePrice,
          discountPercent: updated.discountPercent,
          isAvailable: updated.isAvailable,
          isFeatured: updated.isFeatured,
        },
      });
      broadcast('catalog:updated', { foodItemId: id });
      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: 'Unable to update menu item.' });
    }
  });

  router.delete('/menu-items/:id', requireAdmin('menus'), async (req: AdminRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      const [prev] = await db.select().from(foodItems).where(eq(foodItems.id, id)).limit(1);
      if (!prev) return res.status(404).json({ error: 'Menu item not found.' });
      await db.delete(foodItems).where(eq(foodItems.id, id));
      await recordAdminAudit({
        req,
        action: 'delete_menu_item',
        entityType: 'food_item',
        entityId: id,
        previousValue: { name: prev.name, basePrice: prev.basePrice },
      });
      broadcast('catalog:updated', { deletedItemId: id });
      res.json({ deleted: true });
    } catch (error) {
      res.status(500).json({ error: 'Unable to delete menu item.' });
    }
  });

  // ==========================================================================
  // ORDER MANAGEMENT (ADMIN FULL CONTROL)
  // ==========================================================================

  router.patch('/orders/:id', requireAdmin('orders'), async (req: AdminRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      const [prev] = await db.select().from(orders).where(eq(orders.id, id)).limit(1);
      if (!prev) return res.status(404).json({ error: 'Order not found.' });

      const { status, riderId, cancelReason, deliveryAddress, deliveryInstructions, contactPhone } = req.body || {};

      if ((status === 'cancelled' || status === 'admin_cancelled') && !String(cancelReason || '').trim()) {
        return res.status(400).json({ error: 'A cancellation reason is required to cancel an order.' });
      }
      if (status && status !== prev.status) {
        const { validateOrderStatusTransition } = await import('../lib/orderWorkflow.ts');
        const check = validateOrderStatusTransition(prev.status, String(status), req.admin?.role === 'super_admin');
        if (!check.valid) {
          return res.status(400).json({ error: check.reason || 'Invalid order status transition.' });
        }
      }

      const patch: Record<string, any> = { updatedAt: new Date() };
      if (status !== undefined) patch.status = status;
      if (riderId !== undefined) patch.riderId = riderId === null || riderId === '' ? null : Number(riderId);
      if (cancelReason !== undefined) patch.cancelReason = String(cancelReason).trim();
      if (deliveryAddress !== undefined) patch.deliveryAddress = String(deliveryAddress).trim();
      if (deliveryInstructions !== undefined) patch.deliveryInstructions = String(deliveryInstructions).trim();
      if (contactPhone !== undefined) patch.contactPhone = String(contactPhone).trim();

      const [updated] = await db.update(orders).set(patch).where(eq(orders.id, id)).returning();

      if (status && status !== prev.status) {
        await db.insert(orderStatusHistory).values({
          orderId: id,
          status,
          note:
            status === 'cancelled'
              ? `Cancelled by Master Admin: ${patch.cancelReason}`
              : `Status updated by Master Admin (${req.admin?.username})`,
          actorRole: 'admin',
        });
      }

      if (patch.riderId && patch.riderId !== prev.riderId) {
        await db
          .update(riders)
          .set({ status: 'assigned', updatedAt: new Date() })
          .where(eq(riders.id, patch.riderId));
        await db.insert(orderStatusHistory).values({
          orderId: id,
          status: updated.status,
          note: `Rider #${patch.riderId} assigned by Master Admin`,
          actorRole: 'admin',
        });
      }

      await recordAdminAudit({
        req,
        action: status === 'cancelled' ? 'cancel_order' : 'update_order',
        entityType: 'order',
        entityId: prev.orderNumber,
        previousValue: {
          status: prev.status,
          riderId: prev.riderId,
          deliveryAddress: prev.deliveryAddress,
        },
        newValue: {
          status: updated.status,
          riderId: updated.riderId,
          deliveryAddress: updated.deliveryAddress,
          cancelReason: updated.cancelReason,
        },
      });

      const [enriched] = await enrichOrders([updated]);
      broadcast('order:updated', enriched);
      res.json(enriched);
    } catch (error) {
      console.error('Admin order update error:', error);
      res.status(500).json({ error: 'Unable to update order.' });
    }
  });

  // ==========================================================================
  // FINANCIAL CONTROL, REFUNDS, SETTLEMENTS, PAYOUTS & CSV EXPORT
  // ==========================================================================

  router.patch('/refunds/:id', requireAdmin('finance'), async (req: AdminRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      const status = String(req.body?.status || '');
      const adminNote = String(req.body?.adminNote || '');
      if (!['approved', 'rejected', 'processed'].includes(status)) {
        return res.status(400).json({ error: 'Invalid refund status.' });
      }

      const [existing] = await db.select().from(refunds).where(eq(refunds.id, id)).limit(1);
      if (!existing) return res.status(404).json({ error: 'Refund not found.' });

      const [updated] = await db
        .update(refunds)
        .set({ status, adminNote })
        .where(eq(refunds.id, id))
        .returning();

      if (status === 'approved' && existing.status !== 'approved' && existing.userId) {
        await db
          .update(customerProfiles)
          .set({
            walletBalance: sql`${customerProfiles.walletBalance} + ${existing.amount}`,
            updatedAt: new Date(),
          })
          .where(eq(customerProfiles.userId, existing.userId));
        await db
          .update(orders)
          .set({ paymentStatus: 'refunded', updatedAt: new Date() })
          .where(eq(orders.id, existing.orderId));
        await db.insert(notifications).values({
          userId: existing.userId,
          title: 'Refund Credited to Wallet',
          body: `৳${existing.amount} has been credited to your wallet for Order #${existing.orderId}.`,
          type: 'refund',
        });
      }

      await recordAdminAudit({
        req,
        action: `refund_${status}`,
        entityType: 'refund',
        entityId: id,
        previousValue: { status: existing.status },
        newValue: { status, amount: existing.amount, adminNote },
      });

      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: 'Unable to process refund.' });
    }
  });

  // Structured Refund Calculation & Issuance (writes refunds + financial_transactions ledger)
  router.post('/refunds/calculate-and-issue', requireAdmin('finance'), async (req: AdminRequest, res: Response) => {
    try {
      const schema = z.object({
        orderId: z.number().int(),
        refundType: z.enum(['full', 'partial', 'item_level', 'delivery_fee']),
        fundingSource: z.enum(['platform', 'restaurant', 'split']),
        requestedAmount: z.number().nonnegative().optional(),
        refundItems: z.array(z.object({ itemName: z.string(), unitPrice: z.number().nonnegative(), quantity: z.number().int().positive() })).optional(),
        includeDeliveryFee: z.boolean().default(false),
        platformSplitPercent: z.number().min(0).max(100).default(50),
        reason: z.string().min(4).max(300),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid refund calculation payload.' });
      }
      const d = parsed.data;

      const [order] = await db.select().from(orders).where(eq(orders.id, d.orderId)).limit(1);
      if (!order) return res.status(404).json({ error: 'Order not found.' });

      const existingRefunds = await db
        .select()
        .from(refunds)
        .where(and(eq(refunds.orderId, order.id), ne(refunds.status, 'rejected')));
      const alreadyRefunded = existingRefunds.reduce((s, r) => s + Number(r.amount), 0);

      const calc = calculateRefund({
        orderCustomerPayable: order.totalAmount,
        orderDeliveryFee: order.deliveryFee,
        alreadyRefundedAmount: alreadyRefunded,
        refundType: d.refundType,
        fundingSource: d.fundingSource,
        requestedAmount: d.requestedAmount,
        refundItems: d.refundItems,
        includeDeliveryFee: d.includeDeliveryFee,
        platformSplitPercent: d.platformSplitPercent,
      });

      if (calc.totalRefundAmount <= 0) {
        return res.status(400).json({ error: 'Calculated refund amount is ৳0.00 (order may already be fully refunded).' });
      }

      const [created] = await db
        .insert(refunds)
        .values({
          orderId: order.id,
          userId: order.customerId,
          amount: calc.totalRefundAmount,
          refundType: calc.refundType,
          fundingSource: calc.fundingSource,
          platformFundedAmount: calc.platformFundedAmount.toFixed(2),
          restaurantFundedAmount: calc.restaurantFundedAmount.toFixed(2),
          deliveryFeeRefunded: calc.deliveryFeeRefunded.toFixed(2),
          itemsJson: (d.refundItems ?? []).map((item) => ({
            itemName: item.itemName,
            quantity: item.quantity,
            amount: Number((item.unitPrice * item.quantity).toFixed(2)),
          })),
          reason: d.reason,
          status: 'processed',
          approvedByAdminId: req.admin!.id,
          processedAt: new Date(),
          adminNote: `Issued by ${req.admin!.username} (${calc.fundingSource}-funded)`,
        })
        .returning();

      if (order.customerId) {
        await db
          .update(customerProfiles)
          .set({
            walletBalance: sql`${customerProfiles.walletBalance} + ${calc.totalRefundAmount}`,
            updatedAt: new Date(),
          })
          .where(eq(customerProfiles.userId, order.customerId));

        await db.insert(notifications).values({
          userId: order.customerId,
          title: `Refund Processed (${order.orderNumber})`,
          body: `৳${calc.totalRefundAmount.toFixed(2)} (${calc.refundType.replace(/_/g, ' ')}) credited to your wallet.`,
          type: 'refund',
        });
      }

      if (calc.totalRefundAmount >= calc.refundableCap) {
        await db
          .update(orders)
          .set({ paymentStatus: 'refunded', updatedAt: new Date() })
          .where(eq(orders.id, order.id));
      }

      // Record immutable ledger entries in financial_transactions
      const ledgerRows: (typeof financialTransactions.$inferInsert)[] = [];
      if (calc.platformFundedAmount > 0) {
        ledgerRows.push({
          transactionRef: `REF-PLAT-${created.id}-${Date.now()}`,
          orderId: order.id,
          restaurantId: order.restaurantId,
          refundId: created.id,
          entryType: 'refund_platform',
          direction: 'debit',
          amount: calc.platformFundedAmount.toFixed(2),
          fundingSource: 'platform',
          description: `Platform-funded ${calc.refundType} refund on ${order.orderNumber}: ${d.reason}`,
        });
      }
      if (calc.restaurantFundedAmount > 0) {
        ledgerRows.push({
          transactionRef: `REF-REST-${created.id}-${Date.now()}`,
          orderId: order.id,
          restaurantId: order.restaurantId,
          refundId: created.id,
          entryType: 'refund_restaurant',
          direction: 'debit',
          amount: calc.restaurantFundedAmount.toFixed(2),
          fundingSource: 'restaurant',
          description: `Restaurant-funded ${calc.refundType} refund on ${order.orderNumber}: ${d.reason}`,
        });
      }
      if (ledgerRows.length > 0) {
        await db.insert(financialTransactions).values(ledgerRows);
      }

      await recordAdminAudit({
        req,
        action: 'issue_structured_refund',
        entityType: 'refund',
        entityId: created.id,
        newValue: {
          orderNumber: order.orderNumber,
          refundType: calc.refundType,
          fundingSource: calc.fundingSource,
          totalRefundAmount: calc.totalRefundAmount,
          platformFundedAmount: calc.platformFundedAmount,
          restaurantFundedAmount: calc.restaurantFundedAmount,
        },
      });

      res.status(201).json({ refund: created, calculation: calc });
    } catch (error) {
      console.error('Structured refund error:', error);
      res.status(500).json({ error: 'Unable to calculate and issue refund.' });
    }
  });

  router.post('/settlements', requireAdmin('finance'), async (req: AdminRequest, res: Response) => {
    try {
      const restaurantId = Number(req.body?.restaurantId);
      const periodLabel = String(req.body?.periodLabel || `Cycle ${new Date().toLocaleDateString()}`).trim();
      const [rest] = await db.select().from(restaurants).where(eq(restaurants.id, restaurantId)).limit(1);
      if (!rest) return res.status(404).json({ error: 'Restaurant not found.' });

      const restOrders = await db
        .select()
        .from(orders)
        .where(and(eq(orders.restaurantId, restaurantId), ne(orders.status, 'cancelled')));
      const grossSales = Math.round(restOrders.reduce((s, o) => s + o.subtotal, 0));
      const commissionAmount = Math.round(grossSales * rest.commissionRate);
      const netPayout = Math.max(0, grossSales - commissionAmount);

      const [created] = await db
        .insert(restaurantSettlements)
        .values({ restaurantId, periodLabel, grossSales, commissionAmount, netPayout, status: 'scheduled' })
        .returning();

      await recordAdminAudit({
        req,
        action: 'create_restaurant_settlement',
        entityType: 'settlement',
        entityId: created.id,
        newValue: { restaurantName: rest.name, grossSales, commissionAmount, netPayout },
      });

      res.status(201).json(created);
    } catch (error) {
      res.status(500).json({ error: 'Unable to create settlement.' });
    }
  });

  router.patch('/settlements/:id', requireAdmin('finance'), async (req: AdminRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      const status = String(req.body?.status || 'paid');
      const [prev] = await db.select().from(restaurantSettlements).where(eq(restaurantSettlements.id, id)).limit(1);
      if (!prev) return res.status(404).json({ error: 'Settlement not found.' });

      const [updated] = await db
        .update(restaurantSettlements)
        .set({ status })
        .where(eq(restaurantSettlements.id, id))
        .returning();

      await recordAdminAudit({
        req,
        action: 'update_settlement_status',
        entityType: 'settlement',
        entityId: id,
        previousValue: { status: prev.status },
        newValue: { status: updated.status, netPayout: updated.netPayout },
      });
      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: 'Unable to update settlement.' });
    }
  });

  router.post('/rider-payouts', requireAdmin('finance'), async (req: AdminRequest, res: Response) => {
    try {
      const riderId = Number(req.body?.riderId);
      const periodLabel = String(req.body?.periodLabel || `Payout ${new Date().toLocaleDateString()}`).trim();
      const [rider] = await db.select().from(riders).where(eq(riders.id, riderId)).limit(1);
      if (!rider) return res.status(404).json({ error: 'Rider not found.' });

      const earningsRows = await db.select().from(riderEarnings).where(eq(riderEarnings.riderId, riderId));
      const grossEarnings = Math.round(
        earningsRows.reduce((s, e) => s + e.totalAmount, 0) || rider.totalDeliveries * 55
      );
      const commissionDeducted = Math.round(grossEarnings * (rider.commissionRate || 0.15));
      const netPayout = Math.max(0, grossEarnings - commissionDeducted);

      const [created] = await db
        .insert(riderPayouts)
        .values({
          riderId,
          periodLabel,
          deliveriesCount: earningsRows.length || rider.totalDeliveries,
          grossEarnings,
          commissionDeducted,
          netPayout,
          status: 'scheduled',
        })
        .returning();

      await recordAdminAudit({
        req,
        action: 'create_rider_payout',
        entityType: 'rider_payout',
        entityId: created.id,
        newValue: { riderName: rider.fullName, grossEarnings, netPayout },
      });
      res.status(201).json(created);
    } catch (error) {
      res.status(500).json({ error: 'Unable to create rider payout.' });
    }
  });

  router.patch('/rider-payouts/:id', requireAdmin('finance'), async (req: AdminRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      const status = String(req.body?.status || 'paid');
      const [prev] = await db.select().from(riderPayouts).where(eq(riderPayouts.id, id)).limit(1);
      if (!prev) return res.status(404).json({ error: 'Rider payout not found.' });

      const [updated] = await db
        .update(riderPayouts)
        .set({ status })
        .where(eq(riderPayouts.id, id))
        .returning();

      await recordAdminAudit({
        req,
        action: 'update_rider_payout',
        entityType: 'rider_payout',
        entityId: id,
        previousValue: { status: prev.status },
        newValue: { status: updated.status, netPayout: updated.netPayout },
      });
      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: 'Unable to update rider payout.' });
    }
  });

  router.get('/reports/financial.csv', requireAdmin('finance'), async (req: AdminRequest, res: Response) => {
    try {
      const [allOrders, allRests] = await Promise.all([
        db.select().from(orders).orderBy(desc(orders.createdAt)),
        db.select().from(restaurants),
      ]);
      const restMap = new Map(allRests.map((r) => [r.id, r]));

      const header = [
        'Order Number',
        'Date',
        'Restaurant',
        'Customer',
        'Status',
        'Payment Method',
        'Payment Status',
        'Subtotal (BDT)',
        'Delivery Fee',
        'Service Fee',
        'Tax',
        'Discount',
        'Total (BDT)',
        'Commission Rate',
        'Platform Commission',
      ].join(',');

      const lines = allOrders.map((o) => {
        const r = restMap.get(o.restaurantId);
        const rate = r?.commissionRate ?? 0.18;
        const comm = o.status === 'cancelled' ? 0 : Math.round(o.subtotal * rate);
        const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
        return [
          esc(o.orderNumber),
          esc(o.createdAt.toISOString()),
          esc(r?.name ?? ''),
          esc(o.customerName),
          esc(o.status),
          esc(o.paymentMethod),
          esc(o.paymentStatus),
          o.subtotal,
          o.deliveryFee,
          o.serviceFee,
          o.taxAmount,
          o.discountAmount,
          o.totalAmount,
          rate,
          comm,
        ].join(',');
      });

      await recordAdminAudit({
        req,
        action: 'export_financial_report',
        entityType: 'report',
        entityId: 'financial_csv',
        details: { rowCount: allOrders.length },
      });

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="food-express-financial-report.csv"');
      res.send([header, ...lines].join('\n'));
    } catch (error) {
      res.status(500).json({ error: 'Unable to export financial report.' });
    }
  });

  // ==========================================================================
  // MARKETING CONTROL (COUPONS, BANNERS, BROADCAST NOTIFICATIONS)
  // ==========================================================================

  router.post('/coupons', requireAdmin('marketing'), async (req: AdminRequest, res: Response) => {
    try {
      const schema = z.object({
        code: z.string().min(3),
        title: z.string().min(2),
        description: z.string().min(2),
        discountType: z.enum(['percentage', 'fixed', 'free_delivery']).default('percentage'),
        discountValue: z.number().min(0),
        minOrderAmount: z.number().min(0).default(250),
        maxDiscount: z.number().min(0).default(150),
        firstOrderOnly: z.boolean().default(false),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid coupon details.' });

      const [created] = await db
        .insert(coupons)
        .values({ ...parsed.data, code: parsed.data.code.trim().toUpperCase(), isActive: true })
        .returning();

      await recordAdminAudit({
        req,
        action: 'create_coupon',
        entityType: 'coupon',
        entityId: created.code,
        newValue: { code: created.code, discountType: created.discountType, discountValue: created.discountValue },
      });
      broadcast('catalog:updated', { couponId: created.id });
      res.status(201).json(created);
    } catch (error: any) {
      res.status(400).json({ error: error?.message || 'Unable to create coupon.' });
    }
  });

  router.patch('/coupons/:id', requireAdmin('marketing'), async (req: AdminRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      const [prev] = await db.select().from(coupons).where(eq(coupons.id, id)).limit(1);
      if (!prev) return res.status(404).json({ error: 'Coupon not found.' });

      const [updated] = await db
        .update(coupons)
        .set({
          ...(req.body?.isActive !== undefined ? { isActive: Boolean(req.body.isActive) } : {}),
          ...(req.body?.discountValue !== undefined ? { discountValue: Number(req.body.discountValue) } : {}),
          ...(req.body?.minOrderAmount !== undefined ? { minOrderAmount: Number(req.body.minOrderAmount) } : {}),
        })
        .where(eq(coupons.id, id))
        .returning();

      await recordAdminAudit({
        req,
        action: 'update_coupon',
        entityType: 'coupon',
        entityId: prev.code,
        previousValue: { isActive: prev.isActive, discountValue: prev.discountValue },
        newValue: { isActive: updated.isActive, discountValue: updated.discountValue },
      });
      broadcast('catalog:updated', { couponId: id });
      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: 'Unable to update coupon.' });
    }
  });

  router.delete('/coupons/:id', requireAdmin('marketing'), async (req: AdminRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      const [prev] = await db.select().from(coupons).where(eq(coupons.id, id)).limit(1);
      if (!prev) return res.status(404).json({ error: 'Coupon not found.' });
      await db.delete(coupons).where(eq(coupons.id, id));
      await recordAdminAudit({
        req,
        action: 'delete_coupon',
        entityType: 'coupon',
        entityId: prev.code,
        previousValue: { code: prev.code },
      });
      broadcast('catalog:updated', { deletedCouponId: id });
      res.json({ deleted: true });
    } catch (error) {
      res.status(500).json({ error: 'Unable to delete coupon.' });
    }
  });

  router.post('/promotions', requireAdmin('marketing'), async (req: AdminRequest, res: Response) => {
    try {
      const schema = z.object({
        title: z.string().min(3),
        subtitle: z.string().min(3),
        badgeText: z.string().min(2).default('Featured Offer'),
        couponCode: z.string().nullable().optional(),
        imageUrl: z.string().optional().default('/src/assets/images/hero_food_feast_1795293016715.jpg'),
        targetCategory: z.string().nullable().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid banner fields.' });

      const [created] = await db
        .insert(promotions)
        .values({
          title: parsed.data.title.trim(),
          subtitle: parsed.data.subtitle.trim(),
          badgeText: parsed.data.badgeText.trim(),
          couponCode: parsed.data.couponCode?.trim().toUpperCase() || null,
          imageUrl: parsed.data.imageUrl || '/src/assets/images/hero_food_feast_1795293016715.jpg',
          targetCategory: parsed.data.targetCategory || null,
          isActive: true,
        })
        .returning();

      await recordAdminAudit({
        req,
        action: 'create_promotion_banner',
        entityType: 'promotion',
        entityId: created.id,
        newValue: { title: created.title, couponCode: created.couponCode },
      });
      broadcast('catalog:updated', { promotionId: created.id });
      res.status(201).json(created);
    } catch (error) {
      res.status(500).json({ error: 'Unable to create banner.' });
    }
  });

  router.patch('/promotions/:id', requireAdmin('marketing'), async (req: AdminRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      const [prev] = await db.select().from(promotions).where(eq(promotions.id, id)).limit(1);
      if (!prev) return res.status(404).json({ error: 'Promotion not found.' });

      const [updated] = await db
        .update(promotions)
        .set({
          ...(req.body?.isActive !== undefined ? { isActive: Boolean(req.body.isActive) } : {}),
          ...(req.body?.title !== undefined ? { title: String(req.body.title).trim() } : {}),
          ...(req.body?.subtitle !== undefined ? { subtitle: String(req.body.subtitle).trim() } : {}),
        })
        .where(eq(promotions.id, id))
        .returning();

      await recordAdminAudit({
        req,
        action: 'update_promotion_banner',
        entityType: 'promotion',
        entityId: id,
        previousValue: { isActive: prev.isActive, title: prev.title },
        newValue: { isActive: updated.isActive, title: updated.title },
      });
      broadcast('catalog:updated', { promotionId: id });
      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: 'Unable to update promotion.' });
    }
  });

  router.delete('/promotions/:id', requireAdmin('marketing'), async (req: AdminRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      const [prev] = await db.select().from(promotions).where(eq(promotions.id, id)).limit(1);
      if (!prev) return res.status(404).json({ error: 'Promotion not found.' });
      await db.delete(promotions).where(eq(promotions.id, id));
      await recordAdminAudit({
        req,
        action: 'delete_promotion_banner',
        entityType: 'promotion',
        entityId: id,
        previousValue: { title: prev.title },
      });
      broadcast('catalog:updated', { deletedPromotionId: id });
      res.json({ deleted: true });
    } catch (error) {
      res.status(500).json({ error: 'Unable to delete banner.' });
    }
  });

  router.post('/notifications/broadcast', requireAdmin('marketing'), async (req: AdminRequest, res: Response) => {
    try {
      const title = String(req.body?.title || '').trim();
      const body = String(req.body?.body || '').trim();
      const type = String(req.body?.type || 'promo');
      if (title.length < 3 || body.length < 4) {
        return res.status(400).json({ error: 'Notification title and message are required.' });
      }

      const targetUsers = await db.select({ id: users.id }).from(users).where(eq(users.isActive, true));
      if (targetUsers.length > 0) {
        await db.insert(notifications).values(
          targetUsers.map((u) => ({ userId: u.id, title, body, type }))
        );
      }

      await recordAdminAudit({
        req,
        action: 'broadcast_notification',
        entityType: 'notification',
        entityId: 'broadcast',
        newValue: { title, body, recipientCount: targetUsers.length },
      });
      broadcast('notification:broadcast', { title, body, type });
      res.json({ sentCount: targetUsers.length });
    } catch (error) {
      res.status(500).json({ error: 'Unable to send notifications.' });
    }
  });

  // ==========================================================================
  // PLATFORM SETTINGS, DELIVERY ZONES & ADMIN ACCOUNTS (RBAC)
  // ==========================================================================

  router.patch('/settings', requireAdmin('settings'), async (req: AdminRequest, res: Response) => {
    try {
      const prev = await getOrCreatePlatformSettings();
      const b = req.body || {};
      const allowed = [
        'platformName',
        'logoUrl',
        'primaryColor',
        'accentColor',
        'contactEmail',
        'contactPhone',
        'supportEmail',
        'supportPhone',
        'supportHours',
        'businessAddress',
        'currencySymbol',
        'defaultMinOrder',
        'defaultDeliveryFee',
        'serviceCharge',
        'platformFeePercent',
        'taxPercent',
        'defaultDeliveryRadiusKm',
        'enabledPaymentMethodsJson',
        'featuresJson',
        'sessionTimeoutMinutes',
        'maxLoginAttempts',
        'lockoutMinutes',
      ];
      const patch: Record<string, any> = { updatedAt: new Date() };
      for (const k of allowed) {
        if (b[k] !== undefined) patch[k] = b[k];
      }

      const [updated] = await db
        .update(platformSettings)
        .set(patch)
        .where(eq(platformSettings.id, prev.id))
        .returning();

      await recordAdminAudit({
        req,
        action: 'update_platform_settings',
        entityType: 'platform_settings',
        entityId: prev.id,
        previousValue: {
          platformName: prev.platformName,
          primaryColor: prev.primaryColor,
          defaultDeliveryFee: prev.defaultDeliveryFee,
          serviceCharge: prev.serviceCharge,
          taxPercent: prev.taxPercent,
          enabledPaymentMethodsJson: prev.enabledPaymentMethodsJson,
        },
        newValue: {
          platformName: updated.platformName,
          primaryColor: updated.primaryColor,
          defaultDeliveryFee: updated.defaultDeliveryFee,
          serviceCharge: updated.serviceCharge,
          taxPercent: updated.taxPercent,
          enabledPaymentMethodsJson: updated.enabledPaymentMethodsJson,
        },
      });

      broadcast('settings:updated', updated);
      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: 'Unable to save platform settings.' });
    }
  });

  router.post('/zones', requireAdmin('settings'), async (req: AdminRequest, res: Response) => {
    try {
      const schema = z.object({
        name: z.string().min(2),
        city: z.string().default('Dhaka'),
        centerLat: z.number(),
        centerLng: z.number(),
        radiusKm: z.number().min(1).max(50).default(6),
        baseDeliveryFee: z.number().min(0).default(45),
        perKmFee: z.number().min(0).default(10),
        minOrderAmount: z.number().min(0).default(150),
        taxRate: z.number().min(0).max(0.3).default(0.05),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid delivery zone details.' });

      const [created] = await db.insert(deliveryZones).values(parsed.data).returning();
      await recordAdminAudit({
        req,
        action: 'create_delivery_zone',
        entityType: 'delivery_zone',
        entityId: created.id,
        newValue: { name: created.name, baseDeliveryFee: created.baseDeliveryFee, radiusKm: created.radiusKm },
      });
      broadcast('catalog:updated', { zoneId: created.id });
      res.status(201).json(created);
    } catch (error: any) {
      res.status(400).json({ error: error?.message || 'Unable to create zone.' });
    }
  });

  router.patch('/zones/:id', requireAdmin('settings'), async (req: AdminRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      const [prev] = await db.select().from(deliveryZones).where(eq(deliveryZones.id, id)).limit(1);
      if (!prev) return res.status(404).json({ error: 'Zone not found.' });

      const b = req.body || {};
      const [updated] = await db
        .update(deliveryZones)
        .set({
          ...(b.baseDeliveryFee !== undefined ? { baseDeliveryFee: Number(b.baseDeliveryFee) } : {}),
          ...(b.perKmFee !== undefined ? { perKmFee: Number(b.perKmFee) } : {}),
          ...(b.minOrderAmount !== undefined ? { minOrderAmount: Number(b.minOrderAmount) } : {}),
          ...(b.radiusKm !== undefined ? { radiusKm: Number(b.radiusKm) } : {}),
          ...(b.taxRate !== undefined ? { taxRate: Number(b.taxRate) } : {}),
          ...(b.isActive !== undefined ? { isActive: Boolean(b.isActive) } : {}),
        })
        .where(eq(deliveryZones.id, id))
        .returning();

      await recordAdminAudit({
        req,
        action: 'update_delivery_zone',
        entityType: 'delivery_zone',
        entityId: id,
        previousValue: {
          baseDeliveryFee: prev.baseDeliveryFee,
          minOrderAmount: prev.minOrderAmount,
          radiusKm: prev.radiusKm,
          isActive: prev.isActive,
        },
        newValue: {
          baseDeliveryFee: updated.baseDeliveryFee,
          minOrderAmount: updated.minOrderAmount,
          radiusKm: updated.radiusKm,
          isActive: updated.isActive,
        },
      });
      broadcast('catalog:updated', { zoneId: id });
      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: 'Unable to update delivery zone.' });
    }
  });

  // Delivery Pricing Rules (Road-Distance Tariff CRUD)
  router.get('/pricing-rules', requireAdmin('settings'), async (_req: AdminRequest, res: Response) => {
    try {
      await ensureSeeded();
      const rows = await db
        .select()
        .from(deliveryPricingRules)
        .orderBy(deliveryPricingRules.id);
      res.json(rows.map(formatPricingRuleDto));
    } catch (error) {
      res.status(500).json({ error: 'Unable to load delivery pricing rules.' });
    }
  });

  router.put('/pricing-rules/:id', requireAdmin('settings'), async (req: AdminRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      const [prev] = await db.select().from(deliveryPricingRules).where(eq(deliveryPricingRules.id, id)).limit(1);
      if (!prev) return res.status(404).json({ error: 'Pricing rule not found.' });

      const schema = z.object({
        ruleName: z.string().min(2).max(100).optional(),
        baseFee: z.number().min(0).optional(),
        includedDistanceKm: z.number().min(0).max(20).optional(),
        perKmRate: z.number().min(0).optional(),
        minDeliveryFee: z.number().min(0).optional(),
        maxDeliveryFee: z.number().min(0).optional(),
        zoneSurcharge: z.number().min(0).optional(),
        freeDeliveryThreshold: z.number().min(0).optional(),
        maxDeliveryRadiusKm: z.number().min(1).max(50).optional(),
        riderBasePay: z.number().min(0).optional(),
        riderPerKmPay: z.number().min(0).optional(),
        isActive: z.boolean().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid delivery pricing rule parameters.' });

      const d = parsed.data;
      const patch: Record<string, any> = { updatedAt: new Date() };
      if (d.ruleName !== undefined) patch.name = d.ruleName;
      if (d.baseFee !== undefined) patch.baseDeliveryFee = d.baseFee.toFixed(2);
      if (d.perKmRate !== undefined) patch.perKmRate = d.perKmRate.toFixed(2);
      if (d.minDeliveryFee !== undefined) patch.minDeliveryFee = d.minDeliveryFee.toFixed(2);
      if (d.maxDeliveryFee !== undefined) patch.maxDeliveryFee = d.maxDeliveryFee.toFixed(2);
      if (d.zoneSurcharge !== undefined) patch.zoneSurcharge = d.zoneSurcharge.toFixed(2);
      if (d.freeDeliveryThreshold !== undefined) patch.freeDeliveryThreshold = d.freeDeliveryThreshold.toFixed(2);
      if (d.riderBasePay !== undefined) patch.riderBasePay = d.riderBasePay.toFixed(2);
      if (d.riderPerKmPay !== undefined) patch.riderPerKmRate = d.riderPerKmPay.toFixed(2);
      if (d.isActive !== undefined) patch.isActive = d.isActive;

      const [updated] = await db
        .update(deliveryPricingRules)
        .set(patch)
        .where(eq(deliveryPricingRules.id, id))
        .returning();

      await recordAdminAudit({
        req,
        action: 'update_delivery_pricing_rule',
        entityType: 'delivery_pricing_rule',
        entityId: id,
        previousValue: { baseDeliveryFee: prev.baseDeliveryFee, perKmRate: prev.perKmRate, minDeliveryFee: prev.minDeliveryFee, maxDeliveryFee: prev.maxDeliveryFee },
        newValue: { baseDeliveryFee: updated.baseDeliveryFee, perKmRate: updated.perKmRate, minDeliveryFee: updated.minDeliveryFee, maxDeliveryFee: updated.maxDeliveryFee },
      });

      res.json(formatPricingRuleDto(updated));
    } catch (error) {
      res.status(500).json({ error: 'Unable to update delivery pricing rule.' });
    }
  });

  // Additional Admin Accounts & Granular Permissions (Super Admin / admins permission)
  router.post('/accounts', requireAdmin('admins'), async (req: AdminRequest, res: Response) => {
    try {
      const actor = req.admin!;
      const schema = z.object({
        fullName: z.string().min(2),
        email: z.string().email(),
        username: z.string().min(3).regex(/^[a-zA-Z0-9._-]+$/),
        password: z.string().min(8),
        role: z.enum(['super_admin', 'admin', 'operations', 'finance', 'support']).default('admin'),
        permissions: z.array(z.string()).default([]),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid admin account.' });

      if (parsed.data.role === 'super_admin' && actor.role !== 'super_admin') {
        return res.status(403).json({ error: 'Only a Super Admin can create another Super Admin.' });
      }
      const passErr = validateStrongPassword(parsed.data.password);
      if (passErr) return res.status(400).json({ error: passErr });

      const cleanPerms =
        parsed.data.role === 'super_admin'
          ? [...ADMIN_PERMISSIONS]
          : parsed.data.permissions.filter((p) => (ADMIN_PERMISSIONS as readonly string[]).includes(p));

      const [created] = await db
        .insert(adminAccounts)
        .values({
          fullName: parsed.data.fullName.trim(),
          email: parsed.data.email.trim().toLowerCase(),
          username: parsed.data.username.trim().toLowerCase(),
          passwordHash: hashPassword(parsed.data.password),
          role: parsed.data.role,
          permissionsJson: cleanPerms,
          isActive: true,
        })
        .returning({
          id: adminAccounts.id,
          email: adminAccounts.email,
          username: adminAccounts.username,
          fullName: adminAccounts.fullName,
          role: adminAccounts.role,
          permissionsJson: adminAccounts.permissionsJson,
          isActive: adminAccounts.isActive,
        });

      await recordAdminAudit({
        req,
        action: 'create_admin_account',
        entityType: 'admin_account',
        entityId: created.id,
        newValue: { email: created.email, role: created.role, permissions: cleanPerms },
      });

      res.status(201).json(created);
    } catch (error: any) {
      res.status(400).json({ error: error?.message || 'Unable to create admin account.' });
    }
  });

  router.patch('/accounts/:id', requireAdmin('admins'), async (req: AdminRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      const actor = req.admin!;
      const [prev] = await db.select().from(adminAccounts).where(eq(adminAccounts.id, id)).limit(1);
      if (!prev) return res.status(404).json({ error: 'Admin account not found.' });
      if (prev.role === 'super_admin' && actor.role !== 'super_admin') {
        return res.status(403).json({ error: 'Only a Super Admin can modify a Super Admin account.' });
      }

      const { role, permissions, isActive } = req.body || {};
      const patch: Record<string, any> = { updatedAt: new Date() };
      if (role !== undefined && actor.role === 'super_admin') patch.role = role;
      if (Array.isArray(permissions)) {
        patch.permissionsJson = permissions.filter((p: string) =>
          (ADMIN_PERMISSIONS as readonly string[]).includes(p)
        );
      }
      if (isActive !== undefined && id !== actor.id) patch.isActive = Boolean(isActive);

      const [updated] = await db
        .update(adminAccounts)
        .set(patch)
        .where(eq(adminAccounts.id, id))
        .returning({
          id: adminAccounts.id,
          email: adminAccounts.email,
          username: adminAccounts.username,
          fullName: adminAccounts.fullName,
          role: adminAccounts.role,
          permissionsJson: adminAccounts.permissionsJson,
          isActive: adminAccounts.isActive,
        });

      if (patch.isActive === false) {
        await db.update(adminSessions).set({ revokedAt: new Date() }).where(eq(adminSessions.adminId, id));
      }

      await recordAdminAudit({
        req,
        action: 'update_admin_permissions',
        entityType: 'admin_account',
        entityId: id,
        previousValue: { role: prev.role, permissions: prev.permissionsJson, isActive: prev.isActive },
        newValue: { role: updated.role, permissions: updated.permissionsJson, isActive: updated.isActive },
      });

      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: 'Unable to update admin account.' });
    }
  });

  // ==========================================================================
  // AI FRAUD & RISK SCAN (ADMIN AUTHORIZED)
  // ==========================================================================

  router.post('/ai/fraud-check', requireAdmin('orders'), async (req: AdminRequest, res: Response) => {
    try {
      const recentOrders = await db.select().from(orders).orderBy(desc(orders.createdAt)).limit(15);
      const audit = await runFraudAudit(
        recentOrders.map((o) => ({
          orderNumber: o.orderNumber,
          customerName: o.customerName,
          totalAmount: o.totalAmount,
          paymentMethod: o.paymentMethod,
          paymentStatus: o.paymentStatus,
          status: o.status,
          deliveryArea: o.deliveryArea,
        }))
      );
      await recordAdminAudit({
        req,
        action: 'run_ai_fraud_scan',
        entityType: 'orders',
        entityId: 'recent_15',
        details: { flaggedCount: audit.flaggedOrders.length },
      });
      res.json(audit);
    } catch (error: any) {
      res.status(502).json({ error: error?.message || 'AI fraud scan unavailable.' });
    }
  });

  return router;
}
