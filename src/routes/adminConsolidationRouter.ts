import { Router, Response } from 'express';
import { and, desc, eq, gte, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  adminNotifications,
  auditLogs,
  cateringOrders,
  corporateAccounts,
  deliveryZones,
  eventBookings,
  financialTransactions,
  foodRescueListings,
  inventoryItems,
  martOrders,
  martProducts,
  martVendors,
  notifications,
  orders,
  orderStatusHistory,
  partnerApplications,
  partnerCategories,
  partnerDocuments,
  paymentVouchers,
  refunds,
  restaurants,
  restaurantSettlements,
  reviews,
  riderAssignments,
  riderAttendance,
  riderEarnings,
  riders,
  supportTickets,
  users,
} from '../db/schema.ts';
import { AdminRequest, recordAdminAudit, requireAdmin } from '../lib/adminAuth.ts';
import {
  calculateRiderEarningLineNet,
  calculateRiderEarningsSummary,
} from '../lib/financialEngine.ts';
import { haversineKm } from '../lib/orderWorkflow.ts';
import { ensureSeeded } from '../db/seed.ts';

type BroadcastFn = (event: string, payload: unknown) => void;
type HydrateOrdersFn = (rows: (typeof orders.$inferSelect)[]) => Promise<any[]>;

export async function createAdminNotification(
  broadcast: BroadcastFn,
  params: {
    category: 'new_order' | 'rider_alert' | 'partner_application' | 'refund_request' | 'system';
    title: string;
    body: string;
    orderId?: number | null;
    orderNumber?: string | null;
    entityType?: string;
    entityId?: string | number;
    payload?: Record<string, unknown>;
  }
) {
  try {
    const [created] = await db
      .insert(adminNotifications)
      .values({
        category: params.category,
        title: params.title,
        body: params.body,
        orderId: params.orderId ?? null,
        orderNumber: params.orderNumber ?? null,
        entityType: params.entityType ?? (params.orderId ? 'order' : 'system'),
        entityId: params.entityId !== undefined ? String(params.entityId) : params.orderId ? String(params.orderId) : '',
        payloadJson: params.payload ?? {},
        isRead: false,
      })
      .returning();

    broadcast('admin:notification', created);
    return created;
  } catch (err) {
    console.error('Failed to persist admin notification:', err);
    return null;
  }
}

function generateCode(prefix: string): string {
  const year = new Date().getFullYear();
  const rand = Math.floor(100000 + Math.random() * 899999);
  return `${prefix}-${year}-${rand}`;
}

export function createAdminConsolidationRouter(
  broadcast: BroadcastFn,
  hydrateOrders: HydrateOrdersFn
): Router {
  const router = Router();

  // ==========================================================================
  // 1. PERSISTENT REAL-TIME ADMIN NOTIFICATIONS
  // ==========================================================================

  router.get('/notifications', requireAdmin(), async (req: AdminRequest, res: Response) => {
    try {
      const category = typeof req.query.category === 'string' ? req.query.category : undefined;
      const unreadOnly = req.query.unreadOnly === 'true';

      const conditions = [];
      if (category && category !== 'all') conditions.push(eq(adminNotifications.category, category));
      if (unreadOnly) conditions.push(eq(adminNotifications.isRead, false));

      const [rows, [{ unreadCount }]] = await Promise.all([
        conditions.length > 0
          ? db
              .select()
              .from(adminNotifications)
              .where(and(...conditions))
              .orderBy(desc(adminNotifications.createdAt))
              .limit(100)
          : db
              .select()
              .from(adminNotifications)
              .orderBy(desc(adminNotifications.createdAt))
              .limit(100),
        db
          .select({ unreadCount: sql<number>`count(*)::int` })
          .from(adminNotifications)
          .where(eq(adminNotifications.isRead, false)),
      ]);

      res.json({ notifications: rows, unreadCount: unreadCount ?? 0 });
    } catch (error) {
      console.error('GET /api/admin/notifications error:', error);
      res.status(500).json({ error: 'Unable to load admin notifications.' });
    }
  });

  router.patch('/notifications/:id/read', requireAdmin(), async (req: AdminRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      const [updated] = await db
        .update(adminNotifications)
        .set({ isRead: true, readAt: new Date() })
        .where(eq(adminNotifications.id, id))
        .returning();
      if (!updated) return res.status(404).json({ error: 'Notification not found.' });
      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: 'Unable to mark notification as read.' });
    }
  });

  router.post('/notifications/read-all', requireAdmin(), async (_req: AdminRequest, res: Response) => {
    try {
      await db
        .update(adminNotifications)
        .set({ isRead: true, readAt: new Date() })
        .where(eq(adminNotifications.isRead, false));
      res.json({ ok: true });
    } catch (error) {
      res.status(500).json({ error: 'Unable to mark all notifications as read.' });
    }
  });

  // ==========================================================================
  // 2. ADMIN-CONTROLLED RIDER SELECTION & ASSIGNMENT WORKFLOW
  // ==========================================================================

  router.get('/orders/:id/eligible-riders', requireAdmin('orders'), async (req: AdminRequest, res: Response) => {
    try {
      const orderId = Number(req.params.id);
      const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
      if (!order) return res.status(404).json({ error: 'Order not found.' });

      const [rest] = await db
        .select()
        .from(restaurants)
        .where(eq(restaurants.id, order.restaurantId))
        .limit(1);

      const [allRiders, activeOrders, allZones] = await Promise.all([
        db.select().from(riders).orderBy(desc(riders.performanceScore), desc(riders.rating)),
        db
          .select()
          .from(orders)
          .where(
            inArray(orders.status, [
              'rider_assigned',
              'rider_accepted',
              'picked_up',
              'on_the_way',
            ])
          ),
        db.select().from(deliveryZones),
      ]);

      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);
      const todayDelivered = await db
        .select()
        .from(orders)
        .where(and(eq(orders.status, 'delivered'), gte(orders.updatedAt, todayStart)));

      const zoneNameById = new Map(allZones.map((z) => [z.id, z.name]));

      const evaluated = allRiders.map((r) => {
        const myActiveOrders = activeOrders.filter((o) => o.riderId === r.id);
        const myTodayCompleted = todayDelivered.filter((o) => o.riderId === r.id).length;

        const hasCoords = r.currentLat !== 0 || r.currentLng !== 0;
        const distKm =
          hasCoords && rest
            ? haversineKm(r.currentLat, r.currentLng, rest.lat, rest.lng)
            : null;
        const estimatedTravelMins = distKm !== null ? Math.max(3, Math.round(distKm * 3.2)) : null;

        const ineligibilityReasons: string[] = [];
        if (r.approvalStatus !== 'approved' || !r.isVerified) {
          ineligibilityReasons.push(`Approval status is "${r.approvalStatus}" (unverified)`);
        }
        if (!r.isActive) {
          ineligibilityReasons.push('Rider account is suspended/inactive');
        }
        if (r.status === 'offline') {
          ineligibilityReasons.push('Rider is currently offline');
        }
        if (myActiveOrders.length >= Math.max(1, r.maxActiveOrders)) {
          ineligibilityReasons.push(
            `Active capacity reached (${myActiveOrders.length}/${r.maxActiveOrders} orders)`
          );
        }

        const eligible = ineligibilityReasons.length === 0;
        return {
          ...r,
          zoneName: r.assignedZoneId ? zoneNameById.get(r.assignedZoneId) ?? 'Unassigned' : 'Any Zone',
          activeOrderCount: myActiveOrders.length,
          todayCompletedDeliveries: myTodayCompleted,
          distanceToPickupKm: distKm,
          estimatedTravelMins,
          eligible,
          ineligibilityReasons,
          isCurrentlyAssigned: order.riderId === r.id,
        };
      });

      evaluated.sort((a, b) => {
        if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
        if (a.distanceToPickupKm !== null && b.distanceToPickupKm !== null) {
          return a.distanceToPickupKm - b.distanceToPickupKm;
        }
        return b.performanceScore - a.performanceScore;
      });

      res.json({
        orderId: order.id,
        orderNumber: order.orderNumber,
        restaurantName: rest?.name ?? 'Partner',
        currentRiderId: order.riderId,
        riderAssignmentStatus: order.riderAssignmentStatus,
        riders: evaluated,
      });
    } catch (error) {
      console.error('GET eligible riders error:', error);
      res.status(500).json({ error: 'Unable to evaluate eligible riders.' });
    }
  });

  router.post('/orders/:id/assign-rider', requireAdmin('orders'), async (req: AdminRequest, res: Response) => {
    try {
      const orderId = Number(req.params.id);
      const schema = z.object({
        action: z.enum(['assign', 'reassign', 'unassign', 'cancel_assignment']),
        riderId: z.number().int().nullable().optional(),
        forceOverride: z.boolean().optional().default(false),
        overrideReason: z.string().max(300).optional().default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid assignment request.' });
      }

      const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
      if (!order) return res.status(404).json({ error: 'Order not found.' });

      const { action, riderId, forceOverride, overrideReason } = parsed.data;
      const [rest] = await db.select().from(restaurants).where(eq(restaurants.id, order.restaurantId)).limit(1);

      if (action === 'unassign' || action === 'cancel_assignment') {
        const previousRiderId = order.riderId;
        const nextStatus =
          ['rider_assigned', 'rider_accepted'].includes(order.status) ? 'ready' : order.status;

        const [updated] = await db
          .update(orders)
          .set({
            riderId: null,
            riderAssignmentStatus: 'unassigned',
            status: nextStatus,
            updatedAt: new Date(),
          })
          .where(eq(orders.id, orderId))
          .returning();

        if (previousRiderId) {
          await db.insert(riderAssignments).values({
            orderId,
            riderId: previousRiderId,
            assignedByAdminId: req.admin!.id,
            action: action === 'unassign' ? 'unassigned' : 'cancelled',
            status: 'cancelled',
            overrideReason: overrideReason || 'Admin unassigned rider',
            respondedAt: new Date(),
          });
          await db
            .update(riders)
            .set({ status: 'available', updatedAt: new Date() })
            .where(and(eq(riders.id, previousRiderId), eq(riders.status, 'assigned')));
        }

        await db.insert(orderStatusHistory).values({
          orderId,
          status: nextStatus,
          note: `Rider ${action === 'unassign' ? 'unassigned' : 'assignment cancelled'} by ${req.admin!.username}${overrideReason ? ` (${overrideReason})` : ''}`,
          actorRole: 'admin',
        });

        await recordAdminAudit({
          req,
          action: `order_${action}`,
          entityType: 'order',
          entityId: order.orderNumber,
          previousValue: { riderId: previousRiderId, status: order.status },
          newValue: { riderId: null, status: nextStatus },
        });

        const [hydrated] = await hydrateOrders([updated]);
        broadcast('order:updated', hydrated);
        return res.json({ order: hydrated });
      }

      // Assign or Reassign
      if (!riderId) {
        return res.status(400).json({ error: 'Please select a rider to assign.' });
      }
      const [rider] = await db.select().from(riders).where(eq(riders.id, riderId)).limit(1);
      if (!rider) return res.status(404).json({ error: 'Selected rider not found.' });

      const activeForRider = await db
        .select()
        .from(orders)
        .where(
          and(
            eq(orders.riderId, riderId),
            inArray(orders.status, ['rider_assigned', 'rider_accepted', 'picked_up', 'on_the_way'])
          )
        );
      const otherActive = activeForRider.filter((o) => o.id !== orderId);

      const problems: string[] = [];
      if (rider.approvalStatus !== 'approved' || !rider.isVerified) {
        problems.push('Rider is not verified/approved');
      }
      if (!rider.isActive) problems.push('Rider account is suspended');
      if (rider.status === 'offline') problems.push('Rider is currently offline');
      if (otherActive.length >= Math.max(1, rider.maxActiveOrders)) {
        problems.push(`Rider reached active order capacity (${otherActive.length}/${rider.maxActiveOrders})`);
      }

      if (problems.length > 0 && !forceOverride) {
        return res.status(400).json({
          error: `Rider is not eligible: ${problems.join('; ')}. Use Super Admin override with reason if necessary.`,
          eligibilityIssues: problems,
        });
      }
      if (forceOverride && req.admin!.role !== 'super_admin') {
        return res.status(403).json({ error: 'Only Super Admin can override rider eligibility rules.' });
      }
      if (forceOverride && !overrideReason.trim()) {
        return res.status(400).json({ error: 'An override reason is required for Super Admin eligibility override.' });
      }

      // Release previous rider if reassigning
      if (order.riderId && order.riderId !== riderId) {
        await db.insert(riderAssignments).values({
          orderId,
          riderId: order.riderId,
          assignedByAdminId: req.admin!.id,
          action: 'reassigned',
          status: 'cancelled',
          overrideReason: `Reassigned to ${rider.fullName}`,
          respondedAt: new Date(),
        });
        await db
          .update(riders)
          .set({ status: 'available', updatedAt: new Date() })
          .where(and(eq(riders.id, order.riderId), eq(riders.status, 'assigned')));
      }

      const hasCoords = rider.currentLat !== 0 || rider.currentLng !== 0;
      const distKm = hasCoords && rest ? haversineKm(rider.currentLat, rider.currentLng, rest.lat, rest.lng) : null;
      const estMins = distKm !== null ? Math.max(3, Math.round(distKm * 3.2)) : null;

      const [assignment] = await db
        .insert(riderAssignments)
        .values({
          orderId,
          riderId,
          assignedByAdminId: req.admin!.id,
          action: action === 'reassign' ? 'reassigned' : 'assigned',
          status: 'pending_acceptance',
          overrideReason: forceOverride ? overrideReason.trim() : '',
          distanceToPickupKm: distKm !== null ? distKm.toFixed(3) : null,
          estimatedTravelMins: estMins,
          expiresAt: new Date(Date.now() + 10 * 60 * 1000),
        })
        .returning();

      const [updatedOrder] = await db
        .update(orders)
        .set({
          riderId,
          status: 'rider_assigned',
          riderAssignmentStatus: 'pending_acceptance',
          updatedAt: new Date(),
        })
        .where(eq(orders.id, orderId))
        .returning();

      await db.insert(orderStatusHistory).values({
        orderId,
        status: 'rider_assigned',
        note: `Rider ${rider.fullName} (${rider.riderCode || `#${rider.id}`}) ${action === 'reassign' ? 'reassigned' : 'assigned'} by ${req.admin!.username}${forceOverride ? ` [Override: ${overrideReason.trim()}]` : ''} — awaiting rider acceptance`,
        actorRole: 'admin',
      });

      if (rider.userId) {
        await db.insert(notifications).values({
          userId: rider.userId,
          title: `New Delivery Assigned: ${order.orderNumber}`,
          body: `Pickup from ${rest?.name ?? 'Partner'} → Dropoff at ${order.deliveryAddress}. Open Rider App to accept or reject.`,
          type: 'rider_assignment',
        });
      }

      await recordAdminAudit({
        req,
        action: forceOverride ? 'order_assign_rider_override' : `order_${action}_rider`,
        entityType: 'order',
        entityId: order.orderNumber,
        previousValue: { riderId: order.riderId, status: order.status },
        newValue: {
          riderId,
          riderName: rider.fullName,
          status: 'rider_assigned',
          forceOverride,
          overrideReason,
        },
      });

      const [hydrated] = await hydrateOrders([updatedOrder]);
      broadcast('order:updated', hydrated);
      broadcast('rider:assignment', {
        assignment,
        riderId,
        orderId,
        orderNumber: order.orderNumber,
        order: hydrated,
      });

      res.json({ order: hydrated, assignment });
    } catch (error) {
      console.error('Assign rider error:', error);
      res.status(500).json({ error: 'Unable to assign rider to order.' });
    }
  });

  // ==========================================================================
  // 3. COMPLETE RIDER MANAGEMENT (PROFILE, EARNINGS, ATTENDANCE, OPERATIONS)
  // ==========================================================================

  router.get('/riders/full', requireAdmin('riders'), async (_req: AdminRequest, res: Response) => {
    try {
      await ensureSeeded();
      const [riderRows, earningRows, orderRows, zoneRows, attendanceRows, voucherRows] = await Promise.all([
        db.select().from(riders).orderBy(desc(riders.updatedAt)),
        db.select().from(riderEarnings).orderBy(desc(riderEarnings.createdAt)),
        db.select().from(orders),
        db.select().from(deliveryZones),
        db.select().from(riderAttendance).orderBy(desc(riderAttendance.createdAt)).limit(300),
        db
          .select()
          .from(paymentVouchers)
          .where(eq(paymentVouchers.partnerType, 'rider'))
          .orderBy(desc(paymentVouchers.createdAt)),
      ]);

      const zoneMap = new Map(zoneRows.map((z) => [z.id, z.name]));

      const enriched = riderRows.map((r) => {
        const myEarnings = earningRows.filter((e) => e.riderId === r.id);
        const summary = calculateRiderEarningsSummary(
          myEarnings.map((e) => ({
            basePay: e.basePay,
            distanceBonus: e.distanceBonus,
            incentive: e.incentive,
            bonusAmount: Number(e.bonusAmount || 0),
            tipAmount: Number(e.tipAmount || 0),
            adjustmentAmount: Number(e.adjustmentAmount || 0),
            penaltyAmount: Number(e.penaltyAmount || 0),
            earningStatus: e.earningStatus,
            voucherId: e.voucherId,
            createdAt: e.createdAt,
          }))
        );

        const myOrders = orderRows.filter((o) => o.riderId === r.id);
        const activeOrders = myOrders.filter((o) =>
          ['rider_assigned', 'rider_accepted', 'picked_up', 'on_the_way'].includes(o.status)
        );
        const deliveredOrders = myOrders.filter((o) => o.status === 'delivered');
        const myAttendance = attendanceRows.filter((a) => a.riderId === r.id).slice(0, 14);
        const myVouchers = voucherRows.filter((v) => v.partnerId === r.id);

        return {
          ...r,
          zoneName: r.assignedZoneId ? zoneMap.get(r.assignedZoneId) ?? 'Unassigned' : 'Unassigned',
          activeOrderCount: activeOrders.length,
          completedDeliveriesReal: deliveredOrders.length,
          earningsSummary: summary,
          recentEarnings: myEarnings.slice(0, 25),
          recentAttendance: myAttendance,
          vouchersCount: myVouchers.length,
        };
      });

      res.json({ riders: enriched, zones: zoneRows });
    } catch (error) {
      console.error('GET /api/admin/riders/full error:', error);
      res.status(500).json({ error: 'Unable to load full rider management data.' });
    }
  });

  router.post('/riders/register', requireAdmin('riders'), async (req: AdminRequest, res: Response) => {
    try {
      const schema = z.object({
        fullName: z.string().min(2).max(120),
        phone: z.string().min(6).max(30),
        email: z.string().email().optional().or(z.literal('')),
        profilePhotoUrl: z.string().max(400).optional().default(''),
        nationalId: z.string().max(60).optional().default(''),
        address: z.string().max(250).optional().default(''),
        emergencyContact: z.string().max(120).optional().default(''),
        assignedZoneId: z.number().int().nullable().optional(),
        vehicleType: z.string().min(2).max(50).default('Motorbike'),
        vehicleNumber: z.string().max(60).optional().default(''),
        bankName: z.string().max(100).optional().default(''),
        mfsProvider: z.string().max(40).optional().default(''),
        payoutAccountNumber: z.string().max(80).optional().default(''),
        approvalStatus: z.enum(['approved', 'pending', 'rejected', 'suspended']).default('approved'),
        maxActiveOrders: z.number().int().min(1).max(10).default(2),
        commissionRate: z.number().min(0).max(0.5).default(0.15),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid rider fields.' });
      }
      const d = parsed.data;
      const riderCode = generateCode('RDR');

      const [created] = await db
        .insert(riders)
        .values({
          riderCode,
          fullName: d.fullName.trim(),
          phone: d.phone.trim(),
          email: d.email?.trim().toLowerCase() ?? '',
          profilePhotoUrl: d.profilePhotoUrl.trim(),
          nationalId: d.nationalId.trim(),
          address: d.address.trim(),
          emergencyContact: d.emergencyContact.trim(),
          assignedZoneId: d.assignedZoneId ?? null,
          vehicleType: d.vehicleType.trim(),
          vehicleNumber: d.vehicleNumber.trim(),
          bankName: d.bankName.trim(),
          mfsProvider: d.mfsProvider.trim(),
          payoutAccountNumber: d.payoutAccountNumber.trim(),
          approvalStatus: d.approvalStatus,
          isVerified: d.approvalStatus === 'approved',
          isActive: d.approvalStatus !== 'suspended' && d.approvalStatus !== 'rejected',
          status: d.approvalStatus === 'approved' ? 'available' : 'offline',
          shiftStatus: 'off_shift',
          maxActiveOrders: d.maxActiveOrders,
          commissionRate: d.commissionRate,
        })
        .returning();

      await recordAdminAudit({
        req,
        action: 'register_rider',
        entityType: 'rider',
        entityId: created.id,
        newValue: { riderCode, fullName: created.fullName, phone: created.phone, approvalStatus: created.approvalStatus },
      });

      broadcast('rider:updated', created);
      res.status(201).json(created);
    } catch (error) {
      console.error('Register rider error:', error);
      res.status(500).json({ error: 'Unable to register rider.' });
    }
  });

  router.patch('/riders/:id/full', requireAdmin('riders'), async (req: AdminRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      const [prev] = await db.select().from(riders).where(eq(riders.id, id)).limit(1);
      if (!prev) return res.status(404).json({ error: 'Rider not found.' });

      const b = req.body || {};
      const patch: Record<string, unknown> = { updatedAt: new Date() };
      const allowed = [
        'fullName',
        'phone',
        'email',
        'profilePhotoUrl',
        'nationalId',
        'address',
        'emergencyContact',
        'assignedZoneId',
        'vehicleType',
        'vehicleNumber',
        'status',
        'shiftStatus',
        'isVerified',
        'isActive',
        'approvalStatus',
        'commissionRate',
        'maxActiveOrders',
        'bankName',
        'mfsProvider',
        'payoutAccountNumber',
        'currentLat',
        'currentLng',
      ];
      for (const k of allowed) {
        if (b[k] !== undefined) patch[k] = b[k];
      }
      if (patch.approvalStatus === 'approved') {
        patch.isVerified = true;
        patch.isActive = true;
      } else if (patch.approvalStatus === 'suspended' || patch.approvalStatus === 'rejected') {
        patch.isActive = false;
        patch.status = 'offline';
      }

      const [updated] = await db.update(riders).set(patch).where(eq(riders.id, id)).returning();

      await recordAdminAudit({
        req,
        action: 'update_rider_full',
        entityType: 'rider',
        entityId: id,
        previousValue: { status: prev.status, approvalStatus: prev.approvalStatus, isActive: prev.isActive },
        newValue: { status: updated.status, approvalStatus: updated.approvalStatus, isActive: updated.isActive },
      });

      broadcast('rider:updated', updated);
      res.json(updated);
    } catch (error) {
      console.error('Update rider full error:', error);
      res.status(500).json({ error: 'Unable to update rider profile.' });
    }
  });

  router.post('/riders/:id/earnings', requireAdmin('finance'), async (req: AdminRequest, res: Response) => {
    try {
      const riderId = Number(req.params.id);
      const [rider] = await db.select().from(riders).where(eq(riders.id, riderId)).limit(1);
      if (!rider) return res.status(404).json({ error: 'Rider not found.' });

      const schema = z.object({
        orderId: z.number().int().nullable().optional(),
        basePay: z.number().min(0).default(0),
        distanceBonus: z.number().min(0).default(0),
        incentive: z.number().min(0).default(0),
        bonusAmount: z.number().min(0).default(0),
        tipAmount: z.number().min(0).default(0),
        adjustmentAmount: z.number().default(0),
        penaltyAmount: z.number().min(0).default(0),
        earningStatus: z.enum(['pending', 'approved']).default('approved'),
        note: z.string().max(250).optional().default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid earning entry.' });
      }
      const d = parsed.data;
      const net = calculateRiderEarningLineNet(d);

      const [created] = await db
        .insert(riderEarnings)
        .values({
          riderId,
          orderId: d.orderId ?? null,
          basePay: d.basePay,
          distanceBonus: d.distanceBonus,
          incentive: d.incentive,
          bonusAmount: d.bonusAmount.toFixed(2),
          tipAmount: d.tipAmount.toFixed(2),
          adjustmentAmount: d.adjustmentAmount.toFixed(2),
          penaltyAmount: d.penaltyAmount.toFixed(2),
          totalAmount: net,
          netAmount: net.toFixed(2),
          earningStatus: d.earningStatus,
          note: d.note.trim(),
        })
        .returning();

      await recordAdminAudit({
        req,
        action: 'create_rider_earning_entry',
        entityType: 'rider_earning',
        entityId: created.id,
        newValue: { riderId, netAmount: net, note: d.note },
      });

      res.status(201).json(created);
    } catch (error) {
      console.error('Create rider earning error:', error);
      res.status(500).json({ error: 'Unable to record rider earning entry.' });
    }
  });

  router.patch('/riders/earnings/:earningId/status', requireAdmin('finance'), async (req: AdminRequest, res: Response) => {
    try {
      const earningId = Number(req.params.earningId);
      const status = String(req.body?.earningStatus || '');
      if (!['pending', 'approved'].includes(status)) {
        return res.status(400).json({ error: 'Status must be pending or approved (paid is set via Payment Voucher).' });
      }
      const [existing] = await db.select().from(riderEarnings).where(eq(riderEarnings.id, earningId)).limit(1);
      if (!existing) return res.status(404).json({ error: 'Earning record not found.' });
      if (existing.earningStatus === 'paid' || existing.voucherId) {
        return res.status(400).json({ error: 'This earning is already locked by a Payment Voucher.' });
      }

      const [updated] = await db
        .update(riderEarnings)
        .set({ earningStatus: status })
        .where(eq(riderEarnings.id, earningId))
        .returning();
      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: 'Unable to update earning status.' });
    }
  });

  router.post('/riders/:id/attendance', requireAdmin('riders'), async (req: AdminRequest, res: Response) => {
    try {
      const riderId = Number(req.params.id);
      const schema = z.object({
        shiftDate: z.string().min(8).max(12),
        shiftName: z.string().min(2).max(80).default('Full Day Shift'),
        status: z.enum(['scheduled', 'present', 'absent', 'late', 'on_leave']).default('present'),
        notes: z.string().max(250).optional().default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid attendance payload.' });

      const [created] = await db
        .insert(riderAttendance)
        .values({
          riderId,
          shiftDate: parsed.data.shiftDate,
          shiftName: parsed.data.shiftName,
          checkInAt: parsed.data.status === 'present' || parsed.data.status === 'late' ? new Date() : null,
          status: parsed.data.status,
          notes: parsed.data.notes,
        })
        .returning();

      if (parsed.data.status === 'present' || parsed.data.status === 'late') {
        await db.update(riders).set({ shiftStatus: 'on_shift', updatedAt: new Date() }).where(eq(riders.id, riderId));
      }

      res.status(201).json(created);
    } catch (error) {
      res.status(500).json({ error: 'Unable to record attendance.' });
    }
  });

  // ==========================================================================
  // 4. DUPLICATE-PROOF PAYMENT VOUCHERS (RIDERS, RESTAURANTS, MART, PARTNERS)
  // ==========================================================================

  router.get('/vouchers', requireAdmin('finance'), async (req: AdminRequest, res: Response) => {
    try {
      const partnerType = typeof req.query.partnerType === 'string' ? req.query.partnerType : undefined;
      const status = typeof req.query.status === 'string' ? req.query.status : undefined;
      const partnerId = req.query.partnerId ? Number(req.query.partnerId) : undefined;

      const conditions = [];
      if (partnerType && partnerType !== 'all') conditions.push(eq(paymentVouchers.partnerType, partnerType));
      if (status && status !== 'all') conditions.push(eq(paymentVouchers.status, status));
      if (partnerId) conditions.push(eq(paymentVouchers.partnerId, partnerId));

      const rows =
        conditions.length > 0
          ? await db
              .select()
              .from(paymentVouchers)
              .where(and(...conditions))
              .orderBy(desc(paymentVouchers.createdAt))
          : await db.select().from(paymentVouchers).orderBy(desc(paymentVouchers.createdAt));

      res.json(rows);
    } catch (error) {
      res.status(500).json({ error: 'Unable to load payment vouchers.' });
    }
  });

  router.post('/vouchers/generate', requireAdmin('finance'), async (req: AdminRequest, res: Response) => {
    try {
      const schema = z.object({
        partnerType: z.enum(['rider', 'restaurant', 'mart_vendor', 'business_partner']),
        partnerId: z.number().int(),
        periodLabel: z.string().min(2).max(100),
        paymentMethod: z.enum(['bank_transfer', 'bkash', 'nagad', 'cash']).default('bank_transfer'),
        payoutDestination: z.string().max(150).optional().default(''),
        notes: z.string().max(300).optional().default(''),
        manualApprovedAmount: z.number().positive().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid voucher payload.' });
      }
      const d = parsed.data;
      const voucherNumber = generateCode('VCH');
      const paymentReference = `REF-${Date.now().toString().slice(-8)}-${Math.floor(100 + Math.random() * 899)}`;

      if (d.partnerType === 'rider') {
        const [rider] = await db.select().from(riders).where(eq(riders.id, d.partnerId)).limit(1);
        if (!rider) return res.status(404).json({ error: 'Rider not found.' });

        const eligibleRows = await db
          .select()
          .from(riderEarnings)
          .where(
            and(
              eq(riderEarnings.riderId, rider.id),
              isNull(riderEarnings.voucherId),
              inArray(riderEarnings.earningStatus, ['pending', 'approved'])
            )
          );

        if (eligibleRows.length === 0) {
          return res.status(400).json({
            error: 'No unvouchered verified rider earnings exist for this rider. Duplicate vouchers are blocked.',
          });
        }

        const summary = calculateRiderEarningsSummary(
          eligibleRows.map((e) => ({
            basePay: e.basePay,
            distanceBonus: e.distanceBonus,
            incentive: e.incentive,
            bonusAmount: Number(e.bonusAmount || 0),
            tipAmount: Number(e.tipAmount || 0),
            adjustmentAmount: Number(e.adjustmentAmount || 0),
            penaltyAmount: Number(e.penaltyAmount || 0),
            earningStatus: e.earningStatus,
            voucherId: e.voucherId,
            createdAt: e.createdAt,
          }))
        );

        const deliveryPayments = summary.deliveryPayments;
        const incentivesAndBonuses = Math.round((summary.incentivesTotal + summary.bonusesTotal) * 100) / 100;
        const grossAmount = summary.grossEarnings;
        const netPayable = Math.max(0, summary.netEarnings);
        const sourceIds = eligibleRows.map((e) => e.id);

        const payoutDest =
          d.payoutDestination.trim() ||
          [rider.mfsProvider || rider.bankName, rider.payoutAccountNumber].filter(Boolean).join(' — ') ||
          rider.phone;

        const [voucher] = await db
          .insert(paymentVouchers)
          .values({
            voucherNumber,
            partnerType: 'rider',
            partnerId: rider.id,
            partnerName: `${rider.fullName} (${rider.riderCode || `#${rider.id}`})`,
            periodLabel: d.periodLabel.trim(),
            grossAmount: grossAmount.toFixed(2),
            deliveryPayments: deliveryPayments.toFixed(2),
            incentivesAndBonuses: incentivesAndBonuses.toFixed(2),
            tipsAmount: summary.tipsTotal.toFixed(2),
            adjustmentsAmount: summary.adjustmentsTotal.toFixed(2),
            deductionsAndPenalties: summary.penaltiesTotal.toFixed(2),
            commissionAmount: '0.00',
            netPayableAmount: netPayable.toFixed(2),
            paymentMethod: d.paymentMethod,
            payoutDestination: payoutDest,
            paymentReference,
            status: 'pending',
            sourceRecordIdsJson: sourceIds,
            notes: d.notes.trim(),
          })
          .returning();

        // Lock source earnings rows to prevent duplicate voucher generation
        await db
          .update(riderEarnings)
          .set({ voucherId: voucher.id, earningStatus: 'approved' })
          .where(inArray(riderEarnings.id, sourceIds));

        await recordAdminAudit({
          req,
          action: 'generate_rider_voucher',
          entityType: 'payment_voucher',
          entityId: voucher.voucherNumber,
          newValue: { riderId: rider.id, netPayable, sourceEarningsCount: sourceIds.length },
        });

        return res.status(201).json(voucher);
      }

      if (d.partnerType === 'restaurant') {
        const [rest] = await db.select().from(restaurants).where(eq(restaurants.id, d.partnerId)).limit(1);
        if (!rest) return res.status(404).json({ error: 'Restaurant partner not found.' });

        const [restOrders, existingVouchers] = await Promise.all([
          db
            .select()
            .from(orders)
            .where(and(eq(orders.restaurantId, rest.id), eq(orders.status, 'delivered'))),
          db
            .select()
            .from(paymentVouchers)
            .where(and(eq(paymentVouchers.partnerType, 'restaurant'), eq(paymentVouchers.partnerId, rest.id))),
        ]);

        const alreadyVoucheredOrderIds = new Set(
          existingVouchers
            .filter((v) => v.status !== 'void')
            .flatMap((v) => v.sourceRecordIdsJson ?? [])
        );

        const eligibleOrders = restOrders.filter((o) => !alreadyVoucheredOrderIds.has(o.id));
        if (eligibleOrders.length === 0) {
          return res.status(400).json({
            error: 'No unvouchered delivered orders exist for this restaurant. Duplicate vouchers are blocked.',
          });
        }

        const gross = Math.round(eligibleOrders.reduce((s, o) => s + o.subtotal, 0) * 100) / 100;
        const commission = Math.round(eligibleOrders.reduce((s, o) => s + Number(o.commissionAmount || 0), 0) * 100) / 100;
        const net = Math.round(eligibleOrders.reduce((s, o) => s + Number(o.restaurantSettlementAmount || 0), 0) * 100) / 100;

        const [voucher] = await db
          .insert(paymentVouchers)
          .values({
            voucherNumber,
            partnerType: 'restaurant',
            partnerId: rest.id,
            partnerName: rest.name,
            periodLabel: d.periodLabel.trim(),
            grossAmount: gross.toFixed(2),
            commissionAmount: commission.toFixed(2),
            netPayableAmount: net.toFixed(2),
            paymentMethod: d.paymentMethod,
            payoutDestination: d.payoutDestination.trim() || rest.ownerPhone || rest.phone,
            paymentReference,
            status: 'pending',
            sourceRecordIdsJson: eligibleOrders.map((o) => o.id),
            notes: d.notes.trim(),
          })
          .returning();

        await recordAdminAudit({
          req,
          action: 'generate_restaurant_voucher',
          entityType: 'payment_voucher',
          entityId: voucher.voucherNumber,
          newValue: { restaurantId: rest.id, ordersCount: eligibleOrders.length, netPayable: net },
        });

        return res.status(201).json(voucher);
      }

      // Mart Vendor / Other Business Partner voucher
      const [vendor] = await db.select().from(martVendors).where(eq(martVendors.id, d.partnerId)).limit(1);
      if (!vendor) return res.status(404).json({ error: 'Mart or business partner not found.' });

      const [existingVendorVouchers, deliveredMartOrders] = await Promise.all([
        db
          .select()
          .from(paymentVouchers)
          .where(
            and(
              eq(paymentVouchers.partnerType, d.partnerType),
              eq(paymentVouchers.partnerId, vendor.id)
            )
          ),
        db.select().from(martOrders).where(eq(martOrders.status, 'delivered')),
      ]);

      const alreadyVoucheredIds = new Set(
        existingVendorVouchers.filter((v) => v.status !== 'void').flatMap((v) => v.sourceRecordIdsJson ?? [])
      );
      const unvoucheredMartOrders = deliveredMartOrders.filter((mo) => !alreadyVoucheredIds.has(mo.id));

      const grossFromOrders = Math.round(unvoucheredMartOrders.reduce((s, o) => s + o.subtotal, 0) * 100) / 100;
      const gross = grossFromOrders > 0 ? grossFromOrders : d.manualApprovedAmount ?? 0;
      if (gross <= 0) {
        return res.status(400).json({
          error: 'No unvouchered delivered orders exist for this vendor. Provide a verified settlement amount only if reconciling an offline contract.',
        });
      }

      const commRate = Number(vendor.commissionPercent || 12) / 100;
      const commission = Math.round(gross * commRate * 100) / 100;
      const net = Math.max(0, Math.round((gross - commission) * 100) / 100);

      const [voucher] = await db
        .insert(paymentVouchers)
        .values({
          voucherNumber,
          partnerType: d.partnerType,
          partnerId: vendor.id,
          partnerName: `${vendor.storeName} (${vendor.vendorCode})`,
          periodLabel: d.periodLabel.trim(),
          grossAmount: gross.toFixed(2),
          commissionAmount: commission.toFixed(2),
          netPayableAmount: net.toFixed(2),
          paymentMethod: d.paymentMethod,
          payoutDestination:
            d.payoutDestination.trim() ||
            [vendor.mfsProvider || vendor.bankName, vendor.payoutAccountNumber].filter(Boolean).join(' — ') ||
            vendor.phone,
          paymentReference,
          status: 'pending',
          sourceRecordIdsJson: unvoucheredMartOrders.map((o) => o.id),
          notes: d.notes.trim(),
        })
        .returning();

      await recordAdminAudit({
        req,
        action: 'generate_partner_voucher',
        entityType: 'payment_voucher',
        entityId: voucher.voucherNumber,
        newValue: { partnerType: d.partnerType, vendorId: vendor.id, netPayable: net },
      });

      res.status(201).json(voucher);
    } catch (error) {
      console.error('Generate voucher error:', error);
      res.status(500).json({ error: 'Unable to generate payment voucher.' });
    }
  });

  router.patch('/vouchers/:id/status', requireAdmin('finance'), async (req: AdminRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      const schema = z.object({
        status: z.enum(['approved', 'paid', 'failed', 'void']),
        paymentReference: z.string().min(3).max(80).optional(),
        notes: z.string().max(300).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid voucher status update.' });

      const [prev] = await db.select().from(paymentVouchers).where(eq(paymentVouchers.id, id)).limit(1);
      if (!prev) return res.status(404).json({ error: 'Payment voucher not found.' });
      if (prev.status === 'paid' && parsed.data.status !== 'paid') {
        return res.status(400).json({ error: 'Paid vouchers cannot be altered. Create an adjustment entry instead.' });
      }

      const patch: Record<string, unknown> = {
        status: parsed.data.status,
      };
      if (parsed.data.paymentReference) patch.paymentReference = parsed.data.paymentReference.trim();
      if (parsed.data.notes !== undefined) patch.notes = parsed.data.notes.trim();
      if (parsed.data.status === 'approved') {
        patch.approvedByAdminId = req.admin!.id;
        patch.approvedAt = new Date();
      }
      if (parsed.data.status === 'paid') {
        patch.approvedByAdminId = prev.approvedByAdminId ?? req.admin!.id;
        patch.approvedAt = prev.approvedAt ?? new Date();
        patch.paidByAdminId = req.admin!.id;
        patch.paidAt = new Date();
      }

      const [updated] = await db
        .update(paymentVouchers)
        .set(patch)
        .where(eq(paymentVouchers.id, id))
        .returning();

      if (prev.partnerType === 'rider') {
        if (parsed.data.status === 'paid') {
          await db
            .update(riderEarnings)
            .set({ earningStatus: 'paid' })
            .where(eq(riderEarnings.voucherId, id));
        } else if (parsed.data.status === 'void') {
          await db
            .update(riderEarnings)
            .set({ voucherId: null, earningStatus: 'approved' })
            .where(eq(riderEarnings.voucherId, id));
        }
      }

      if (parsed.data.status === 'paid' && prev.status !== 'paid') {
        await db.insert(financialTransactions).values({
          transactionRef: `VCH-PAID-${updated.voucherNumber}`,
          restaurantId: updated.partnerType === 'restaurant' ? updated.partnerId : null,
          riderId: updated.partnerType === 'rider' ? updated.partnerId : null,
          entryType: updated.partnerType === 'rider' ? 'rider_earning' : 'restaurant_settlement',
          direction: 'debit',
          amount: updated.netPayableAmount,
          fundingSource: 'platform',
          description: `Voucher ${updated.voucherNumber} paid to ${updated.partnerName} (${updated.paymentMethod})`,
        });
      }

      await recordAdminAudit({
        req,
        action: `voucher_${parsed.data.status}`,
        entityType: 'payment_voucher',
        entityId: updated.voucherNumber,
        previousValue: { status: prev.status },
        newValue: { status: updated.status, paymentReference: updated.paymentReference },
      });

      res.json(updated);
    } catch (error) {
      console.error('Update voucher status error:', error);
      res.status(500).json({ error: 'Unable to update payment voucher status.' });
    }
  });

  // ==========================================================================
  // 5. PARTNER CATEGORIES (ADMIN TOGGLEABLE)
  // ==========================================================================

  router.get('/partner-categories', requireAdmin(), async (_req: AdminRequest, res: Response) => {
    try {
      await ensureSeeded();
      const rows = await db.select().from(partnerCategories).orderBy(partnerCategories.sortOrder);
      res.json(rows);
    } catch (error) {
      res.status(500).json({ error: 'Unable to load partner categories.' });
    }
  });

  router.patch('/partner-categories/:id', requireAdmin('settings'), async (req: AdminRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      const b = req.body || {};
      const patch: Record<string, unknown> = {};
      if (b.isEnabled !== undefined) patch.isEnabled = Boolean(b.isEnabled);
      if (b.defaultCommissionPercent !== undefined) {
        patch.defaultCommissionPercent = Number(b.defaultCommissionPercent).toFixed(2);
      }
      if (b.regulatoryNote !== undefined) patch.regulatoryNote = String(b.regulatoryNote);
      if (b.description !== undefined) patch.description = String(b.description);

      const [updated] = await db
        .update(partnerCategories)
        .set(patch)
        .where(eq(partnerCategories.id, id))
        .returning();
      if (!updated) return res.status(404).json({ error: 'Partner category not found.' });

      await recordAdminAudit({
        req,
        action: 'update_partner_category',
        entityType: 'partner_category',
        entityId: updated.slug,
        newValue: patch,
      });

      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: 'Unable to update partner category.' });
    }
  });

  // ==========================================================================
  // 6. CENTRALIZED PARTNER APPLICATIONS & APPROVAL SYSTEM
  // ==========================================================================

  router.get('/partner-applications', requireAdmin(), async (req: AdminRequest, res: Response) => {
    try {
      const partnerType = typeof req.query.partnerType === 'string' ? req.query.partnerType : undefined;
      const status = typeof req.query.status === 'string' ? req.query.status : undefined;
      const conditions = [];
      if (partnerType && partnerType !== 'all') conditions.push(eq(partnerApplications.partnerType, partnerType));
      if (status && status !== 'all') conditions.push(eq(partnerApplications.status, status));

      const rows =
        conditions.length > 0
          ? await db
              .select()
              .from(partnerApplications)
              .where(and(...conditions))
              .orderBy(desc(partnerApplications.createdAt))
          : await db.select().from(partnerApplications).orderBy(desc(partnerApplications.createdAt));

      res.json(rows);
    } catch (error) {
      res.status(500).json({ error: 'Unable to load partner applications.' });
    }
  });

  router.patch('/partner-applications/:id/review', requireAdmin('businesses'), async (req: AdminRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      const schema = z.object({
        decision: z.enum(['approve', 'reject', 'request_info', 'suspend', 'reactivate']),
        adminNotes: z.string().max(400).optional().default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid application review payload.' });

      const [app] = await db.select().from(partnerApplications).where(eq(partnerApplications.id, id)).limit(1);
      if (!app) return res.status(404).json({ error: 'Partner application not found.' });

      const { decision, adminNotes } = parsed.data;
      let nextStatus = app.status;
      let nextVerification = app.verificationStatus;
      let linkedEntityId = app.linkedEntityId;

      if (decision === 'approve' || decision === 'reactivate') {
        nextStatus = 'approved';
        nextVerification = 'verified';

        if (!linkedEntityId) {
          if (app.partnerType === 'restaurant') {
            const name = (app.businessName || app.applicantName).trim();
            const [createdRest] = await db
              .insert(restaurants)
              .values({
                name,
                slug: `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString().slice(-4)}`,
                description: `Verified Food Express partner at ${app.address}`,
                logoText: name.slice(0, 2).toUpperCase(),
                coverImageUrl: '/src/assets/images/dish_kacchi_biryani_1795293018282.jpg',
                ownerName: app.applicantName,
                ownerPhone: app.phone,
                ownerEmail: app.email || '',
                cuisineTypes: ['Local'],
                address: app.address,
                area: app.zoneName || 'Dhaka',
                lat: 23.7937,
                lng: 90.4066,
                phone: app.phone,
                approvalStatus: 'approved',
                isVerified: true,
                isOpen: true,
              })
              .returning();
            linkedEntityId = createdRest.id;
          } else if (app.partnerType === 'rider') {
            const vInfo = app.vehicleInfoJson || {};
            const [createdRider] = await db
              .insert(riders)
              .values({
                riderCode: generateCode('RDR'),
                fullName: app.applicantName,
                phone: app.phone,
                email: app.email || '',
                nationalId: vInfo.nationalId || '',
                address: app.address,
                emergencyContact: vInfo.emergencyContact || '',
                vehicleType: vInfo.vehicleType || 'Motorbike',
                vehicleNumber: vInfo.vehicleNumber || '',
                approvalStatus: 'approved',
                isVerified: true,
                isActive: true,
                status: 'available',
              })
              .returning();
            linkedEntityId = createdRider.id;
          } else {
            const [createdVendor] = await db
              .insert(martVendors)
              .values({
                vendorCode: generateCode('VND'),
                categorySlug: app.partnerType,
                storeName: (app.businessName || app.applicantName).trim(),
                ownerName: app.applicantName,
                phone: app.phone,
                email: app.email || '',
                address: app.address,
                area: app.zoneName || 'Dhaka',
                status: 'active',
                isVerified: true,
                documentsJson: app.documentsJson || [],
              })
              .returning();
            linkedEntityId = createdVendor.id;
          }
        } else {
          // Reactivate linked entity
          if (app.partnerType === 'restaurant') {
            await db
              .update(restaurants)
              .set({ approvalStatus: 'approved', isVerified: true, isOpen: true })
              .where(eq(restaurants.id, linkedEntityId));
          } else if (app.partnerType === 'rider') {
            await db
              .update(riders)
              .set({ approvalStatus: 'approved', isVerified: true, isActive: true, updatedAt: new Date() })
              .where(eq(riders.id, linkedEntityId));
          } else {
            await db
              .update(martVendors)
              .set({ status: 'active', isVerified: true, updatedAt: new Date() })
              .where(eq(martVendors.id, linkedEntityId));
          }
        }
      } else if (decision === 'reject') {
        nextStatus = 'rejected';
        nextVerification = 'rejected';
      } else if (decision === 'request_info') {
        nextStatus = 'info_requested';
        nextVerification = 'under_review';
      } else if (decision === 'suspend') {
        nextStatus = 'suspended';
        if (linkedEntityId) {
          if (app.partnerType === 'restaurant') {
            await db
              .update(restaurants)
              .set({ isOpen: false, isTemporarilyClosed: true })
              .where(eq(restaurants.id, linkedEntityId));
          } else if (app.partnerType === 'rider') {
            await db
              .update(riders)
              .set({ approvalStatus: 'suspended', isActive: false, status: 'offline', updatedAt: new Date() })
              .where(eq(riders.id, linkedEntityId));
          } else {
            await db
              .update(martVendors)
              .set({ status: 'suspended', updatedAt: new Date() })
              .where(eq(martVendors.id, linkedEntityId));
          }
        }
      }

      const [updated] = await db
        .update(partnerApplications)
        .set({
          status: nextStatus,
          verificationStatus: nextVerification,
          adminNotes: adminNotes.trim() || app.adminNotes,
          reviewedByAdminId: req.admin!.id,
          reviewedAt: new Date(),
          linkedEntityId,
          updatedAt: new Date(),
        })
        .where(eq(partnerApplications.id, id))
        .returning();

      await recordAdminAudit({
        req,
        action: `partner_application_${decision}`,
        entityType: 'partner_application',
        entityId: app.applicationNumber,
        previousValue: { status: app.status },
        newValue: { status: updated.status, linkedEntityId },
      });

      broadcast('partner:updated', updated);
      res.json(updated);
    } catch (error) {
      console.error('Review partner application error:', error);
      res.status(500).json({ error: 'Unable to review partner application.' });
    }
  });

  // ==========================================================================
  // 7. MART VENDORS & OTHER BUSINESS PARTNERS CRUD
  // ==========================================================================

  router.get('/mart-vendors', requireAdmin('businesses'), async (_req: AdminRequest, res: Response) => {
    try {
      const rows = await db.select().from(martVendors).orderBy(desc(martVendors.createdAt));
      res.json(rows);
    } catch (error) {
      res.status(500).json({ error: 'Unable to load mart & business partners.' });
    }
  });

  router.post('/mart-vendors', requireAdmin('businesses'), async (req: AdminRequest, res: Response) => {
    try {
      const schema = z.object({
        categorySlug: z.string().min(2).max(40).default('mart_vendor'),
        storeName: z.string().min(2).max(120),
        ownerName: z.string().min(2).max(100),
        phone: z.string().min(6).max(30),
        email: z.string().email().optional().or(z.literal('')),
        address: z.string().min(4).max(250),
        area: z.string().max(80).optional().default(''),
        operatingHours: z.string().max(100).optional().default('8:00 AM – 10:00 PM'),
        commissionPercent: z.number().min(0).max(50).default(12),
        status: z.enum(['pending', 'approved', 'active', 'suspended', 'rejected']).default('active'),
        bankName: z.string().max(100).optional().default(''),
        mfsProvider: z.string().max(40).optional().default(''),
        payoutAccountNumber: z.string().max(80).optional().default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid vendor fields.' });
      const d = parsed.data;

      const [created] = await db
        .insert(martVendors)
        .values({
          vendorCode: generateCode('VND'),
          categorySlug: d.categorySlug,
          storeName: d.storeName.trim(),
          ownerName: d.ownerName.trim(),
          phone: d.phone.trim(),
          email: d.email?.trim().toLowerCase() ?? '',
          address: d.address.trim(),
          area: d.area.trim(),
          operatingHours: d.operatingHours.trim(),
          commissionPercent: d.commissionPercent.toFixed(2),
          status: d.status,
          isVerified: d.status === 'active' || d.status === 'approved',
          bankName: d.bankName.trim(),
          mfsProvider: d.mfsProvider.trim(),
          payoutAccountNumber: d.payoutAccountNumber.trim(),
        })
        .returning();

      await recordAdminAudit({
        req,
        action: 'create_mart_vendor',
        entityType: 'mart_vendor',
        entityId: created.vendorCode,
        newValue: { storeName: created.storeName, categorySlug: created.categorySlug },
      });

      res.status(201).json(created);
    } catch (error) {
      res.status(500).json({ error: 'Unable to create vendor partner.' });
    }
  });

  router.patch('/mart-vendors/:id', requireAdmin('businesses'), async (req: AdminRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      const b = req.body || {};
      const patch: Record<string, unknown> = { updatedAt: new Date() };
      for (const k of [
        'categorySlug',
        'storeName',
        'ownerName',
        'phone',
        'email',
        'address',
        'area',
        'operatingHours',
        'status',
        'isVerified',
        'bankName',
        'mfsProvider',
        'payoutAccountNumber',
      ]) {
        if (b[k] !== undefined) patch[k] = b[k];
      }
      if (b.commissionPercent !== undefined) patch.commissionPercent = Number(b.commissionPercent).toFixed(2);
      if (patch.status === 'active' || patch.status === 'approved') patch.isVerified = true;

      const [updated] = await db.update(martVendors).set(patch).where(eq(martVendors.id, id)).returning();
      if (!updated) return res.status(404).json({ error: 'Vendor not found.' });
      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: 'Unable to update vendor.' });
    }
  });

  // ==========================================================================
  // 8. PARTNER DOCUMENTS VERIFICATION
  // ==========================================================================

  router.post('/partner-documents', requireAdmin('businesses'), async (req: AdminRequest, res: Response) => {
    try {
      const schema = z.object({
        partnerType: z.enum(['restaurant', 'rider', 'mart_vendor', 'business_partner']),
        partnerId: z.number().int(),
        documentType: z.string().min(2).max(60),
        documentNumber: z.string().min(2).max(120),
        fileUrl: z.string().max(400).optional().default(''),
        status: z.enum(['pending', 'verified', 'rejected']).default('verified'),
        notes: z.string().max(300).optional().default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid document fields.' });

      const [created] = await db
        .insert(partnerDocuments)
        .values({
          ...parsed.data,
          verifiedByAdminId: parsed.data.status === 'verified' ? req.admin!.id : null,
          verifiedAt: parsed.data.status === 'verified' ? new Date() : null,
        })
        .returning();
      res.status(201).json(created);
    } catch (error) {
      res.status(500).json({ error: 'Unable to save partner document.' });
    }
  });

  router.patch('/partner-documents/:id', requireAdmin('businesses'), async (req: AdminRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      const status = String(req.body?.status || '');
      if (!['pending', 'verified', 'rejected'].includes(status)) {
        return res.status(400).json({ error: 'Invalid document verification status.' });
      }
      const [updated] = await db
        .update(partnerDocuments)
        .set({
          status,
          notes: req.body?.notes !== undefined ? String(req.body.notes) : undefined,
          verifiedByAdminId: status === 'verified' ? req.admin!.id : null,
          verifiedAt: status === 'verified' ? new Date() : null,
        })
        .where(eq(partnerDocuments.id, id))
        .returning();
      if (!updated) return res.status(404).json({ error: 'Document not found.' });
      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: 'Unable to update partner document.' });
    }
  });

  // ==========================================================================
  // 9. UNIFIED PARTNER DIRECTORY & 9-TAB PARTNER PROFILE DRAWER DATA
  // ==========================================================================

  router.get('/partners/directory', requireAdmin(), async (req: AdminRequest, res: Response) => {
    try {
      const q = String(req.query.q || '').trim().toLowerCase();
      const typeFilter = String(req.query.type || 'all');
      const statusFilter = String(req.query.status || 'all');

      const [restRows, riderRows, vendorRows, orderRows, earningRows] = await Promise.all([
        db.select().from(restaurants).orderBy(desc(restaurants.createdAt)),
        db.select().from(riders).orderBy(desc(riders.joiningDate)),
        db.select().from(martVendors).orderBy(desc(martVendors.createdAt)),
        db.select().from(orders),
        db.select().from(riderEarnings),
      ]);

      const directory: {
        partnerType: 'restaurant' | 'rider' | 'mart_vendor' | 'business_partner';
        categorySlug: string;
        partnerId: number;
        partnerCode: string;
        name: string;
        ownerName: string;
        phone: string;
        email: string;
        area: string;
        status: string;
        isVerified: boolean;
        rating: number;
        totalOrders: number;
        totalEarnings: number;
        createdAt: Date;
      }[] = [];

      for (const r of restRows) {
        const rOrders = orderRows.filter((o) => o.restaurantId === r.id);
        const net = rOrders
          .filter((o) => o.status === 'delivered')
          .reduce((s, o) => s + Number(o.restaurantSettlementAmount || 0), 0);
        directory.push({
          partnerType: 'restaurant',
          categorySlug: 'restaurant',
          partnerId: r.id,
          partnerCode: `RST-${r.id}`,
          name: r.name,
          ownerName: r.ownerName || r.name,
          phone: r.ownerPhone || r.phone,
          email: r.ownerEmail || '',
          area: r.area,
          status: r.approvalStatus,
          isVerified: r.isVerified,
          rating: r.rating,
          totalOrders: rOrders.length,
          totalEarnings: Math.round(net * 100) / 100,
          createdAt: r.createdAt,
        });
      }

      for (const rd of riderRows) {
        const rdOrders = orderRows.filter((o) => o.riderId === rd.id);
        const rdEarn = earningRows.filter((e) => e.riderId === rd.id);
        const net = rdEarn.reduce((s, e) => s + Number(e.netAmount || e.totalAmount || 0), 0);
        directory.push({
          partnerType: 'rider',
          categorySlug: 'rider',
          partnerId: rd.id,
          partnerCode: rd.riderCode || `RDR-${rd.id}`,
          name: rd.fullName,
          ownerName: rd.fullName,
          phone: rd.phone,
          email: rd.email || '',
          area: rd.address || 'Unassigned',
          status: rd.approvalStatus,
          isVerified: rd.isVerified,
          rating: rd.rating,
          totalOrders: rdOrders.length,
          totalEarnings: Math.round(net * 100) / 100,
          createdAt: rd.joiningDate,
        });
      }

      for (const v of vendorRows) {
        const pType = v.categorySlug === 'mart_vendor' ? 'mart_vendor' : 'business_partner';
        directory.push({
          partnerType: pType,
          categorySlug: v.categorySlug,
          partnerId: v.id,
          partnerCode: v.vendorCode,
          name: v.storeName,
          ownerName: v.ownerName,
          phone: v.phone,
          email: v.email || '',
          area: v.area || v.address,
          status: v.status,
          isVerified: v.isVerified,
          rating: v.rating,
          totalOrders: 0,
          totalEarnings: 0,
          createdAt: v.createdAt,
        });
      }

      const filtered = directory.filter((item) => {
        if (typeFilter !== 'all' && item.partnerType !== typeFilter && item.categorySlug !== typeFilter) {
          return false;
        }
        if (statusFilter !== 'all' && item.status !== statusFilter) return false;
        if (q) {
          const hay = `${item.name} ${item.ownerName} ${item.partnerCode} ${item.phone} ${item.email} ${item.area} ${item.categorySlug}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      res.json({ partners: filtered, totalCount: directory.length });
    } catch (error) {
      console.error('Unified directory error:', error);
      res.status(500).json({ error: 'Unable to load unified partner directory.' });
    }
  });

  router.get('/partners/:partnerType/:partnerId/profile', requireAdmin(), async (req: AdminRequest, res: Response) => {
    try {
      const partnerType = req.params.partnerType as 'restaurant' | 'rider' | 'mart_vendor' | 'business_partner';
      const partnerId = Number(req.params.partnerId);
      if (!Number.isInteger(partnerId)) return res.status(400).json({ error: 'Invalid partner ID.' });

      const [docs, vouchers, recentAudits] = await Promise.all([
        db
          .select()
          .from(partnerDocuments)
          .where(and(eq(partnerDocuments.partnerType, partnerType), eq(partnerDocuments.partnerId, partnerId)))
          .orderBy(desc(partnerDocuments.createdAt)),
        db
          .select()
          .from(paymentVouchers)
          .where(and(eq(paymentVouchers.partnerType, partnerType), eq(paymentVouchers.partnerId, partnerId)))
          .orderBy(desc(paymentVouchers.createdAt)),
        db
          .select()
          .from(auditLogs)
          .where(eq(auditLogs.entityId, String(partnerId)))
          .orderBy(desc(auditLogs.createdAt))
          .limit(30),
      ]);

      if (partnerType === 'restaurant') {
        const [rest] = await db.select().from(restaurants).where(eq(restaurants.id, partnerId)).limit(1);
        if (!rest) return res.status(404).json({ error: 'Restaurant partner not found.' });

        const [restOrders, restReviews, restTickets] = await Promise.all([
          db.select().from(orders).where(eq(orders.restaurantId, partnerId)).orderBy(desc(orders.createdAt)).limit(50),
          db.select().from(reviews).where(eq(reviews.restaurantId, partnerId)).orderBy(desc(reviews.createdAt)),
          db.select().from(supportTickets).orderBy(desc(supportTickets.createdAt)).limit(40),
        ]);

        const delivered = restOrders.filter((o) => o.status === 'delivered');
        const grossSales = Math.round(delivered.reduce((s, o) => s + o.subtotal, 0) * 100) / 100;
        const commission = Math.round(delivered.reduce((s, o) => s + Number(o.commissionAmount || 0), 0) * 100) / 100;
        const netEarnings = Math.round(delivered.reduce((s, o) => s + Number(o.restaurantSettlementAmount || 0), 0) * 100) / 100;

        return res.json({
          partnerType,
          partnerId,
          overview: {
            name: rest.name,
            code: `RST-${rest.id}`,
            status: rest.approvalStatus,
            isVerified: rest.isVerified,
            rating: rest.rating,
            totalOrders: restOrders.length,
            deliveredOrders: delivered.length,
            grossSales,
            commission,
            netEarnings,
          },
          info: rest,
          documents: docs,
          orders: restOrders,
          earnings: { grossSales, commission, netEarnings, commissionRatePercent: Math.round(rest.commissionRate * 100) },
          vouchers,
          performance: {
            rating: rest.rating,
            reviewCount: rest.reviewCount,
            avgPrepTimeMins: rest.avgPrepTimeMins,
            completionRate: restOrders.length > 0 ? Math.round((delivered.length / restOrders.length) * 100) : 0,
          },
          reviewsAndComplaints: {
            reviews: restReviews,
            complaints: restTickets.filter((t) => restOrders.some((o) => o.id === t.orderId)),
          },
          activityHistory: recentAudits,
        });
      }

      if (partnerType === 'rider') {
        const [rider] = await db.select().from(riders).where(eq(riders.id, partnerId)).limit(1);
        if (!rider) return res.status(404).json({ error: 'Rider partner not found.' });

        const [riderOrders, earnings, riderReviews, assignments, attendance] = await Promise.all([
          db.select().from(orders).where(eq(orders.riderId, partnerId)).orderBy(desc(orders.createdAt)).limit(50),
          db.select().from(riderEarnings).where(eq(riderEarnings.riderId, partnerId)).orderBy(desc(riderEarnings.createdAt)),
          db.select().from(reviews).where(eq(reviews.riderId, partnerId)).orderBy(desc(reviews.createdAt)),
          db.select().from(riderAssignments).where(eq(riderAssignments.riderId, partnerId)).orderBy(desc(riderAssignments.createdAt)).limit(40),
          db.select().from(riderAttendance).where(eq(riderAttendance.riderId, partnerId)).orderBy(desc(riderAttendance.createdAt)).limit(30),
        ]);

        const summary = calculateRiderEarningsSummary(
          earnings.map((e) => ({
            basePay: e.basePay,
            distanceBonus: e.distanceBonus,
            incentive: e.incentive,
            bonusAmount: Number(e.bonusAmount || 0),
            tipAmount: Number(e.tipAmount || 0),
            adjustmentAmount: Number(e.adjustmentAmount || 0),
            penaltyAmount: Number(e.penaltyAmount || 0),
            earningStatus: e.earningStatus,
            voucherId: e.voucherId,
            createdAt: e.createdAt,
          }))
        );

        return res.json({
          partnerType,
          partnerId,
          overview: {
            name: rider.fullName,
            code: rider.riderCode || `RDR-${rider.id}`,
            status: rider.approvalStatus,
            isVerified: rider.isVerified,
            rating: rider.rating,
            totalOrders: riderOrders.length,
            deliveredOrders: riderOrders.filter((o) => o.status === 'delivered').length,
            netEarnings: summary.netEarnings,
            pendingEarnings: summary.pendingEarnings,
            paidEarnings: summary.paidEarnings,
          },
          info: rider,
          documents: docs,
          orders: riderOrders,
          earnings: { summary, entries: earnings },
          vouchers,
          performance: {
            performanceScore: rider.performanceScore,
            acceptanceRate: rider.acceptanceRate,
            onTimeRate: rider.onTimeRate,
            cancellationRate: rider.cancellationRate,
            deliveryAccuracy: rider.deliveryAccuracy,
            verifiedComplaints: rider.verifiedComplaints,
            attendance,
          },
          reviewsAndComplaints: {
            reviews: riderReviews,
            complaints: [],
          },
          activityHistory: [...assignments, ...recentAudits],
        });
      }

      // Mart Vendor / Other Business Partner
      const [vendor] = await db.select().from(martVendors).where(eq(martVendors.id, partnerId)).limit(1);
      if (!vendor) return res.status(404).json({ error: 'Vendor partner not found.' });

      return res.json({
        partnerType,
        partnerId,
        overview: {
          name: vendor.storeName,
          code: vendor.vendorCode,
          status: vendor.status,
          isVerified: vendor.isVerified,
          rating: vendor.rating,
          totalOrders: 0,
          deliveredOrders: 0,
          netEarnings: vouchers.reduce((s, v) => s + Number(v.netPayableAmount || 0), 0),
        },
        info: vendor,
        documents: docs,
        orders: [],
        earnings: { commissionPercent: Number(vendor.commissionPercent || 12), vouchersTotal: vouchers.length },
        vouchers,
        performance: { rating: vendor.rating, reviewCount: vendor.reviewCount },
        reviewsAndComplaints: { reviews: [], complaints: [] },
        activityHistory: recentAudits,
      });
    } catch (error) {
      console.error('Partner profile error:', error);
      res.status(500).json({ error: 'Unable to load partner profile.' });
    }
  });

  // ==========================================================================
  // 10. COMPLETE ADMIN FINANCE LEDGER (FILTERED) & CONSOLIDATED OPERATIONS SNAPSHOT
  // ==========================================================================

  router.get('/finance/ledger', requireAdmin('finance'), async (req: AdminRequest, res: Response) => {
    try {
      const riderId = req.query.riderId ? Number(req.query.riderId) : undefined;
      const restaurantId = req.query.restaurantId ? Number(req.query.restaurantId) : undefined;
      const entryType = typeof req.query.entryType === 'string' && req.query.entryType !== 'all' ? req.query.entryType : undefined;
      const fromStr = typeof req.query.from === 'string' && req.query.from ? req.query.from : undefined;
      const toStr = typeof req.query.to === 'string' && req.query.to ? req.query.to : undefined;

      const conditions = [];
      if (riderId) conditions.push(eq(financialTransactions.riderId, riderId));
      if (restaurantId) conditions.push(eq(financialTransactions.restaurantId, restaurantId));
      if (entryType) conditions.push(eq(financialTransactions.entryType, entryType));
      if (fromStr) conditions.push(gte(financialTransactions.createdAt, new Date(fromStr)));
      if (toStr) {
        const end = new Date(toStr);
        end.setHours(23, 59, 59, 999);
        conditions.push(lte(financialTransactions.createdAt, end));
      }

      const [txRows, voucherRows, settlementRows, refundRows, orderRows] = await Promise.all([
        conditions.length > 0
          ? db
              .select()
              .from(financialTransactions)
              .where(and(...conditions))
              .orderBy(desc(financialTransactions.createdAt))
              .limit(300)
          : db.select().from(financialTransactions).orderBy(desc(financialTransactions.createdAt)).limit(300),
        db.select().from(paymentVouchers).orderBy(desc(paymentVouchers.createdAt)),
        db.select().from(restaurantSettlements).orderBy(desc(restaurantSettlements.createdAt)),
        db.select().from(refunds).orderBy(desc(refunds.createdAt)),
        db.select().from(orders).orderBy(desc(orders.createdAt)),
      ]);

      const filteredOrders = orderRows.filter((o) => {
        if (riderId && o.riderId !== riderId) return false;
        if (restaurantId && o.restaurantId !== restaurantId) return false;
        if (fromStr && new Date(o.createdAt) < new Date(fromStr)) return false;
        if (toStr) {
          const end = new Date(toStr);
          end.setHours(23, 59, 59, 999);
          if (new Date(o.createdAt) > end) return false;
        }
        return true;
      });

      const validOrders = filteredOrders.filter((o) => !['cancelled', 'admin_cancelled', 'customer_cancelled', 'restaurant_rejected'].includes(o.status));
      const gmv = Math.round(validOrders.reduce((s, o) => s + o.totalAmount, 0) * 100) / 100;
      const commissionEarned = Math.round(validOrders.reduce((s, o) => s + Number(o.commissionAmount || 0), 0) * 100) / 100;
      const deliveryFees = Math.round(validOrders.reduce((s, o) => s + o.deliveryFee, 0) * 100) / 100;
      const serviceFees = Math.round(validOrders.reduce((s, o) => s + o.serviceFee, 0) * 100) / 100;
      const riderCosts = Math.round(validOrders.reduce((s, o) => s + o.riderCostAmount, 0) * 100) / 100;
      const platformDiscounts = Math.round(validOrders.reduce((s, o) => s + o.platformDiscountFunded, 0) * 100) / 100;
      const refundsTotal = Math.round(refundRows.filter((r) => ['approved', 'processed'].includes(r.status)).reduce((s, r) => s + r.amount, 0) * 100) / 100;
      const vouchersPaid = Math.round(voucherRows.filter((v) => v.status === 'paid').reduce((s, v) => s + Number(v.netPayableAmount || 0), 0) * 100) / 100;
      const vouchersPending = Math.round(voucherRows.filter((v) => ['pending', 'approved'].includes(v.status)).reduce((s, v) => s + Number(v.netPayableAmount || 0), 0) * 100) / 100;

      const grossRevenue = Math.round((commissionEarned + deliveryFees + serviceFees) * 100) / 100;
      const netProfit = Math.round((grossRevenue - riderCosts - platformDiscounts - refundsTotal) * 100) / 100;

      res.json({
        summary: {
          orderCount: filteredOrders.length,
          gmv,
          commissionEarned,
          deliveryFees,
          serviceFees,
          grossRevenue,
          riderCosts,
          platformDiscounts,
          refundsTotal,
          netProfit,
          vouchersPaid,
          vouchersPending,
        },
        transactions: txRows,
        vouchers: voucherRows,
        settlements: settlementRows,
        refunds: refundRows,
      });
    } catch (error) {
      console.error('Finance ledger error:', error);
      res.status(500).json({ error: 'Unable to load financial ledger.' });
    }
  });

  router.get('/operations/snapshot', requireAdmin(), async (_req: AdminRequest, res: Response) => {
    try {
      await ensureSeeded();
      const [
        mProducts,
        mOrders,
        invItems,
        rescueRows,
        corpRows,
        catOrders,
        evBookings,
        tickets,
        pCats,
        pApps,
        mVendors,
        vouchers,
        [{ unreadCount }],
      ] = await Promise.all([
        db.select().from(martProducts).orderBy(desc(martProducts.createdAt)),
        db.select().from(martOrders).orderBy(desc(martOrders.createdAt)),
        db.select().from(inventoryItems).orderBy(desc(inventoryItems.updatedAt)),
        db.select().from(foodRescueListings).orderBy(desc(foodRescueListings.createdAt)),
        db.select().from(corporateAccounts).orderBy(desc(corporateAccounts.createdAt)),
        db.select().from(cateringOrders).orderBy(desc(cateringOrders.createdAt)),
        db.select().from(eventBookings).orderBy(desc(eventBookings.createdAt)),
        db.select().from(supportTickets).orderBy(desc(supportTickets.createdAt)),
        db.select().from(partnerCategories).orderBy(partnerCategories.sortOrder),
        db.select().from(partnerApplications).orderBy(desc(partnerApplications.createdAt)),
        db.select().from(martVendors).orderBy(desc(martVendors.createdAt)),
        db.select().from(paymentVouchers).orderBy(desc(paymentVouchers.createdAt)),
        db
          .select({ unreadCount: sql<number>`count(*)::int` })
          .from(adminNotifications)
          .where(eq(adminNotifications.isRead, false)),
      ]);

      res.json({
        martProducts: mProducts,
        martOrders: mOrders,
        inventoryItems: invItems,
        foodRescueListings: rescueRows,
        corporateAccounts: corpRows,
        cateringOrders: catOrders,
        eventBookings: evBookings,
        supportTickets: tickets,
        partnerCategories: pCats,
        partnerApplications: pApps,
        martVendors: mVendors,
        vouchers,
        unreadNotifications: unreadCount ?? 0,
      });
    } catch (error) {
      console.error('Operations snapshot error:', error);
      res.status(500).json({ error: 'Unable to load operations snapshot.' });
    }
  });

  // Admin ticket reply & status update inside Super Admin Control Center
  router.patch('/support/tickets/:id', requireAdmin(), async (req: AdminRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      const [ticket] = await db.select().from(supportTickets).where(eq(supportTickets.id, id)).limit(1);
      if (!ticket) return res.status(404).json({ error: 'Ticket not found.' });

      const b = req.body || {};
      const patch: Record<string, unknown> = { updatedAt: new Date() };
      if (b.status) patch.status = String(b.status);
      if (b.priority) patch.priority = String(b.priority);
      if (b.assignedTo !== undefined) patch.assignedTo = String(b.assignedTo);
      if (b.replyText && String(b.replyText).trim()) {
        const nextMsg = {
          id: `msg-${Date.now()}`,
          sender: `${req.admin!.fullName} (Admin)`,
          role: 'support',
          text: String(b.replyText).trim(),
          createdAt: new Date().toISOString(),
        };
        patch.messagesJson = [...(ticket.messagesJson ?? []), nextMsg];
        if (!b.status && ticket.status === 'open') patch.status = 'in_progress';
      }

      const [updated] = await db
        .update(supportTickets)
        .set(patch)
        .where(eq(supportTickets.id, id))
        .returning();

      broadcast('ticket:updated', updated);
      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: 'Unable to update support ticket.' });
    }
  });

  // ==========================================================================
  // RIDER PERFORMANCE, RIDING SCORES, REVIEWS & COMPLAINTS (REAL DB RECORDS)
  // ==========================================================================
  router.get('/riders/performance', requireAdmin('riders'), async (req: AdminRequest, res: Response) => {
    try {
      const period = String(req.query.period || 'all'); // daily | weekly | monthly | all
      const now = Date.now();
      const cutoffMs =
        period === 'daily'
          ? new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()).getTime()
          : period === 'weekly'
          ? now - 7 * 86_400_000
          : period === 'monthly'
          ? now - 30 * 86_400_000
          : 0;

      const [allRiders, allOrders, allAssignments, allReviews, allTickets, allEarnings] = await Promise.all([
        db.select().from(riders).orderBy(desc(riders.performanceScore)),
        db.select().from(orders).orderBy(desc(orders.createdAt)),
        db.select().from(riderAssignments).orderBy(desc(riderAssignments.createdAt)),
        db.select().from(reviews).orderBy(desc(reviews.createdAt)),
        db.select().from(supportTickets).orderBy(desc(supportTickets.createdAt)),
        db.select().from(riderEarnings).orderBy(desc(riderEarnings.createdAt)),
      ]);

      const inPeriod = (d: Date | string | null | undefined) => {
        if (!cutoffMs || !d) return true;
        return new Date(d).getTime() >= cutoffMs;
      };

      const orderMap = new Map(allOrders.map((o) => [o.id, o]));

      const rankings = allRiders.map((r) => {
        const myOrders = allOrders.filter((o) => o.riderId === r.id && inPeriod(o.createdAt));
        const delivered = myOrders.filter((o) => o.status === 'delivered');
        const failed = myOrders.filter((o) => ['delivery_failed', 'cancelled', 'admin_cancelled'].includes(o.status));
        const myAssignments = allAssignments.filter((a) => a.riderId === r.id && inPeriod(a.createdAt));
        const acceptedCount = myAssignments.filter((a) => ['accepted', 'completed'].includes(a.status)).length;
        const rejectedCount = myAssignments.filter((a) => a.status === 'rejected').length;

        const completionRate =
          myOrders.length > 0 ? Math.round((delivered.length / myOrders.length) * 1000) / 10 : 0;
        const acceptanceRate =
          myAssignments.length > 0 ? Math.round((acceptedCount / myAssignments.length) * 1000) / 10 : r.acceptanceRate;
        const rejectionRate =
          myAssignments.length > 0 ? Math.round((rejectedCount / myAssignments.length) * 1000) / 10 : 0;

        // Average delivery time in minutes from real timestamps on delivered orders
        const deliveryMinsList = delivered
          .map((o) => Math.max(1, Math.round((new Date(o.updatedAt).getTime() - new Date(o.createdAt).getTime()) / 60_000)))
          .filter((m) => Number.isFinite(m) && m < 360);
        const avgDeliveryMins =
          deliveryMinsList.length > 0
            ? Math.round((deliveryMinsList.reduce((s, m) => s + m, 0) / deliveryMinsList.length) * 10) / 10
            : 0;

        const onTimeCount = delivered.filter((o) => {
          const mins = (new Date(o.updatedAt).getTime() - new Date(o.createdAt).getTime()) / 60_000;
          return mins <= Math.max(30, (o.estimatedArrivalMins || 40) + 10);
        }).length;
        const onTimeRate =
          delivered.length > 0 ? Math.round((onTimeCount / delivered.length) * 1000) / 10 : r.onTimeRate;

        const myOrderIds = new Set(allOrders.filter((o) => o.riderId === r.id).map((o) => o.id));
        const myReviews = allReviews.filter((rev) => rev.orderId && myOrderIds.has(rev.orderId) && inPeriod(rev.createdAt));
        const avgRating =
          myReviews.length > 0
            ? Math.round((myReviews.reduce((s, rev) => s + (rev.riderRating || rev.rating), 0) / myReviews.length) * 100) / 100
            : r.rating;

        const myComplaints = allTickets.filter(
          (t) =>
            ((t.orderId && myOrderIds.has(t.orderId)) || t.category === 'delivery_delay') &&
            inPeriod(t.createdAt)
        );

        const myEarnRows = allEarnings.filter((e) => e.riderId === r.id && inPeriod(e.createdAt));
        const earnSummary = calculateRiderEarningsSummary(
          myEarnRows.map((e) => ({
            id: e.id,
            basePay: e.basePay,
            distanceBonus: e.distanceBonus,
            incentive: e.incentive,
            bonusAmount: Number(e.bonusAmount || 0),
            tipAmount: Number(e.tipAmount || 0),
            adjustmentAmount: Number(e.adjustmentAmount || 0),
            penaltyAmount: Number(e.penaltyAmount || 0),
            earningStatus: e.earningStatus,
            voucherId: e.voucherId,
            createdAt: e.createdAt,
          }))
        );

        // Transparent composite Riding Score (0-100) derived strictly from real records
        const computedScore =
          myOrders.length === 0 && myAssignments.length === 0 && myReviews.length === 0
            ? r.performanceScore
            : Math.max(
                0,
                Math.min(
                  100,
                  Math.round(
                    completionRate * 0.35 +
                      onTimeRate * 0.25 +
                      acceptanceRate * 0.2 +
                      Math.min(100, avgRating * 20) * 0.2 -
                      myComplaints.length * 4
                  )
                )
              );

        return {
          riderId: r.id,
          riderCode: r.riderCode || `RDR-${r.id}`,
          fullName: r.fullName,
          phone: r.phone,
          vehicleType: r.vehicleType,
          approvalStatus: r.approvalStatus,
          status: r.status,
          ridingScore: computedScore,
          totalOrders: myOrders.length,
          completedDeliveries: delivered.length,
          failedDeliveries: failed.length,
          completionRate,
          onTimeRate,
          avgDeliveryMins,
          acceptanceRate,
          rejectionRate,
          rating: avgRating,
          reviewCount: myReviews.length,
          complaintCount: myComplaints.length,
          netEarnings: earnSummary.netEarnings,
          reviews: myReviews.slice(0, 20).map((rev) => ({
            id: rev.id,
            orderId: rev.orderId,
            orderNumber: rev.orderId ? orderMap.get(rev.orderId)?.orderNumber || `#${rev.orderId}` : null,
            rating: rev.riderRating || rev.rating,
            comment: rev.comment,
            createdAt: rev.createdAt,
          })),
          complaints: myComplaints.slice(0, 20).map((t) => ({
            id: t.id,
            ticketNumber: t.ticketNumber,
            orderId: t.orderId,
            subject: t.subject,
            status: t.status,
            priority: t.priority,
            createdAt: t.createdAt,
          })),
          recentDeliveries: myOrders.slice(0, 20).map((o) => ({
            id: o.id,
            orderNumber: o.orderNumber,
            status: o.status,
            roadDistanceKm: o.roadDistanceKm,
            riderCostAmount: o.riderCostAmount,
            createdAt: o.createdAt,
            updatedAt: o.updatedAt,
          })),
        };
      });

      rankings.sort((a, b) => b.ridingScore - a.ridingScore || b.completedDeliveries - a.completedDeliveries);

      const totalCompleted = rankings.reduce((s, r) => s + r.completedDeliveries, 0);
      const totalFailed = rankings.reduce((s, r) => s + r.failedDeliveries, 0);
      const totalReviews = rankings.reduce((s, r) => s + r.reviewCount, 0);
      const totalComplaints = rankings.reduce((s, r) => s + r.complaintCount, 0);
      const avgRidingScore =
        rankings.length > 0
          ? Math.round((rankings.reduce((s, r) => s + r.ridingScore, 0) / rankings.length) * 10) / 10
          : 0;

      res.json({
        period,
        summary: {
          riderCount: rankings.length,
          avgRidingScore,
          totalCompleted,
          totalFailed,
          totalReviews,
          totalComplaints,
        },
        rankings,
      });
    } catch (error) {
      console.error('GET /api/admin/riders/performance error:', error);
      res.status(500).json({ error: 'Unable to compute rider performance report.' });
    }
  });

  // ==========================================================================
  // PARTNER-WISE FINANCIAL DASHBOARD (RESTAURANTS, MART VENDORS & RIDERS)
  // Explicitly separates Rider Earnings from FOOD EXPRESS Platform Profit
  // ==========================================================================
  router.get('/finance/partner-summary', requireAdmin('finance'), async (_req: AdminRequest, res: Response) => {
    try {
      const [
        allRestaurants,
        allMartVendors,
        allRiders,
        allOrders,
        allMartOrders,
        allRiderEarnings,
        allVouchers,
        allRefunds,
      ] = await Promise.all([
        db.select().from(restaurants).orderBy(restaurants.name),
        db.select().from(martVendors).orderBy(martVendors.storeName),
        db.select().from(riders).orderBy(riders.fullName),
        db.select().from(orders).orderBy(desc(orders.createdAt)),
        db.select().from(martOrders).orderBy(desc(martOrders.createdAt)),
        db.select().from(riderEarnings).orderBy(desc(riderEarnings.createdAt)),
        db.select().from(paymentVouchers).orderBy(desc(paymentVouchers.createdAt)),
        db.select().from(refunds).orderBy(desc(refunds.createdAt)),
      ]);

      const toP = (v: unknown) => Math.round((Number(v) || 0) * 100);
      const fromP = (p: number) => Math.round(p) / 100;

      const validFoodOrders = allOrders.filter(
        (o) => !['cancelled', 'admin_cancelled', 'customer_cancelled', 'restaurant_rejected'].includes(o.status)
      );

      // 1. Restaurant Partner Financial Profiles
      const restaurantProfiles = allRestaurants.map((rest) => {
        const myOrders = validFoodOrders.filter((o) => o.restaurantId === rest.id);
        const myOrderIds = new Set(myOrders.map((o) => o.id));
        const myVouchers = allVouchers.filter((v) => v.partnerType === 'restaurant' && v.partnerId === rest.id);
        const myRefunds = allRefunds.filter(
          (rf) => myOrderIds.has(rf.orderId) && ['approved', 'processed'].includes(rf.status)
        );

        const salesP = myOrders.reduce((s, o) => s + toP(o.subtotal), 0);
        const commissionP = myOrders.reduce((s, o) => s + toP(o.commissionAmount), 0);
        const deductionsP = myOrders.reduce((s, o) => s + toP(o.restaurantDiscountFunded), 0);
        const refundAdjP = myRefunds.reduce((s, rf) => s + toP(rf.restaurantFundedAmount), 0);
        const netPayableP = Math.max(0, salesP - commissionP - deductionsP - refundAdjP);
        const paidP = myVouchers
          .filter((v) => v.status === 'paid')
          .reduce((s, v) => s + toP(v.netPayableAmount), 0);
        const pendingP = myVouchers
          .filter((v) => ['pending', 'approved'].includes(v.status))
          .reduce((s, v) => s + toP(v.netPayableAmount), 0);
        const outstandingP = Math.max(0, netPayableP - paidP);

        return {
          partnerType: 'restaurant' as const,
          partnerId: rest.id,
          partnerName: rest.name,
          partnerCode: `REST-${rest.id}`,
          status: rest.approvalStatus,
          orderCount: myOrders.length,
          totalSales: fromP(salesP),
          totalEarnings: fromP(netPayableP),
          platformCommission: fromP(commissionP),
          deductions: fromP(deductionsP),
          refundAdjustments: fromP(refundAdjP),
          netPayable: fromP(netPayableP),
          pendingSettlement: fromP(pendingP),
          completedSettlement: fromP(paidP),
          outstandingPayable: fromP(outstandingP),
          voucherCount: myVouchers.length,
          vouchers: myVouchers,
        };
      });

      // 2. Mart Vendor Financial Profiles
      const validMartOrders = allMartOrders.filter((o) => o.status !== 'cancelled');
      const martVendorProfiles = allMartVendors.map((mv) => {
        const myVouchers = allVouchers.filter((v) => v.partnerType === 'mart_vendor' && v.partnerId === mv.id);
        // Attribute mart sales proportionally if single vendor or by voucher linkage
        const salesP = allMartVendors.length === 1 ? validMartOrders.reduce((s, o) => s + toP(o.subtotal), 0) : 0;
        const commRate = Number(mv.commissionPercent || 12) / 100;
        const commissionP = Math.round(salesP * commRate);
        const netPayableP = Math.max(0, salesP - commissionP);
        const paidP = myVouchers
          .filter((v) => v.status === 'paid')
          .reduce((s, v) => s + toP(v.netPayableAmount), 0);
        const pendingP = myVouchers
          .filter((v) => ['pending', 'approved'].includes(v.status))
          .reduce((s, v) => s + toP(v.netPayableAmount), 0);

        return {
          partnerType: 'mart_vendor' as const,
          partnerId: mv.id,
          partnerName: mv.storeName,
          partnerCode: mv.vendorCode || `MART-${mv.id}`,
          status: mv.status,
          orderCount: allMartVendors.length === 1 ? validMartOrders.length : 0,
          totalSales: fromP(salesP),
          totalEarnings: fromP(netPayableP),
          platformCommission: fromP(commissionP),
          deductions: 0,
          refundAdjustments: 0,
          netPayable: fromP(netPayableP),
          pendingSettlement: fromP(pendingP),
          completedSettlement: fromP(paidP),
          outstandingPayable: fromP(Math.max(0, netPayableP - paidP)),
          voucherCount: myVouchers.length,
          vouchers: myVouchers,
        };
      });

      // 3. Rider Partner Financial Profiles (Strict Formula: Base + Distance + Incentives + Bonuses + Tips + Adjustments - Penalties)
      const riderProfiles = allRiders.map((r) => {
        const myEarn = allRiderEarnings.filter((e) => e.riderId === r.id);
        const myVouchers = allVouchers.filter((v) => v.partnerType === 'rider' && v.partnerId === r.id);
        const completedDeliveries = allOrders.filter((o) => o.riderId === r.id && o.status === 'delivered').length;
        const sum = calculateRiderEarningsSummary(
          myEarn.map((e) => ({
            id: e.id,
            basePay: e.basePay,
            distanceBonus: e.distanceBonus,
            incentive: e.incentive,
            bonusAmount: Number(e.bonusAmount || 0),
            tipAmount: Number(e.tipAmount || 0),
            adjustmentAmount: Number(e.adjustmentAmount || 0),
            penaltyAmount: Number(e.penaltyAmount || 0),
            earningStatus: e.earningStatus,
            voucherId: e.voucherId,
            createdAt: e.createdAt,
          }))
        );

        const outstandingPayable = Math.max(0, Math.round((sum.netEarnings - sum.paidEarnings) * 100) / 100);

        return {
          partnerType: 'rider' as const,
          partnerId: r.id,
          partnerName: r.fullName,
          partnerCode: r.riderCode || `RDR-${r.id}`,
          status: r.approvalStatus,
          orderCount: completedDeliveries,
          totalSales: 0,
          totalEarnings: sum.netEarnings,
          platformCommission: 0,
          deductions: sum.penaltiesTotal,
          refundAdjustments: 0,
          netPayable: sum.netEarnings,
          pendingSettlement: sum.pendingEarnings,
          approvedSettlement: sum.approvedEarnings,
          completedSettlement: sum.paidEarnings,
          outstandingPayable,
          breakdown: sum,
          voucherCount: myVouchers.length,
          vouchers: myVouchers,
        };
      });

      // Explicit Platform Profit vs Rider Earnings Summary
      const foodCommP = validFoodOrders.reduce((s, o) => s + toP(o.commissionAmount), 0);
      const martCommP = martVendorProfiles.reduce((s, m) => s + toP(m.platformCommission), 0);
      const delivFeeP = validFoodOrders.reduce((s, o) => s + toP(o.deliveryFee), 0) + validMartOrders.reduce((s, o) => s + toP(o.deliveryFee), 0);
      const serviceFeeP = validFoodOrders.reduce((s, o) => s + toP(o.serviceFee), 0);
      const platformRevenueP = foodCommP + martCommP + delivFeeP + serviceFeeP;

      const totalRiderEarningsP = riderProfiles.reduce((s, r) => s + toP(r.netPayable), 0);
      const platformDiscountsP = validFoodOrders.reduce((s, o) => s + toP(o.platformDiscountFunded), 0);
      const platformRefundsP = allRefunds
        .filter((rf) => ['approved', 'processed'].includes(rf.status))
        .reduce((s, rf) => s + toP(rf.platformFundedAmount), 0);
      const platformNetProfitP = platformRevenueP - totalRiderEarningsP - platformDiscountsP - platformRefundsP;

      res.json({
        separationSummary: {
          platformRevenue: fromP(platformRevenueP),
          restaurantCommission: fromP(foodCommP),
          martVendorCommission: fromP(martCommP),
          deliveryFeeRevenue: fromP(delivFeeP),
          serviceFeeRevenue: fromP(serviceFeeP),
          totalRiderEarnings: fromP(totalRiderEarningsP),
          platformDiscounts: fromP(platformDiscountsP),
          platformRefunds: fromP(platformRefundsP),
          platformNetProfit: fromP(platformNetProfitP),
          note: 'Rider Earnings are treated strictly as delivery payout liability/cost and are NEVER counted as FOOD EXPRESS Platform Profit.',
        },
        restaurants: restaurantProfiles,
        martVendors: martVendorProfiles,
        riders: riderProfiles,
      });
    } catch (error) {
      console.error('GET /api/admin/finance/partner-summary error:', error);
      res.status(500).json({ error: 'Unable to load partner-wise financial profiles.' });
    }
  });

  // ==========================================================================
  // VERIFIED REVIEWS & RATINGS AGGREGATOR (RESTAURANT, FOOD & RIDER REVIEWS)
  // ==========================================================================
  router.get('/reviews', requireAdmin(), async (_req: AdminRequest, res: Response) => {
    try {
      const [allReviews, allRestaurants, allOrders, allRiders, allUsers] = await Promise.all([
        db.select().from(reviews).orderBy(desc(reviews.createdAt)),
        db.select().from(restaurants),
        db.select().from(orders),
        db.select().from(riders),
        db.select().from(users),
      ]);

      const restMap = new Map(allRestaurants.map((r) => [r.id, r]));
      const orderMap = new Map(allOrders.map((o) => [o.id, o]));
      const riderMap = new Map(allRiders.map((r) => [r.id, r]));
      const userMap = new Map(allUsers.map((u) => [u.id, u]));

      const enriched = allReviews.map((rev) => {
        const rest = restMap.get(rev.restaurantId);
        const ord = rev.orderId ? orderMap.get(rev.orderId) : undefined;
        const effectiveRiderId = rev.riderId ?? ord?.riderId ?? null;
        const rider = effectiveRiderId ? riderMap.get(effectiveRiderId) : undefined;
        const customer = rev.userId ? userMap.get(rev.userId) : undefined;
        return {
          id: rev.id,
          restaurantId: rev.restaurantId,
          restaurantName: rest?.name || `Restaurant #${rev.restaurantId}`,
          orderId: rev.orderId,
          orderNumber: ord?.orderNumber || null,
          riderId: rider?.id ?? effectiveRiderId,
          riderName: rider?.fullName || null,
          customerName: customer?.fullName || rev.reviewerName || ord?.customerName || 'Verified Customer',
          rating: rev.rating,
          foodRating: rev.rating,
          riderRating: rev.riderRating ?? null,
          comment: rev.comment || '',
          createdAt: rev.createdAt,
        };
      });

      const avgOverall =
        enriched.length > 0
          ? Math.round((enriched.reduce((s, r) => s + r.rating, 0) / enriched.length) * 100) / 100
          : 0;
      const riderRated = enriched.filter((r) => r.riderRating != null);
      const avgRider =
        riderRated.length > 0
          ? Math.round((riderRated.reduce((s, r) => s + (r.riderRating || 0), 0) / riderRated.length) * 100) / 100
          : 0;

      res.json({
        summary: {
          totalReviews: enriched.length,
          avgOverallRating: avgOverall,
          avgRiderRating: avgRider,
          fiveStarCount: enriched.filter((r) => r.rating >= 5).length,
          lowRatingCount: enriched.filter((r) => r.rating <= 2).length,
        },
        reviews: enriched,
      });
    } catch (error) {
      console.error('GET /api/admin/reviews error:', error);
      res.status(500).json({ error: 'Unable to load verified reviews.' });
    }
  });

  return router;
}
