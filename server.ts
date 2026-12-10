import express, { Request, Response, NextFunction } from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { WebSocketServer, WebSocket } from 'ws';
import { z } from 'zod';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from './src/db/index.ts';
import {
  addresses,
  auditLogs,
  commissionRecords,
  coupons,
  customerProfiles,
  deliveryAssignments,
  deliveryZones,
  financialTransactions,
  foodAddons,
  foodCategories,
  foodItems,
  foodVariants,
  loyaltyTransactions,
  notifications,
  orderItems,
  orders,
  orderStatusHistory,
  partnerApplications,
  partnerCategories,
  payments,
  promotions,
  refunds,
  restaurants,
  restaurantSettlements,
  restaurantStaff,
  reviews,
  riderAssignments,
  riderEarnings,
  riderLocations,
  riders,
  routeCalculations,
  supportTickets,
  users,
} from './src/db/schema.ts';
import { ensureSeeded } from './src/db/seed.ts';
import { AuthRequest, optionalAuth, requireAuth } from './src/middleware/auth.ts';
import {
  runFoodAssistant,
  runFraudAudit,
  runRestaurantInsights,
  runSupportCopilot,
} from './src/lib/gemini.ts';
import { ensureEnvBootstrapAdmin, getOrCreatePlatformSettings } from './src/lib/adminAuth.ts';
import {
  calculateCustomerOrder,
  calculateGatewayFee,
  calculateRestaurantSettlement,
  calculateRiderEarningLineNet,
  calculateRiderEarningsSummary,
  calculateRiderPayment,
  calculateRoadDeliveryFee,
} from './src/lib/financialEngine.ts';
import { ALL_ORDER_STATUSES, validateOrderStatusTransition } from './src/lib/orderWorkflow.ts';
import { computeDrivingRoute, MapsApiError } from './src/lib/googleMaps.ts';
import { createAdminRouter } from './src/routes/adminRouter.ts';
import {
  createAdminConsolidationRouter,
  createAdminNotification,
} from './src/routes/adminConsolidationRouter.ts';
import { createMapsRouter, getActiveDeliveryPricingRule } from './src/routes/mapsRouter.ts';
import { ensureV2Seeded } from './src/db/seedV2.ts';
import { createV2Router } from './src/routes/v2Router.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', (request, socket, head) => {
  const urlPath = request.url?.split('?')[0];
  if (urlPath === '/ws') {
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  }
});

app.use(express.json({ limit: '6mb' }));

// Simple sliding-window in-memory rate limiter for API security
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function rateLimit(maxPerMinute = 180) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = req.ip || 'unknown';
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      rateBuckets.set(key, { count: 1, resetAt: now + 60_000 });
      return next();
    }
    if (bucket.count >= maxPerMinute) {
      return res.status(429).json({ error: 'Too many requests. Please slow down briefly.' });
    }
    bucket.count += 1;
    next();
  };
}

app.use('/api', rateLimit(240));

// WebSocket Broadcast Hub
function broadcast(event: string, payload: unknown) {
  const data = JSON.stringify({ event, payload, ts: Date.now() });
  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(data);
    }
  });
}

wss.on('connection', (ws) => {
  ws.send(JSON.stringify({ event: 'ws:connected', payload: { ok: true }, ts: Date.now() }));
});

// Helper: Haversine distance in km
function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
}

async function logAudit(
  actorUid: string,
  actorRole: string,
  action: string,
  entityType: string,
  entityId: string | number,
  detailsJson: Record<string, unknown> = {}
) {
  try {
    await db.insert(auditLogs).values({
      actorUid,
      actorRole,
      action,
      entityType,
      entityId: String(entityId),
      detailsJson,
    });
  } catch (err) {
    console.error('Audit log write failed:', err);
  }
}

async function hydrateOrders(orderRows: (typeof orders.$inferSelect)[]) {
  if (orderRows.length === 0) return [];
  const orderIds = orderRows.map((o) => o.id);
  const restIds = Array.from(new Set(orderRows.map((o) => o.restaurantId)));
  const riderIds = Array.from(
    new Set(orderRows.map((o) => o.riderId).filter((id): id is number => id !== null))
  );

  const [allItems, allHistory, allPayments, allRests, allRiders, allReviews] = await Promise.all([
    db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds)),
    db
      .select()
      .from(orderStatusHistory)
      .where(inArray(orderStatusHistory.orderId, orderIds))
      .orderBy(orderStatusHistory.createdAt),
    db.select().from(payments).where(inArray(payments.orderId, orderIds)),
    db.select().from(restaurants).where(inArray(restaurants.id, restIds)),
    riderIds.length > 0 ? db.select().from(riders).where(inArray(riders.id, riderIds)) : Promise.resolve([]),
    db
      .select()
      .from(reviews)
      .where(inArray(reviews.orderId, orderIds))
      .orderBy(desc(reviews.createdAt)),
  ]);

  const restMap = new Map(allRests.map((r) => [r.id, r]));
  const riderMap = new Map(allRiders.map((r) => [r.id, r]));
  const reviewMap = new Map<number, typeof reviews.$inferSelect>();
  for (const rev of allReviews) {
    if (rev.orderId !== null && !reviewMap.has(rev.orderId)) {
      reviewMap.set(rev.orderId, rev);
    }
  }

  return orderRows.map((o) => {
    const rest = restMap.get(o.restaurantId);
    const rider = o.riderId ? riderMap.get(o.riderId) ?? null : null;
    const pay = allPayments.find((p) => p.orderId === o.id) ?? null;
    const rev = reviewMap.get(o.id) ?? null;
    return {
      ...o,
      restaurantName: rest?.name ?? 'Partner Kitchen',
      restaurantAddress: rest?.address ?? '',
      restaurantPhone: rest?.phone ?? '',
      restaurantLat: rest?.lat ?? 23.7925,
      restaurantLng: rest?.lng ?? 90.4078,
      rider,
      items: allItems.filter((i) => i.orderId === o.id),
      statusHistory: allHistory.filter((h) => h.orderId === o.id),
      review: rev,
      payment: pay
        ? {
            id: pay.id,
            gateway: pay.gateway,
            transactionRef: pay.transactionRef,
            amount: pay.amount,
            status: pay.status,
          }
        : null,
    };
  });
}

// ============================================================================
// PUBLIC CATALOG, SEARCH & ZONES
// ============================================================================

app.get('/api/catalog', async (req: Request, res: Response) => {
  try {
    await ensureSeeded();
    await ensureV2Seeded();
    const rawLat = req.query.lat !== undefined ? Number(req.query.lat) : NaN;
    const rawLng = req.query.lng !== undefined ? Number(req.query.lng) : NaN;
    const hasRealCoords = Number.isFinite(rawLat) && Number.isFinite(rawLng);

    const [catRows, restRows, itemRows, variantRows, addonRows, promoRows, couponRows, zoneRows, settings, activePricingRule] =
      await Promise.all([
        db.select().from(foodCategories).orderBy(foodCategories.sortOrder),
        db
          .select()
          .from(restaurants)
          .where(and(eq(restaurants.approvalStatus, 'approved'), eq(restaurants.isVerified, true)))
          .orderBy(desc(restaurants.isFeatured), desc(restaurants.rating)),
        db.select().from(foodItems).orderBy(desc(foodItems.isFeatured), desc(foodItems.isTrending)),
        db.select().from(foodVariants),
        db.select().from(foodAddons),
        db.select().from(promotions).where(eq(promotions.isActive, true)).orderBy(promotions.sortOrder),
        db.select().from(coupons).where(eq(coupons.isActive, true)),
        db.select().from(deliveryZones).where(eq(deliveryZones.isActive, true)).orderBy(deliveryZones.name),
        getOrCreatePlatformSettings(),
        getActiveDeliveryPricingRule(),
      ]);

    const approvedRestIds = new Set(restRows.map((r) => r.id));
    const restNameById = new Map(restRows.map((r) => [r.id, r.name]));

    const enrichedRestaurants = restRows.map((r) => {
      const distanceKm = hasRealCoords ? haversineKm(rawLat, rawLng, r.lat, r.lng) : null;
      const radius = r.deliveryRadiusKm || settings.defaultDeliveryRadiusKm || 6;
      return {
        ...r,
        distanceKm,
        withinCoverage: distanceKm !== null ? distanceKm <= radius : true,
      };
    });

    const enrichedItems = itemRows
      .filter((item) => approvedRestIds.has(item.restaurantId))
      .map((item) => ({
        ...item,
        restaurantName: restNameById.get(item.restaurantId) ?? '',
        variants: variantRows.filter((v) => v.foodItemId === item.id),
        addons: addonRows.filter((a) => a.foodItemId === item.id),
      }));

    res.json({
      categories: catRows,
      restaurants: enrichedRestaurants,
      trendingItems: enrichedItems.filter((i) => (i.isTrending || i.isFeatured) && i.isAvailable),
      allItems: enrichedItems,
      promotions: promoRows,
      coupons: couponRows,
      deliveryZones: zoneRows,
      deliveryPricingRule: activePricingRule,
      platformSettings: settings,
    });
  } catch (error) {
    console.error('Catalog load error:', error);
    res.status(500).json({ error: 'Unable to load catalog right now. Please try again.' });
  }
});

app.get('/api/restaurants/:id', async (req: Request, res: Response) => {
  try {
    await ensureSeeded();
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      return res.status(400).json({ error: 'Invalid restaurant ID' });
    }

    const [rest] = await db.select().from(restaurants).where(eq(restaurants.id, id)).limit(1);
    if (!rest) {
      return res.status(404).json({ error: 'Restaurant not found' });
    }

    const [items, reviewRows] = await Promise.all([
      db.select().from(foodItems).where(eq(foodItems.restaurantId, id)),
      db.select().from(reviews).where(eq(reviews.restaurantId, id)).orderBy(desc(reviews.createdAt)),
    ]);

    const itemIds = items.map((i) => i.id);
    const [variants, addons] =
      itemIds.length > 0
        ? await Promise.all([
            db.select().from(foodVariants).where(inArray(foodVariants.foodItemId, itemIds)),
            db.select().from(foodAddons).where(inArray(foodAddons.foodItemId, itemIds)),
          ])
        : [[], []];

    res.json({
      restaurant: rest,
      items: items.map((item) => ({
        ...item,
        restaurantName: rest.name,
        variants: variants.filter((v) => v.foodItemId === item.id),
        addons: addons.filter((a) => a.foodItemId === item.id),
      })),
      reviews: reviewRows,
    });
  } catch (error) {
    console.error('Restaurant detail error:', error);
    res.status(500).json({ error: 'Failed to load restaurant details.' });
  }
});

app.post('/api/coupons/validate', async (req: Request, res: Response) => {
  try {
    const schema = z.object({
      code: z.string().min(2).max(40),
      subtotal: z.number().nonnegative(),
      deliveryFee: z.number().nonnegative().default(0),
      restaurantId: z.number().int().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid coupon validation request.' });
    }

    const { code, subtotal, deliveryFee, restaurantId } = parsed.data;
    const [coupon] = await db
      .select()
      .from(coupons)
      .where(and(eq(coupons.code, code.trim().toUpperCase()), eq(coupons.isActive, true)))
      .limit(1);

    if (!coupon) {
      return res.status(404).json({ error: 'Coupon code is invalid or expired.' });
    }
    if (coupon.restaurantId && restaurantId && coupon.restaurantId !== restaurantId) {
      return res.status(400).json({ error: 'This coupon is only valid for a specific restaurant.' });
    }
    if (subtotal < coupon.minOrderAmount) {
      return res.status(400).json({
        error: `Minimum order of ৳${coupon.minOrderAmount} required for ${coupon.code}.`,
      });
    }

    let discountAmount = 0;
    if (coupon.discountType === 'percentage') {
      discountAmount = Math.min((subtotal * coupon.discountValue) / 100, coupon.maxDiscount);
    } else if (coupon.discountType === 'fixed') {
      discountAmount = Math.min(coupon.discountValue, subtotal);
    } else if (coupon.discountType === 'free_delivery') {
      discountAmount = Math.min(deliveryFee, coupon.maxDiscount);
    }

    res.json({
      valid: true,
      coupon,
      discountAmount: Math.round(discountAmount),
    });
  } catch (error) {
    console.error('Coupon validate error:', error);
    res.status(500).json({ error: 'Could not validate coupon.' });
  }
});

// ============================================================================
// CUSTOMER ACCOUNT, PROFILE, ADDRESSES & REVIEWS
// ============================================================================

app.get('/api/me', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureSeeded();
    const user = req.dbUser!;

    const [[profile], addrRows, notifRows, loyaltyRows] = await Promise.all([
      db.select().from(customerProfiles).where(eq(customerProfiles.userId, user.id)).limit(1),
      db.select().from(addresses).where(eq(addresses.userId, user.id)).orderBy(desc(addresses.isDefault)),
      db.select().from(notifications).where(eq(notifications.userId, user.id)).orderBy(desc(notifications.createdAt)).limit(20),
      db.select().from(loyaltyTransactions).where(eq(loyaltyTransactions.userId, user.id)).orderBy(desc(loyaltyTransactions.createdAt)).limit(20),
    ]);

    res.json({
      user,
      profile: profile ?? {
        walletBalance: 500,
        loyaltyPoints: 150,
        dietaryPreferences: [],
        savedRestaurantIds: [],
        favoriteItemIds: [],
        referralCode: `FE${user.id}100`,
      },
      addresses: addrRows,
      notifications: notifRows,
      loyaltyTransactions: loyaltyRows,
    });
  } catch (error) {
    console.error('GET /api/me error:', error);
    res.status(500).json({ error: 'Failed to load profile.' });
  }
});

app.patch('/api/me/profile', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      fullName: z.string().min(2).max(100).optional(),
      phone: z.string().min(6).max(30).optional(),
      role: z.enum(['customer', 'restaurant_owner', 'rider', 'admin', 'support']).optional(),
      dietaryPreferences: z.array(z.string()).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid profile fields.' });
    }

    const user = req.dbUser!;
    const updates: Partial<typeof users.$inferInsert> = {};
    if (parsed.data.fullName) updates.fullName = parsed.data.fullName;
    if (parsed.data.phone) updates.phone = parsed.data.phone;
    if (parsed.data.role) updates.role = parsed.data.role;

    const [updatedUser] =
      Object.keys(updates).length > 0
        ? await db.update(users).set(updates).where(eq(users.id, user.id)).returning()
        : [user];

    if (parsed.data.dietaryPreferences) {
      await db
        .update(customerProfiles)
        .set({ dietaryPreferences: parsed.data.dietaryPreferences, updatedAt: new Date() })
        .where(eq(customerProfiles.userId, user.id));
    }

    await logAudit(user.uid, updatedUser.role, 'profile:update', 'user', user.id, parsed.data);
    res.json({ user: updatedUser });
  } catch (error) {
    console.error('PATCH /api/me/profile error:', error);
    res.status(500).json({ error: 'Failed to update profile.' });
  }
});

app.post('/api/me/addresses', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      label: z.string().min(1).max(40),
      streetAddress: z.string().min(3).max(200),
      division: z.string().max(60).optional(),
      district: z.string().max(60).optional(),
      thana: z.string().max(60).optional(),
      area: z.string().min(2).max(80),
      road: z.string().max(80).optional(),
      houseNumber: z.string().max(60).optional(),
      apartment: z.string().max(60).optional(),
      lat: z.number(),
      lng: z.number(),
      instructions: z.string().max(200).optional(),
      isDefault: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Please complete all required address fields.' });
    }

    const user = req.dbUser!;
    if (parsed.data.isDefault) {
      await db.update(addresses).set({ isDefault: false }).where(eq(addresses.userId, user.id));
    }

    const [created] = await db
      .insert(addresses)
      .values({
        userId: user.id,
        label: parsed.data.label,
        streetAddress: parsed.data.streetAddress,
        division: parsed.data.division || 'Dhaka',
        district: parsed.data.district || 'Dhaka',
        thana: parsed.data.thana || parsed.data.area,
        area: parsed.data.area,
        road: parsed.data.road ?? '',
        houseNumber: parsed.data.houseNumber ?? '',
        apartment: parsed.data.apartment ?? '',
        city: parsed.data.district || 'Dhaka',
        lat: parsed.data.lat,
        lng: parsed.data.lng,
        instructions: parsed.data.instructions ?? '',
        isDefault: parsed.data.isDefault ?? true,
      })
      .returning();

    res.status(201).json(created);
  } catch (error) {
    console.error('POST /api/me/addresses error:', error);
    res.status(500).json({ error: 'Failed to save address.' });
  }
});

app.delete('/api/me/addresses/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const user = req.dbUser!;
    await db
      .delete(addresses)
      .where(and(eq(addresses.id, id), eq(addresses.userId, user.id)));
    res.json({ ok: true });
  } catch (error) {
    console.error('DELETE address error:', error);
    res.status(500).json({ error: 'Failed to delete address.' });
  }
});

app.post('/api/me/favorites', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      type: z.enum(['restaurant', 'item']),
      targetId: z.number().int(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid favorite request.' });

    const user = req.dbUser!;
    const [profile] = await db
      .select()
      .from(customerProfiles)
      .where(eq(customerProfiles.userId, user.id))
      .limit(1);

    if (!profile) return res.status(404).json({ error: 'Profile not found.' });

    if (parsed.data.type === 'restaurant') {
      const list = profile.savedRestaurantIds ?? [];
      const next = list.includes(parsed.data.targetId)
        ? list.filter((x) => x !== parsed.data.targetId)
        : [...list, parsed.data.targetId];
      const [updated] = await db
        .update(customerProfiles)
        .set({ savedRestaurantIds: next, updatedAt: new Date() })
        .where(eq(customerProfiles.userId, user.id))
        .returning();
      return res.json(updated);
    } else {
      const list = profile.favoriteItemIds ?? [];
      const next = list.includes(parsed.data.targetId)
        ? list.filter((x) => x !== parsed.data.targetId)
        : [...list, parsed.data.targetId];
      const [updated] = await db
        .update(customerProfiles)
        .set({ favoriteItemIds: next, updatedAt: new Date() })
        .where(eq(customerProfiles.userId, user.id))
        .returning();
      return res.json(updated);
    }
  } catch (error) {
    console.error('Toggle favorite error:', error);
    res.status(500).json({ error: 'Failed to update favorites.' });
  }
});

app.post('/api/reviews', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      restaurantId: z.number().int().optional(),
      orderId: z.number().int().optional(),
      riderId: z.number().int().optional(),
      rating: z.number().int().min(1).max(5),
      riderRating: z.number().int().min(1).max(5).optional(),
      comment: z.string().trim().min(3).max(500),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Please select a star rating (1–5) and write a review between 3 and 500 characters.',
      });
    }

    const user = req.dbUser!;
    let targetRestaurantId = parsed.data.restaurantId ?? null;
    let targetRiderId = parsed.data.riderId ?? null;
    const targetOrderId = parsed.data.orderId ?? null;

    if (targetOrderId !== null) {
      const [orderRow] = await db
        .select()
        .from(orders)
        .where(eq(orders.id, targetOrderId))
        .limit(1);

      if (!orderRow) {
        return res.status(404).json({ error: 'Order not found.' });
      }
      if (orderRow.customerId !== null && orderRow.customerId !== user.id && user.role !== 'admin') {
        return res.status(403).json({ error: 'You can only review your own orders.' });
      }
      if (orderRow.status !== 'delivered' && user.role !== 'admin') {
        return res
          .status(400)
          .json({ error: 'Reviews can only be submitted after an order has been delivered.' });
      }

      // Authoritative association with the restaurant (and rider) from the persisted order
      targetRestaurantId = orderRow.restaurantId;
      targetRiderId = orderRow.riderId ?? targetRiderId;
    }

    if (!targetRestaurantId) {
      return res.status(400).json({ error: 'A valid restaurant association is required.' });
    }

    const [restaurantRow] = await db
      .select()
      .from(restaurants)
      .where(eq(restaurants.id, targetRestaurantId))
      .limit(1);

    if (!restaurantRow) {
      return res.status(404).json({ error: 'Associated restaurant not found.' });
    }

    // Upsert review per (orderId, userId) so customers can refine feedback without duplicate rows
    let savedReview: typeof reviews.$inferSelect;
    let wasUpdated = false;

    if (targetOrderId !== null) {
      const [existing] = await db
        .select()
        .from(reviews)
        .where(and(eq(reviews.orderId, targetOrderId), eq(reviews.userId, user.id)))
        .limit(1);

      if (existing) {
        const [updated] = await db
          .update(reviews)
          .set({
            restaurantId: targetRestaurantId,
            riderId: targetRiderId,
            rating: parsed.data.rating,
            riderRating: parsed.data.riderRating ?? existing.riderRating,
            comment: parsed.data.comment,
            reviewerName: user.fullName,
            createdAt: new Date(),
          })
          .where(eq(reviews.id, existing.id))
          .returning();
        savedReview = updated;
        wasUpdated = true;
      } else {
        const [created] = await db
          .insert(reviews)
          .values({
            userId: user.id,
            reviewerName: user.fullName,
            restaurantId: targetRestaurantId,
            orderId: targetOrderId,
            riderId: targetRiderId,
            rating: parsed.data.rating,
            riderRating: parsed.data.riderRating ?? null,
            comment: parsed.data.comment,
          })
          .returning();
        savedReview = created;
      }
    } else {
      const [created] = await db
        .insert(reviews)
        .values({
          userId: user.id,
          reviewerName: user.fullName,
          restaurantId: targetRestaurantId,
          orderId: null,
          riderId: targetRiderId,
          rating: parsed.data.rating,
          riderRating: parsed.data.riderRating ?? null,
          comment: parsed.data.comment,
        })
        .returning();
      savedReview = created;
    }

    // Recalculate restaurant average rating & review count in PostgreSQL
    const allRestReviews = await db
      .select()
      .from(reviews)
      .where(eq(reviews.restaurantId, targetRestaurantId));

    const avg =
      allRestReviews.reduce((acc, r) => acc + r.rating, 0) / Math.max(allRestReviews.length, 1);
    const updatedRestaurantRating = Math.round(avg * 10) / 10;

    await db
      .update(restaurants)
      .set({
        rating: updatedRestaurantRating,
        reviewCount: allRestReviews.length,
      })
      .where(eq(restaurants.id, targetRestaurantId));

    // Recalculate rider average rating if delivery rider feedback was submitted
    if (targetRiderId && savedReview.riderRating) {
      const allRiderReviews = await db
        .select()
        .from(reviews)
        .where(eq(reviews.riderId, targetRiderId));
      const rated = allRiderReviews.filter((r) => r.riderRating !== null);
      if (rated.length > 0) {
        const riderAvg =
          rated.reduce((acc, r) => acc + (r.riderRating ?? 0), 0) / rated.length;
        await db
          .update(riders)
          .set({ rating: Math.round(riderAvg * 10) / 10 })
          .where(eq(riders.id, targetRiderId));
      }
    }

    broadcast('review:updated', {
      restaurantId: targetRestaurantId,
      orderId: targetOrderId,
      rating: updatedRestaurantRating,
      reviewCount: allRestReviews.length,
    });

    res.status(wasUpdated ? 200 : 201).json({
      ...savedReview,
      restaurantRating: updatedRestaurantRating,
      restaurantReviewCount: allRestReviews.length,
      updated: wasUpdated,
    });
  } catch (error) {
    console.error('POST /api/reviews error:', error);
    res.status(500).json({ error: 'Failed to submit review.' });
  }
});

// ============================================================================
// ORDERS, CHECKOUT, PAYMENTS & REAL-TIME LIFECYCLE
// ============================================================================

app.get('/api/orders', optionalAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureSeeded();
    const restaurantId = req.query.restaurantId ? Number(req.query.restaurantId) : undefined;
    const riderId = req.query.riderId ? Number(req.query.riderId) : undefined;
    const mine = req.query.mine === 'true';

    const conditions = [];
    if (restaurantId) conditions.push(eq(orders.restaurantId, restaurantId));
    if (riderId) conditions.push(eq(orders.riderId, riderId));
    if (mine && req.dbUser) conditions.push(eq(orders.customerId, req.dbUser.id));

    const rows =
      conditions.length > 0
        ? await db
            .select()
            .from(orders)
            .where(and(...conditions))
            .orderBy(desc(orders.createdAt))
            .limit(60)
        : await db.select().from(orders).orderBy(desc(orders.createdAt)).limit(60);

    const hydrated = await hydrateOrders(rows);
    res.json(hydrated);
  } catch (error) {
    console.error('GET /api/orders error:', error);
    res.status(500).json({ error: 'Failed to fetch orders.' });
  }
});

app.get('/api/orders/:id', async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid order ID' });
    const rows = await db.select().from(orders).where(eq(orders.id, id)).limit(1);
    if (rows.length === 0) return res.status(404).json({ error: 'Order not found' });
    const [hydrated] = await hydrateOrders(rows);
    res.json(hydrated);
  } catch (error) {
    console.error('GET /api/orders/:id error:', error);
    res.status(500).json({ error: 'Failed to fetch order.' });
  }
});

app.post('/api/orders', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureSeeded();
    const schema = z.object({
      restaurantId: z.number().int(),
      deliveryAddress: z.string().min(4).max(250),
      deliveryArea: z.string().min(2).max(80),
      deliveryLat: z.number().min(-90).max(90),
      deliveryLng: z.number().min(-180).max(180),
      contactPhone: z.string().min(6).max(30),
      deliveryInstructions: z.string().max(250).optional(),
      isAsap: z.boolean().default(true),
      scheduledFor: z.string().optional(),
      paymentMethod: z.enum(['cod', 'bkash', 'nagad', 'card', 'wallet']),
      couponCode: z.string().optional(),
      idempotencyKey: z.string().max(120).optional(),
      items: z
        .array(
          z.object({
            foodItemId: z.number().int(),
            variantName: z.string().optional(),
            addons: z.array(z.object({ name: z.string(), price: z.number() })).default([]),
            quantity: z.number().int().min(1).max(30),
            specialInstructions: z.string().max(200).optional(),
          })
        )
        .min(1),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Please set a verified delivery GPS location and complete checkout details.' });
    }

    const user = req.dbUser!;
    const data = parsed.data;

    // Prevent duplicate order submission via idempotency key
    const rawIdemKey =
      (typeof req.headers['idempotency-key'] === 'string' && req.headers['idempotency-key'].trim()) ||
      data.idempotencyKey?.trim() ||
      null;
    if (rawIdemKey) {
      const existingDup = await db
        .select()
        .from(orders)
        .where(eq(orders.idempotencyKey, rawIdemKey))
        .limit(1);
      if (existingDup.length > 0) {
        const [hydratedExisting] = await hydrateOrders(existingDup);
        return res.status(200).json(hydratedExisting);
      }
    }

    const [rest] = await db
      .select()
      .from(restaurants)
      .where(eq(restaurants.id, data.restaurantId))
      .limit(1);
    if (!rest) return res.status(404).json({ error: 'Restaurant not found.' });
    if (!rest.isVerified || rest.approvalStatus !== 'approved') {
      return res.status(400).json({ error: `${rest.name} is not an active verified Food Express Partner.` });
    }
    if (!rest.isOpen || rest.isTemporarilyClosed) {
      return res.status(400).json({ error: `${rest.name} is currently closed for new orders.` });
    }

    const foodIds = data.items.map((i) => i.foodItemId);
    const [dbItems, dbVariants, dbAddons, zoneRows, pricingRule] = await Promise.all([
      db.select().from(foodItems).where(inArray(foodItems.id, foodIds)),
      db.select().from(foodVariants).where(inArray(foodVariants.foodItemId, foodIds)),
      db.select().from(foodAddons).where(inArray(foodAddons.foodItemId, foodIds)),
      db.select().from(deliveryZones).where(eq(deliveryZones.name, data.deliveryArea)).limit(1),
      getActiveDeliveryPricingRule(),
    ]);

    const itemMap = new Map(dbItems.map((i) => [i.id, i]));
    const engineItems: { unitBasePrice: number; itemDiscountPercent: number; quantity: number; discountFundedBy: 'restaurant' }[] = [];
    let preCouponNetFood = 0;
    const computedLineItems: {
      foodItemId: number;
      itemName: string;
      variantName: string | null;
      addonsJson: { name: string; price: number }[];
      quantity: number;
      unitPrice: number;
      totalPrice: number;
      specialInstructions: string;
    }[] = [];

    for (const reqItem of data.items) {
      const dbItem = itemMap.get(reqItem.foodItemId);
      if (!dbItem || dbItem.restaurantId !== rest.id || !dbItem.isAvailable) {
        return res.status(400).json({ error: 'One or more items in your cart are unavailable.' });
      }
      const matchedVariant = reqItem.variantName
        ? dbVariants.find((v) => v.foodItemId === dbItem.id && v.name === reqItem.variantName)
        : undefined;
      const variantDelta = matchedVariant?.priceDelta ?? 0;

      const verifiedAddons: { name: string; price: number }[] = [];
      let addonsTotal = 0;
      for (const a of reqItem.addons) {
        const dbAddon = dbAddons.find((da) => da.foodItemId === dbItem.id && da.name === a.name);
        if (dbAddon) {
          verifiedAddons.push({ name: dbAddon.name, price: dbAddon.price });
          addonsTotal += dbAddon.price;
        }
      }

      const unitGross = Math.max(1, dbItem.basePrice + variantDelta + addonsTotal);
      const effectiveUnit =
        dbItem.discountPercent > 0
          ? Math.round(unitGross * (1 - dbItem.discountPercent / 100) * 100) / 100
          : unitGross;
      preCouponNetFood += effectiveUnit * reqItem.quantity;

      engineItems.push({
        unitBasePrice: unitGross,
        itemDiscountPercent: dbItem.discountPercent || 0,
        quantity: reqItem.quantity,
        discountFundedBy: 'restaurant',
      });

      computedLineItems.push({
        foodItemId: dbItem.id,
        itemName: dbItem.name,
        variantName: matchedVariant?.name ?? null,
        addonsJson: verifiedAddons,
        quantity: reqItem.quantity,
        unitPrice: effectiveUnit,
        totalPrice: Math.round(effectiveUnit * reqItem.quantity * 100) / 100,
        specialInstructions: reqItem.specialInstructions ?? '',
      });
    }

    if (preCouponNetFood < rest.minOrderAmount) {
      return res.status(400).json({
        error: `Minimum order for ${rest.name} is ৳${rest.minOrderAmount}.`,
      });
    }

    // Real road distance & ETA via Google Routes API
    let route;
    try {
      route = await computeDrivingRoute({
        originLat: rest.lat,
        originLng: rest.lng,
        destLat: data.deliveryLat,
        destLng: data.deliveryLng,
      });
    } catch (err) {
      if (err instanceof MapsApiError) {
        return res.status(err.status).json({ error: `Route calculation failed: ${err.message}`, code: err.code });
      }
      throw err;
    }

    const deliveryQuote = calculateRoadDeliveryFee({
      roadDistanceKm: route.distanceKm,
      foodSubtotal: preCouponNetFood,
      rule: pricingRule,
      restaurantFreeDelivery: rest.freeDelivery,
    });
    if (!deliveryQuote.withinServiceRadius) {
      return res.status(400).json({
        error: `Delivery distance (${route.distanceKm} km by road) exceeds max serviceable radius (${deliveryQuote.maxDeliveryRadiusKm} km).`,
      });
    }

    let appliedCoupon: typeof coupons.$inferSelect | null = null;
    if (data.couponCode && data.couponCode.trim().length > 0) {
      const code = data.couponCode.trim().toUpperCase();
      const [coupon] = await db
        .select()
        .from(coupons)
        .where(and(eq(coupons.code, code), eq(coupons.isActive, true)))
        .limit(1);
      if (coupon && (!coupon.restaurantId || coupon.restaurantId === rest.id)) {
        appliedCoupon = coupon;
      }
    }

    const zone = zoneRows[0];
    const orderCalc = calculateCustomerOrder({
      items: engineItems,
      deliveryFee: deliveryQuote.finalDeliveryFee,
      serviceFee: 15,
      taxRateDecimal: zone?.taxRate ?? 0.05,
      orderCoupon: appliedCoupon
        ? {
            discountType: appliedCoupon.discountType as 'percentage' | 'fixed' | 'free_delivery',
            discountValue: appliedCoupon.discountValue,
            maxDiscount: appliedCoupon.maxDiscount,
            minOrderAmount: appliedCoupon.minOrderAmount,
            fundedBy: appliedCoupon.restaurantId ? 'restaurant' : 'platform',
          }
        : null,
    });

    const settlement = calculateRestaurantSettlement({
      grossFoodSubtotal: orderCalc.grossFoodSubtotal,
      restaurantFundedDiscount: orderCalc.restaurantFundedDiscount,
      platformFundedDiscount: orderCalc.platformFundedDiscount,
      commissionRateDecimal: rest.commissionRate,
    });

    const riderPay = calculateRiderPayment({
      roadDistanceKm: route.distanceKm,
      basePay: pricingRule.riderBasePay,
      perKmRate: pricingRule.riderPerKmPay,
    });
    const gatewayFee = calculateGatewayFee(orderCalc.customerPayable, data.paymentMethod);

    if (appliedCoupon && orderCalc.orderDiscountTotal + orderCalc.deliveryDiscountTotal > 0) {
      await db
        .update(coupons)
        .set({ usageCount: sql`${coupons.usageCount} + 1` })
        .where(eq(coupons.id, appliedCoupon.id));
    }

    const totalAmount = orderCalc.customerPayable;

    let initialPaymentStatus: 'pending' | 'processing' | 'paid' = 'pending';
    if (data.paymentMethod === 'wallet') {
      const [profile] = await db
        .select()
        .from(customerProfiles)
        .where(eq(customerProfiles.userId, user.id))
        .limit(1);
      if (!profile || profile.walletBalance < totalAmount) {
        return res.status(400).json({ error: 'Insufficient Food Express Wallet balance.' });
      }
      await db
        .update(customerProfiles)
        .set({ walletBalance: Math.round((profile.walletBalance - totalAmount) * 100) / 100, updatedAt: new Date() })
        .where(eq(customerProfiles.userId, user.id));
      initialPaymentStatus = 'paid';
    } else if (data.paymentMethod === 'cod') {
      initialPaymentStatus = 'pending';
    } else {
      initialPaymentStatus = 'processing';
    }

    const orderNumber = `FE-2026-${Math.floor(1000 + Math.random() * 8999)}`;
    const deliveryOtp = String(Math.floor(1000 + Math.random() * 8999));
    const etaMins = Math.max(10, rest.avgPrepTimeMins + route.durationMins);
    const fraudFlag = totalAmount > 4000 && data.paymentMethod === 'cod' ? 'medium' : 'low';

    const [createdOrder] = await db
      .insert(orders)
      .values({
        orderNumber,
        idempotencyKey: rawIdemKey,
        riderAssignmentStatus: 'unassigned',
        customerId: user.id,
        customerName: user.fullName,
        restaurantId: rest.id,
        status: 'placed',
        deliveryAddress: data.deliveryAddress,
        deliveryArea: data.deliveryArea,
        deliveryLat: data.deliveryLat,
        deliveryLng: data.deliveryLng,
        contactPhone: data.contactPhone,
        deliveryInstructions: data.deliveryInstructions ?? '',
        isAsap: data.isAsap,
        scheduledFor: data.scheduledFor ?? null,
        paymentMethod: data.paymentMethod,
        paymentStatus: initialPaymentStatus,
        subtotal: orderCalc.grossFoodSubtotal,
        itemDiscountAmount: orderCalc.itemDiscountTotal.toFixed(2),
        deliveryFee: orderCalc.deliveryFee,
        serviceFee: orderCalc.serviceFee,
        taxAmount: orderCalc.taxAmount,
        discountAmount: orderCalc.totalDiscount,
        platformDiscountFunded: orderCalc.platformFundedDiscount,
        restaurantDiscountFunded: orderCalc.restaurantFundedDiscount.toFixed(2),
        commissionAmount: settlement.commissionAmount.toFixed(2),
        restaurantSettlementAmount: settlement.netRestaurantSettlement.toFixed(2),
        gatewayFeeAmount: gatewayFee,
        riderCostAmount: riderPay.totalRiderPayout,
        roadDistanceKm: route.distanceKm.toFixed(3),
        routeDurationMins: route.durationMins,
        totalAmount,
        couponCode: appliedCoupon && orderCalc.orderDiscountTotal + orderCalc.deliveryDiscountTotal > 0 ? appliedCoupon.code : null,
        deliveryOtp,
        estimatedArrivalMins: etaMins,
        fraudRiskFlag: fraudFlag,
      })
      .returning();

    await db.insert(routeCalculations).values({
      orderId: createdOrder.id,
      routeType: 'restaurant_to_customer',
      originLat: rest.lat,
      originLng: rest.lng,
      destLat: data.deliveryLat,
      destLng: data.deliveryLng,
      distanceMeters: route.distanceMeters,
      distanceKm: route.distanceKm.toFixed(3),
      durationSeconds: route.durationSeconds,
      durationMins: route.durationMins,
      trafficAware: true,
      encodedPolyline: route.encodedPolyline,
      provider: 'google_routes_api',
    });

    await db.insert(commissionRecords).values({
      orderId: createdOrder.id,
      restaurantId: rest.id,
      foodSubtotal: settlement.grossFoodSubtotal.toFixed(2),
      restaurantFundedDiscount: settlement.restaurantFundedDiscount.toFixed(2),
      platformFundedDiscount: settlement.platformFundedDiscount.toFixed(2),
      commissionableSales: settlement.commissionableSales.toFixed(2),
      commissionPercent: settlement.commissionRatePercent.toFixed(2),
      commissionAmount: settlement.commissionAmount.toFixed(2),
      contractualDeductions: settlement.contractualDeductions.toFixed(2),
      netRestaurantSettlement: settlement.netRestaurantSettlement.toFixed(2),
    });

    await db.insert(financialTransactions).values({
      transactionRef: `ORD-PAY-${createdOrder.id}-${Date.now()}`,
      orderId: createdOrder.id,
      restaurantId: rest.id,
      entryType: 'customer_payment',
      direction: 'credit',
      amount: totalAmount.toFixed(2),
      fundingSource: 'customer',
      description: `Order ${orderNumber} (${route.distanceKm} km road)`,
    });

    await db.insert(orderItems).values(
      computedLineItems.map((ci) => ({
        orderId: createdOrder.id,
        ...ci,
      }))
    );

    await db.insert(orderStatusHistory).values({
      orderId: createdOrder.id,
      status: 'placed',
      note:
        data.paymentMethod === 'cod'
          ? 'Order placed with Cash on Delivery'
          : data.paymentMethod === 'wallet'
          ? 'Order placed & paid via Food Express Wallet'
          : `Order placed — awaiting ${data.paymentMethod.toUpperCase()} gateway verification`,
      actorRole: 'customer',
    });

    const txRef = `${data.paymentMethod.toUpperCase()}-${Date.now().toString().slice(-7)}-${createdOrder.id}`;
    await db.insert(payments).values({
      orderId: createdOrder.id,
      userId: user.id,
      gateway: data.paymentMethod,
      transactionRef: txRef,
      amount: totalAmount,
      status: initialPaymentStatus,
      verifiedAt: initialPaymentStatus === 'paid' ? new Date() : null,
    });

    // Award loyalty points (1 point per ৳20)
    const earnedPoints = Math.max(5, Math.floor(totalAmount / 20));
    await db
      .update(customerProfiles)
      .set({
        loyaltyPoints: sql`${customerProfiles.loyaltyPoints} + ${earnedPoints}`,
        updatedAt: new Date(),
      })
      .where(eq(customerProfiles.userId, user.id));

    await db.insert(loyaltyTransactions).values({
      userId: user.id,
      pointsDelta: earnedPoints,
      description: `Earned on order ${orderNumber}`,
      orderId: createdOrder.id,
    });

    await db.insert(notifications).values({
      userId: user.id,
      title: `Order ${orderNumber} placed`,
      body: `Sent to ${rest.name}. Estimated arrival in ${etaMins} mins.`,
      type: 'order',
    });

    await logAudit(user.uid, user.role, 'order:create', 'order', createdOrder.id, {
      orderNumber,
      totalAmount,
      paymentMethod: data.paymentMethod,
    });

    const [hydrated] = await hydrateOrders([createdOrder]);
    broadcast('order:created', hydrated);

    // Instant persistent Admin notification for real-time order command center
    await createAdminNotification(broadcast, {
      category: 'new_order',
      title: `New Order ${orderNumber} — ৳${totalAmount.toFixed(2)}`,
      body: `${user.fullName} (${data.contactPhone}) ordered ${computedLineItems.length} item(s) from ${rest.name} → ${data.deliveryAddress}`,
      orderId: createdOrder.id,
      orderNumber,
      entityType: 'order',
      entityId: createdOrder.id,
      payload: {
        orderId: createdOrder.id,
        orderNumber,
        customerName: user.fullName,
        contactPhone: data.contactPhone,
        deliveryAddress: data.deliveryAddress,
        deliveryArea: data.deliveryArea,
        restaurantId: rest.id,
        restaurantName: rest.name,
        itemsCount: computedLineItems.length,
        itemsSummary: computedLineItems.map((i) => `${i.quantity}x ${i.itemName}`).join(', '),
        totalAmount,
        paymentMethod: data.paymentMethod,
        paymentStatus: initialPaymentStatus,
        createdAt: createdOrder.createdAt,
      },
    });

    res.status(201).json(hydrated);
  } catch (error) {
    console.error('POST /api/orders error:', error);
    res.status(500).json({ error: 'Unable to create order. Please try again.' });
  }
});

app.post('/api/payments/:id/verify', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const paymentId = Number(req.params.id);
    const schema = z.object({
      outcome: z.enum(['paid', 'failed']),
      gatewayRef: z.string().min(3).max(80).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid payment verification payload.' });

    const [pay] = await db.select().from(payments).where(eq(payments.id, paymentId)).limit(1);
    if (!pay) return res.status(404).json({ error: 'Payment record not found.' });

    const [updatedPay] = await db
      .update(payments)
      .set({
        status: parsed.data.outcome,
        verifiedAt: parsed.data.outcome === 'paid' ? new Date() : null,
      })
      .where(eq(payments.id, paymentId))
      .returning();

    const [updatedOrder] = await db
      .update(orders)
      .set({
        paymentStatus: parsed.data.outcome,
        updatedAt: new Date(),
      })
      .where(eq(orders.id, pay.orderId))
      .returning();

    await db.insert(orderStatusHistory).values({
      orderId: pay.orderId,
      status: updatedOrder.status,
      note:
        parsed.data.outcome === 'paid'
          ? `Payment verified via ${pay.gateway.toUpperCase()} (${pay.transactionRef})`
          : `Payment verification failed on ${pay.gateway.toUpperCase()}`,
      actorRole: 'payment_gateway',
    });

    const [hydrated] = await hydrateOrders([updatedOrder]);
    broadcast('order:updated', hydrated);

    res.json({ payment: updatedPay, order: hydrated });
  } catch (error) {
    console.error('Payment verify error:', error);
    res.status(500).json({ error: 'Payment verification failed.' });
  }
});

app.patch('/api/orders/:id/status', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const orderId = Number(req.params.id);
    const schema = z.object({
      status: z.enum(ALL_ORDER_STATUSES),
      note: z.string().max(200).optional(),
      prepTimeMins: z.number().int().min(5).max(120).optional(),
      riderId: z.number().int().optional(),
      otp: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid status update payload.' });

    const [existing] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    if (!existing) return res.status(404).json({ error: 'Order not found.' });

    const transition = validateOrderStatusTransition(
      existing.status,
      parsed.data.status,
      req.dbUser?.role === 'admin'
    );
    if (!transition.valid) {
      return res.status(400).json({ error: transition.reason || 'Invalid order status transition.' });
    }

    // OTP verification check on delivery completion
    if (parsed.data.status === 'delivered' && parsed.data.otp !== undefined) {
      if (parsed.data.otp.trim() !== existing.deliveryOtp) {
        return res.status(400).json({ error: 'Incorrect 4-digit delivery OTP. Ask the customer to confirm.' });
      }
    }

    const updateSet: Partial<typeof orders.$inferInsert> = {
      status: parsed.data.status,
      updatedAt: new Date(),
    };

    if (parsed.data.prepTimeMins) {
      updateSet.estimatedArrivalMins = parsed.data.prepTimeMins + 10;
    }
    if (parsed.data.riderId) {
      updateSet.riderId = parsed.data.riderId;
    }
    if (parsed.data.status === 'delivered') {
      updateSet.estimatedArrivalMins = 0;
      if (existing.paymentMethod === 'cod') {
        updateSet.paymentStatus = 'paid';
      }
    }

    const [updated] = await db
      .update(orders)
      .set(updateSet)
      .where(eq(orders.id, orderId))
      .returning();

    await db.insert(orderStatusHistory).values({
      orderId,
      status: parsed.data.status,
      note: parsed.data.note || `Order moved to ${parsed.data.status.replace(/_/g, ' ')}`,
      actorRole: req.dbUser!.role,
    });

    // Sync Rider status & earnings
    const activeRiderId = parsed.data.riderId ?? existing.riderId;
    if (activeRiderId) {
      if (parsed.data.status === 'rider_assigned') {
        await db.update(riders).set({ status: 'assigned', updatedAt: new Date() }).where(eq(riders.id, activeRiderId));
      } else if (parsed.data.status === 'picked_up') {
        await db.update(riders).set({ status: 'picked_up', updatedAt: new Date() }).where(eq(riders.id, activeRiderId));
        await db
          .update(deliveryAssignments)
          .set({ status: 'picked_up', pickupTime: new Date() })
          .where(and(eq(deliveryAssignments.orderId, orderId), eq(deliveryAssignments.riderId, activeRiderId)));
      } else if (parsed.data.status === 'on_the_way') {
        await db.update(riders).set({ status: 'delivering', updatedAt: new Date() }).where(eq(riders.id, activeRiderId));
      } else if (parsed.data.status === 'delivered') {
        await db
          .update(riders)
          .set({
            status: 'available',
            totalDeliveries: sql`${riders.totalDeliveries} + 1`,
            updatedAt: new Date(),
          })
          .where(eq(riders.id, activeRiderId));

        await db
          .update(deliveryAssignments)
          .set({ status: 'delivered', deliveredTime: new Date() })
          .where(and(eq(deliveryAssignments.orderId, orderId), eq(deliveryAssignments.riderId, activeRiderId)));

        // Decimal-safe rider earning derived from verified route pricing rule & order road distance
        const activePricing = await getActiveDeliveryPricingRule();
        const roadKm = Number(existing.roadDistanceKm || 0);
        const calcPay = calculateRiderPayment({
          roadDistanceKm: roadKm,
          basePay: activePricing.riderBasePay,
          perKmRate: activePricing.riderPerKmPay,
        });
        const lineNet = calculateRiderEarningLineNet({
          basePay: calcPay.basePay,
          distanceBonus: calcPay.distancePay,
          incentive: calcPay.incentivesAndBonuses,
        });

        await db.insert(riderEarnings).values({
          riderId: activeRiderId,
          orderId,
          basePay: calcPay.basePay,
          distanceBonus: calcPay.distancePay,
          incentive: calcPay.incentivesAndBonuses,
          bonusAmount: '0.00',
          tipAmount: '0.00',
          adjustmentAmount: '0.00',
          penaltyAmount: '0.00',
          totalAmount: lineNet,
          netAmount: lineNet.toFixed(2),
          earningStatus: 'pending',
          note: `Completed delivery for ${existing.orderNumber} (${roadKm.toFixed(2)} km)`,
        });

        await db
          .update(riderAssignments)
          .set({ status: 'completed', respondedAt: new Date() })
          .where(and(eq(riderAssignments.orderId, orderId), eq(riderAssignments.riderId, activeRiderId)));

        if (existing.paymentMethod === 'cod') {
          await db
            .update(payments)
            .set({ status: 'paid', verifiedAt: new Date() })
            .where(eq(payments.orderId, orderId));
        }
      }
    }

    if (existing.customerId) {
      await db.insert(notifications).values({
        userId: existing.customerId,
        title: `Order ${existing.orderNumber}: ${parsed.data.status.replace(/_/g, ' ')}`,
        body: parsed.data.note || `Your order status is now ${parsed.data.status.replace(/_/g, ' ')}.`,
        type: 'order',
      });
    }

    await logAudit(req.dbUser!.uid, req.dbUser!.role, 'order:status', 'order', orderId, {
      from: existing.status,
      to: parsed.data.status,
    });

    const [hydrated] = await hydrateOrders([updated]);
    broadcast('order:updated', hydrated);

    res.json(hydrated);
  } catch (error) {
    console.error('PATCH order status error:', error);
    res.status(500).json({ error: 'Failed to update order status.' });
  }
});

app.post('/api/refunds', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      orderId: z.number().int(),
      amount: z.number().positive(),
      reason: z.string().min(4).max(300),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Please provide a valid refund reason and amount.' });

    const [created] = await db
      .insert(refunds)
      .values({
        orderId: parsed.data.orderId,
        userId: req.dbUser!.id,
        amount: parsed.data.amount,
        reason: parsed.data.reason,
        status: 'pending',
      })
      .returning();

    res.status(201).json(created);
  } catch (error) {
    console.error('POST /api/refunds error:', error);
    res.status(500).json({ error: 'Failed to submit refund request.' });
  }
});

// ============================================================================
// RESTAURANT PARTNER PORTAL
// ============================================================================

app.get('/api/restaurants/:id/dashboard', async (req: Request, res: Response) => {
  try {
    await ensureSeeded();
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid restaurant ID' });

    const [rest] = await db.select().from(restaurants).where(eq(restaurants.id, id)).limit(1);
    if (!rest) return res.status(404).json({ error: 'Restaurant not found.' });

    const [menu, orderRows, staffRows, settlementRows, reviewRows, promoCoupons] = await Promise.all([
      db.select().from(foodItems).where(eq(foodItems.restaurantId, id)).orderBy(desc(foodItems.createdAt)),
      db.select().from(orders).where(eq(orders.restaurantId, id)).orderBy(desc(orders.createdAt)),
      db.select().from(restaurantStaff).where(eq(restaurantStaff.restaurantId, id)),
      db.select().from(restaurantSettlements).where(eq(restaurantSettlements.restaurantId, id)).orderBy(desc(restaurantSettlements.createdAt)),
      db.select().from(reviews).where(eq(reviews.restaurantId, id)).orderBy(desc(reviews.createdAt)),
      db.select().from(coupons).where(eq(coupons.restaurantId, id)),
    ]);

    const hydratedOrders = await hydrateOrders(orderRows);
    const validOrders = orderRows.filter((o) => o.status !== 'cancelled');
    const grossSales = validOrders.reduce((s, o) => s + o.subtotal, 0);
    const commissionTotal = Math.round(grossSales * rest.commissionRate);
    const netRevenue = Math.round(grossSales - commissionTotal);

    res.json({
      restaurant: rest,
      menu,
      orders: hydratedOrders,
      staff: staffRows,
      settlements: settlementRows,
      reviews: reviewRows,
      coupons: promoCoupons,
      metrics: {
        totalOrders: orderRows.length,
        activeOrders: orderRows.filter((o) => !['delivered', 'cancelled'].includes(o.status)).length,
        grossSales: Math.round(grossSales),
        commissionTotal,
        netRevenue,
        avgOrderValue: validOrders.length > 0 ? Math.round(grossSales / validOrders.length) : 0,
      },
    });
  } catch (error) {
    console.error('Restaurant dashboard error:', error);
    res.status(500).json({ error: 'Failed to load restaurant partner dashboard.' });
  }
});

app.post('/api/restaurants', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      name: z.string().min(2).max(100),
      description: z.string().min(5).max(400),
      cuisineTypes: z.array(z.string()).min(1),
      address: z.string().min(5).max(200),
      area: z.string().min(2).max(80),
      phone: z.string().min(6).max(30),
      openingHours: z.string().default('10:00 AM – 11:00 PM'),
      deliveryFee: z.number().min(0).default(40),
      minOrderAmount: z.number().min(50).default(180),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Please complete all restaurant fields.' });

    const slug = `${parsed.data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString().slice(-4)}`;
    const logoText = parsed.data.name
      .split(' ')
      .map((w) => w[0])
      .join('')
      .slice(0, 2)
      .toUpperCase();

    const [created] = await db
      .insert(restaurants)
      .values({
        ownerUserId: req.dbUser!.id,
        name: parsed.data.name,
        slug,
        description: parsed.data.description,
        logoText,
        coverImageUrl: '/src/assets/images/dish_smash_burger_1795293018487.jpg',
        cuisineTypes: parsed.data.cuisineTypes,
        address: parsed.data.address,
        area: parsed.data.area,
        lat: 23.7925,
        lng: 90.4078,
        phone: parsed.data.phone,
        openingHours: parsed.data.openingHours,
        deliveryFee: parsed.data.deliveryFee,
        minOrderAmount: parsed.data.minOrderAmount,
        ownerName: req.dbUser!.fullName,
        ownerPhone: parsed.data.phone,
        ownerEmail: req.dbUser!.email,
        approvalStatus: 'pending',
        isVerified: false,
        isOpen: false,
      })
      .returning();

    res.status(201).json({
      ...created,
      message: 'Application submitted. Only the Master Admin can approve and publish restaurants to Food Express.',
    });
  } catch (error) {
    console.error('Register restaurant error:', error);
    res.status(500).json({ error: 'Failed to register restaurant.' });
  }
});

app.patch('/api/restaurants/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const schema = z.object({
      name: z.string().min(2).max(100).optional(),
      description: z.string().max(400).optional(),
      openingHours: z.string().max(100).optional(),
      isOpen: z.boolean().optional(),
      isTemporarilyClosed: z.boolean().optional(),
      isVerified: z.boolean().optional(),
      avgPrepTimeMins: z.number().int().min(5).max(120).optional(),
      deliveryFee: z.number().min(0).optional(),
      freeDelivery: z.boolean().optional(),
      discountLabel: z.string().nullable().optional(),
      commissionRate: z.number().min(0.05).max(0.4).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid restaurant update payload.' });

    const [updated] = await db
      .update(restaurants)
      .set(parsed.data)
      .where(eq(restaurants.id, id))
      .returning();

    if (!updated) return res.status(404).json({ error: 'Restaurant not found.' });
    await logAudit(req.dbUser!.uid, req.dbUser!.role, 'restaurant:update', 'restaurant', id, parsed.data);
    res.json(updated);
  } catch (error) {
    console.error('Update restaurant error:', error);
    res.status(500).json({ error: 'Failed to update restaurant.' });
  }
});

app.post('/api/restaurants/:id/menu', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const restaurantId = Number(req.params.id);
    const schema = z.object({
      name: z.string().min(2).max(120),
      menuSection: z.string().min(2).max(60).default('Signature'),
      description: z.string().min(4).max(400),
      basePrice: z.number().positive(),
      prepTimeMins: z.number().int().min(5).max(90).default(18),
      isVeg: z.boolean().default(false),
      imageUrl: z.string().optional(),
      variants: z.array(z.object({ name: z.string(), priceDelta: z.number() })).optional(),
      addons: z.array(z.object({ name: z.string(), price: z.number() })).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Please complete all menu item fields.' });

    const [rest] = await db.select().from(restaurants).where(eq(restaurants.id, restaurantId)).limit(1);
    if (!rest) return res.status(404).json({ error: 'Restaurant not found.' });

    const [created] = await db
      .insert(foodItems)
      .values({
        restaurantId,
        menuSection: parsed.data.menuSection,
        name: parsed.data.name,
        description: parsed.data.description,
        imageUrl: parsed.data.imageUrl || rest.coverImageUrl,
        basePrice: parsed.data.basePrice,
        prepTimeMins: parsed.data.prepTimeMins,
        isVeg: parsed.data.isVeg,
        isAvailable: true,
      })
      .returning();

    if (parsed.data.variants?.length) {
      await db.insert(foodVariants).values(
        parsed.data.variants.map((v, idx) => ({
          foodItemId: created.id,
          name: v.name,
          priceDelta: v.priceDelta,
          isDefault: idx === 0,
        }))
      );
    }

    if (parsed.data.addons?.length) {
      await db.insert(foodAddons).values(
        parsed.data.addons.map((a) => ({
          foodItemId: created.id,
          name: a.name,
          price: a.price,
          isAvailable: true,
        }))
      );
    }

    res.status(201).json(created);
  } catch (error) {
    console.error('Add menu item error:', error);
    res.status(500).json({ error: 'Failed to add menu item.' });
  }
});

app.patch('/api/menu-items/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const schema = z.object({
      name: z.string().min(2).max(120).optional(),
      basePrice: z.number().positive().optional(),
      isAvailable: z.boolean().optional(),
      isTrending: z.boolean().optional(),
      description: z.string().max(400).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid menu item update.' });

    const [updated] = await db
      .update(foodItems)
      .set(parsed.data)
      .where(eq(foodItems.id, id))
      .returning();

    if (!updated) return res.status(404).json({ error: 'Menu item not found.' });
    res.json(updated);
  } catch (error) {
    console.error('Update menu item error:', error);
    res.status(500).json({ error: 'Failed to update menu item.' });
  }
});

app.delete('/api/menu-items/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    await db.delete(foodItems).where(eq(foodItems.id, id));
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete menu item error:', error);
    res.status(500).json({ error: 'Failed to delete menu item.' });
  }
});

app.post('/api/restaurants/:id/staff', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const restaurantId = Number(req.params.id);
    const schema = z.object({
      name: z.string().min(2).max(80),
      email: z.string().email(),
      staffRole: z.enum(['manager', 'chef', 'cashier']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid staff account details.' });

    const [created] = await db
      .insert(restaurantStaff)
      .values({ restaurantId, ...parsed.data })
      .returning();
    res.status(201).json(created);
  } catch (error) {
    console.error('Add staff error:', error);
    res.status(500).json({ error: 'Failed to add staff member.' });
  }
});

// ============================================================================
// DELIVERY RIDER APPLICATION
// ============================================================================

app.get('/api/riders', async (_req: Request, res: Response) => {
  try {
    await ensureSeeded();
    const [riderRows, earningsRows] = await Promise.all([
      db.select().from(riders).orderBy(desc(riders.performanceScore), desc(riders.rating)),
      db.select().from(riderEarnings).orderBy(desc(riderEarnings.createdAt)),
    ]);

    const enriched = riderRows.map((r) => {
      const myEarnings = earningsRows.filter((e) => e.riderId === r.id);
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
      return {
        ...r,
        todayEarnings: summary.todayEarnings,
        weeklyEarnings: summary.weeklyEarnings,
        monthlyEarnings: summary.monthlyEarnings,
        lifetimeEarnings: summary.netEarnings,
        pendingEarnings: summary.pendingEarnings,
        paidEarnings: summary.paidEarnings,
      };
    });

    res.json(enriched);
  } catch (error) {
    console.error('GET /api/riders error:', error);
    res.status(500).json({ error: 'Failed to fetch riders.' });
  }
});

app.post('/api/riders', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      fullName: z.string().min(2).max(100),
      phone: z.string().min(6).max(30),
      vehicleType: z.string().min(2).max(40),
      vehicleNumber: z.string().min(2).max(40),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Please complete rider registration fields.' });

    const [created] = await db
      .insert(riders)
      .values({
        userId: req.dbUser!.id,
        fullName: parsed.data.fullName,
        phone: parsed.data.phone,
        vehicleType: parsed.data.vehicleType,
        vehicleNumber: parsed.data.vehicleNumber,
        status: 'available',
        isVerified: false,
      })
      .returning();

    res.status(201).json(created);
  } catch (error) {
    console.error('POST /api/riders error:', error);
    res.status(500).json({ error: 'Failed to register rider.' });
  }
});

app.patch('/api/riders/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const riderId = Number(req.params.id);
    const schema = z.object({
      status: z
        .enum(['available', 'assigned', 'arrived_at_restaurant', 'picked_up', 'delivering', 'delivered', 'offline'])
        .optional(),
      isVerified: z.boolean().optional(),
      currentLat: z.number().optional(),
      currentLng: z.number().optional(),
      orderId: z.number().int().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid rider update.' });

    const { orderId, ...fields } = parsed.data;
    const [updated] = await db
      .update(riders)
      .set({ ...fields, updatedAt: new Date() })
      .where(eq(riders.id, riderId))
      .returning();

    if (!updated) return res.status(404).json({ error: 'Rider not found.' });

    if (parsed.data.currentLat !== undefined && parsed.data.currentLng !== undefined) {
      await db.insert(riderLocations).values({
        riderId,
        orderId: orderId ?? null,
        lat: parsed.data.currentLat,
        lng: parsed.data.currentLng,
      });
      broadcast('rider:location', {
        riderId,
        orderId: orderId ?? null,
        lat: parsed.data.currentLat,
        lng: parsed.data.currentLng,
        status: updated.status,
      });
    }

    res.json(updated);
  } catch (error) {
    console.error('PATCH /api/riders/:id error:', error);
    res.status(500).json({ error: 'Failed to update rider.' });
  }
});

app.post('/api/riders/:id/accept-order', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const riderId = Number(req.params.id);
    const orderId = Number(req.body.orderId);
    if (!Number.isInteger(orderId)) return res.status(400).json({ error: 'Invalid orderId' });

    const [rider] = await db.select().from(riders).where(eq(riders.id, riderId)).limit(1);
    const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    if (!rider || !order) return res.status(404).json({ error: 'Rider or order not found.' });

    const [updatedOrder] = await db
      .update(orders)
      .set({
        riderId,
        status: 'rider_assigned',
        updatedAt: new Date(),
      })
      .where(eq(orders.id, orderId))
      .returning();

    await db
      .update(riders)
      .set({ status: 'assigned', updatedAt: new Date() })
      .where(eq(riders.id, riderId));

    await db.insert(deliveryAssignments).values({
      orderId,
      riderId,
      status: 'assigned',
      distanceKm: 2.5,
      riderEarning: Math.max(55, order.deliveryFee + 25),
    });

    await db.insert(orderStatusHistory).values({
      orderId,
      status: 'rider_assigned',
      note: `Rider ${rider.fullName} accepted delivery request`,
      actorRole: 'rider',
    });

    const [hydrated] = await hydrateOrders([updatedOrder]);
    broadcast('order:updated', hydrated);

    res.json(hydrated);
  } catch (error) {
    console.error('Rider accept order error:', error);
    res.status(500).json({ error: 'Failed to assign rider.' });
  }
});

// Rider Accept or Reject of an Admin-assigned delivery order
app.post('/api/riders/:riderId/assignments/:orderId/respond', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const riderId = Number(req.params.riderId);
    const orderId = Number(req.params.orderId);
    const schema = z.object({
      decision: z.enum(['accept', 'reject']),
      reason: z.string().max(250).optional().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid rider response payload.' });

    const [[rider], [order]] = await Promise.all([
      db.select().from(riders).where(eq(riders.id, riderId)).limit(1),
      db.select().from(orders).where(eq(orders.id, orderId)).limit(1),
    ]);
    if (!rider || !order) return res.status(404).json({ error: 'Rider or order not found.' });
    if (order.riderId !== riderId) {
      return res.status(400).json({ error: 'This order is not currently assigned to this rider.' });
    }

    if (parsed.data.decision === 'accept') {
      const [updatedOrder] = await db
        .update(orders)
        .set({
          status: 'rider_accepted',
          riderAssignmentStatus: 'accepted',
          updatedAt: new Date(),
        })
        .where(eq(orders.id, orderId))
        .returning();

      await db
        .update(riders)
        .set({ status: 'assigned', updatedAt: new Date() })
        .where(eq(riders.id, riderId));

      await db
        .update(riderAssignments)
        .set({ status: 'accepted', action: 'accepted', respondedAt: new Date() })
        .where(and(eq(riderAssignments.orderId, orderId), eq(riderAssignments.riderId, riderId)));

      await db.insert(orderStatusHistory).values({
        orderId,
        status: 'rider_accepted',
        note: `Rider ${rider.fullName} accepted the delivery assignment`,
        actorRole: 'rider',
      });

      const [hydrated] = await hydrateOrders([updatedOrder]);
      broadcast('order:updated', hydrated);
      return res.json(hydrated);
    }

    // Rider Rejected -> return order to unassigned queue & immediately notify Admin
    const [updatedOrder] = await db
      .update(orders)
      .set({
        riderId: null,
        status: 'rider_rejected',
        riderAssignmentStatus: 'rejected',
        updatedAt: new Date(),
      })
      .where(eq(orders.id, orderId))
      .returning();

    await db
      .update(riders)
      .set({ status: 'available', updatedAt: new Date() })
      .where(eq(riders.id, riderId));

    await db
      .update(riderAssignments)
      .set({
        status: 'rejected',
        action: 'rejected',
        overrideReason: parsed.data.reason || 'Rider declined assignment',
        respondedAt: new Date(),
      })
      .where(and(eq(riderAssignments.orderId, orderId), eq(riderAssignments.riderId, riderId)));

    await db.insert(orderStatusHistory).values({
      orderId,
      status: 'rider_rejected',
      note: `Rider ${rider.fullName} rejected assignment${parsed.data.reason ? `: ${parsed.data.reason}` : ''} — returned to Admin assignment queue`,
      actorRole: 'rider',
    });

    await createAdminNotification(broadcast, {
      category: 'rider_alert',
      title: `Rider Rejected Order ${order.orderNumber}`,
      body: `${rider.fullName} declined delivery${parsed.data.reason ? ` (${parsed.data.reason})` : ''}. Order returned to unassigned queue for immediate Admin reassignment.`,
      orderId: order.id,
      orderNumber: order.orderNumber,
      entityType: 'order',
      entityId: order.id,
      payload: { riderId, riderName: rider.fullName, reason: parsed.data.reason },
    });

    const [hydrated] = await hydrateOrders([updatedOrder]);
    broadcast('order:updated', hydrated);
    res.json(hydrated);
  } catch (error) {
    console.error('Rider assignment response error:', error);
    res.status(500).json({ error: 'Unable to submit rider assignment response.' });
  }
});

// Public Partner Categories & Unified Partner Application Submission
app.get('/api/partner-categories', async (_req: Request, res: Response) => {
  try {
    await ensureSeeded();
    const rows = await db
      .select()
      .from(partnerCategories)
      .where(eq(partnerCategories.isEnabled, true))
      .orderBy(partnerCategories.sortOrder);
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: 'Unable to load partner categories.' });
  }
});

app.post('/api/partner-applications', optionalAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureSeeded();
    const schema = z.object({
      partnerType: z.string().min(2).max(40),
      applicantName: z.string().min(2).max(120),
      businessName: z.string().max(140).optional().default(''),
      phone: z.string().min(6).max(30),
      email: z.string().email().optional().or(z.literal('')),
      address: z.string().min(4).max(250),
      zoneName: z.string().max(80).optional().default(''),
      documentsJson: z
        .array(
          z.object({
            docType: z.string(),
            docNumber: z.string(),
            url: z.string().optional(),
          })
        )
        .optional()
        .default([]),
      vehicleInfoJson: z
        .object({
          vehicleType: z.string().optional(),
          vehicleNumber: z.string().optional(),
          nationalId: z.string().optional(),
          emergencyContact: z.string().optional(),
        })
        .nullable()
        .optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Please complete all required application fields.' });
    }
    const d = parsed.data;
    const appNum = `APP-${new Date().getFullYear()}-${Math.floor(100000 + Math.random() * 899999)}`;

    const [created] = await db
      .insert(partnerApplications)
      .values({
        applicationNumber: appNum,
        partnerType: d.partnerType,
        applicantName: d.applicantName.trim(),
        businessName: d.businessName.trim(),
        phone: d.phone.trim(),
        email: d.email?.trim().toLowerCase() ?? '',
        address: d.address.trim(),
        zoneName: d.zoneName.trim(),
        documentsJson: d.documentsJson,
        vehicleInfoJson: d.vehicleInfoJson ?? null,
        verificationStatus: 'unverified',
        status: 'pending',
      })
      .returning();

    await createAdminNotification(broadcast, {
      category: 'partner_application',
      title: `New ${d.partnerType.replace(/_/g, ' ')} Application (${appNum})`,
      body: `${d.businessName || d.applicantName} (${d.phone}) submitted a partner application for Super Admin review.`,
      entityType: 'partner_application',
      entityId: created.id,
      payload: { applicationId: created.id, applicationNumber: appNum, partnerType: d.partnerType },
    });

    res.status(201).json(created);
  } catch (error) {
    console.error('Submit partner application error:', error);
    res.status(500).json({ error: 'Unable to submit partner application.' });
  }
});

// ============================================================================
// MASTER ADMIN PANEL ROUTES (STRICT SERVER-SIDE AUTH + RBAC + AUDIT LOGS)
// ============================================================================

app.use('/api/admin', createAdminRouter(broadcast, hydrateOrders));
app.use('/api/admin', createAdminConsolidationRouter(broadcast, hydrateOrders));

// ============================================================================
// CUSTOMER SUPPORT SYSTEM & LIVE CHAT
// ============================================================================

app.get('/api/support/tickets', async (_req: Request, res: Response) => {
  try {
    await ensureSeeded();
    const [ticketRows, orderRows] = await Promise.all([
      db.select().from(supportTickets).orderBy(desc(supportTickets.updatedAt)),
      db.select({ id: orders.id, orderNumber: orders.orderNumber }).from(orders),
    ]);
    const orderNumMap = new Map(orderRows.map((o) => [o.id, o.orderNumber]));

    res.json(
      ticketRows.map((t) => ({
        ...t,
        orderNumber: t.orderId ? orderNumMap.get(t.orderId) ?? null : null,
      }))
    );
  } catch (error) {
    console.error('GET /api/support/tickets error:', error);
    res.status(500).json({ error: 'Failed to load support tickets.' });
  }
});

app.post('/api/support/tickets', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      orderId: z.number().int().optional(),
      category: z.enum([
        'missing_item',
        'wrong_item',
        'late_delivery',
        'refund_request',
        'restaurant_issue',
        'rider_issue',
        'general',
      ]),
      priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
      subject: z.string().min(4).max(140),
      description: z.string().min(6).max(600),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Please complete all ticket fields.' });

    const user = req.dbUser!;
    const ticketNumber = `SUP-${Math.floor(1000 + Math.random() * 8999)}`;

    const [created] = await db
      .insert(supportTickets)
      .values({
        ticketNumber,
        userId: user.id,
        customerName: user.fullName,
        orderId: parsed.data.orderId ?? null,
        category: parsed.data.category,
        priority: parsed.data.priority,
        status: 'open',
        assignedTo: 'Support Queue',
        subject: parsed.data.subject,
        description: parsed.data.description,
        messagesJson: [
          {
            id: `msg-${Date.now()}`,
            sender: user.fullName,
            role: 'customer',
            text: parsed.data.description,
            createdAt: new Date().toISOString(),
          },
        ],
      })
      .returning();

    broadcast('ticket:created', created);
    res.status(201).json(created);
  } catch (error) {
    console.error('Create ticket error:', error);
    res.status(500).json({ error: 'Failed to create support ticket.' });
  }
});

app.post('/api/support/tickets/:id/messages', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const schema = z.object({
      text: z.string().min(1).max(1000),
      senderRole: z.enum(['customer', 'support']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Message text cannot be empty.' });

    const [ticket] = await db.select().from(supportTickets).where(eq(supportTickets.id, id)).limit(1);
    if (!ticket) return res.status(404).json({ error: 'Ticket not found.' });

    const newMsg = {
      id: `msg-${Date.now()}`,
      sender: req.dbUser!.fullName,
      role: parsed.data.senderRole ?? (req.dbUser!.role === 'support' || req.dbUser!.role === 'admin' ? 'support' : 'customer'),
      text: parsed.data.text,
      createdAt: new Date().toISOString(),
    };

    const nextMessages = [...(ticket.messagesJson ?? []), newMsg];
    const [updated] = await db
      .update(supportTickets)
      .set({
        messagesJson: nextMessages,
        status: ticket.status === 'open' && newMsg.role === 'support' ? 'in_progress' : ticket.status,
        updatedAt: new Date(),
      })
      .where(eq(supportTickets.id, id))
      .returning();

    broadcast('ticket:message', { ticketId: id, ticket: updated, message: newMsg });
    res.json(updated);
  } catch (error) {
    console.error('Ticket message error:', error);
    res.status(500).json({ error: 'Failed to send message.' });
  }
});

app.patch('/api/support/tickets/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const schema = z.object({
      status: z.enum(['open', 'in_progress', 'resolved', 'closed']).optional(),
      priority: z.enum(['low', 'medium', 'high', 'urgent']).optional(),
      assignedTo: z.string().max(80).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid ticket update.' });

    const [updated] = await db
      .update(supportTickets)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(supportTickets.id, id))
      .returning();

    broadcast('ticket:updated', updated);
    res.json(updated);
  } catch (error) {
    console.error('Update ticket error:', error);
    res.status(500).json({ error: 'Failed to update ticket.' });
  }
});

// ============================================================================
// GEMINI AI ENGINE (CONCIERGE, RESTAURANT OPTIMIZER, SUPPORT COPILOT, FRAUD)
// ============================================================================

app.post('/api/ai/assistant', optionalAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureSeeded();
    const query = String(req.body.query || '').trim();
    const location = String(req.body.location || 'Gulshan & Banani, Dhaka');
    if (!query) return res.status(400).json({ error: 'Please enter a food question.' });

    const [restRows, itemRows, couponRows] = await Promise.all([
      db.select().from(restaurants).where(eq(restaurants.isOpen, true)),
      db.select().from(foodItems).where(eq(foodItems.isAvailable, true)),
      db.select().from(coupons).where(eq(coupons.isActive, true)),
    ]);

    const restMap = new Map(restRows.map((r) => [r.id, r]));
    let orderHistorySummary = '';
    if (req.dbUser) {
      const recent = await db
        .select()
        .from(orders)
        .where(eq(orders.customerId, req.dbUser.id))
        .orderBy(desc(orders.createdAt))
        .limit(3);
      orderHistorySummary = recent
        .map((o) => `${restMap.get(o.restaurantId)?.name ?? 'Restaurant'} (৳${o.totalAmount})`)
        .join(', ');
    }

    const aiResult = await runFoodAssistant(query, {
      restaurants: restRows.map((r) => ({
        id: r.id,
        name: r.name,
        area: r.area,
        rating: r.rating,
        deliveryFee: r.deliveryFee,
        avgPrepTimeMins: r.avgPrepTimeMins,
        cuisines: r.cuisineTypes,
        discountLabel: r.discountLabel,
      })),
      items: itemRows.map((i) => ({
        id: i.id,
        restaurantId: i.restaurantId,
        restaurantName: restMap.get(i.restaurantId)?.name ?? '',
        name: i.name,
        description: i.description,
        price: i.basePrice,
        isVeg: i.isVeg,
        isTrending: i.isTrending,
      })),
      coupons: couponRows.map((c) => ({
        code: c.code,
        title: c.title,
        minOrderAmount: c.minOrderAmount,
      })),
      userLocation: location,
      orderHistorySummary,
    });

    res.json({
      ...aiResult,
      matchedItems: itemRows
        .filter((i) => aiResult.recommendedItemIds.includes(i.id))
        .map((i) => ({ ...i, restaurantName: restMap.get(i.restaurantId)?.name ?? '' })),
      matchedRestaurants: restRows.filter((r) => aiResult.recommendedRestaurantIds.includes(r.id)),
    });
  } catch (error: any) {
    console.error('AI Assistant error:', error);
    res.status(502).json({
      error: error?.message || 'AI Concierge could not respond right now. Please try again.',
    });
  }
});

app.post('/api/ai/restaurant-insights', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const restaurantId = Number(req.body.restaurantId);
    const [rest] = await db.select().from(restaurants).where(eq(restaurants.id, restaurantId)).limit(1);
    if (!rest) return res.status(404).json({ error: 'Restaurant not found.' });

    const [menu, orderRows] = await Promise.all([
      db.select().from(foodItems).where(eq(foodItems.restaurantId, restaurantId)),
      db.select().from(orders).where(eq(orders.restaurantId, restaurantId)),
    ]);

    const insights = await runRestaurantInsights({
      restaurantName: rest.name,
      rating: rest.rating,
      commissionRate: rest.commissionRate,
      menuItems: menu.map((m) => ({
        name: m.name,
        price: m.basePrice,
        isAvailable: m.isAvailable,
        isTrending: m.isTrending,
      })),
      recentOrdersCount: orderRows.length,
      totalRevenue: orderRows.reduce((s, o) => s + o.subtotal, 0),
    });

    res.json(insights);
  } catch (error: any) {
    console.error('AI restaurant insights error:', error);
    res.status(502).json({ error: error?.message || 'AI insights failed to generate.' });
  }
});

app.post('/api/ai/support-assist', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const ticketId = Number(req.body.ticketId);
    const [ticket] = await db.select().from(supportTickets).where(eq(supportTickets.id, ticketId)).limit(1);
    if (!ticket) return res.status(404).json({ error: 'Ticket not found.' });

    let orderInfo: { orderNumber?: string; orderTotal?: number } = {};
    if (ticket.orderId) {
      const [ord] = await db.select().from(orders).where(eq(orders.id, ticket.orderId)).limit(1);
      if (ord) orderInfo = { orderNumber: ord.orderNumber, orderTotal: ord.totalAmount };
    }

    const result = await runSupportCopilot({
      subject: ticket.subject,
      category: ticket.category,
      description: ticket.description,
      ...orderInfo,
    });
    res.json(result);
  } catch (error: any) {
    console.error('AI support copilot error:', error);
    res.status(502).json({ error: error?.message || 'AI Support Copilot unavailable.' });
  }
});

app.post('/api/ai/fraud-check', requireAuth, async (_req: AuthRequest, res: Response) => {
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
    res.json(audit);
  } catch (error: any) {
    console.error('AI fraud check error:', error);
    res.status(502).json({ error: error?.message || 'AI fraud scan failed.' });
  }
});

// Mount Google Maps Platform Server-Side Proxy (Places API New, Geocoding API, Routes API)
app.use('/api/maps', createMapsRouter());

// Mount Food Express V2 Ecosystem API
app.use('/api/v2', createV2Router(broadcast, hydrateOrders));

// ============================================================================
// VITE DEV MIDDLEWARE / PRODUCTION STATIC HOSTING
// ============================================================================

async function startServer() {
  const PORT = 3000;
  const isProd = process.env.NODE_ENV === 'production';

  // Ensure non-fictional core config and hashed initial Super Admin bootstrap exist
  try {
    await ensureSeeded();
    await ensureV2Seeded();
    await ensureEnvBootstrapAdmin();
  } catch (err) {
    console.error('Startup config bootstrap warning:', err);
  }

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });

    // Vite 8 still invokes transport.connect() inside /@vite/client even when server.hmr & server.ws are false,
    // and plugins (such as vite-plugin-pwa) may call import.meta.hot.send() which throws SendBeforeConnectError.
    // Keep all Vite client exports intact while safely no-oping disabled HMR transport calls.
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const transformed = await vite.transformRequest('/@vite/client');
        if (!transformed?.code) return next();
        const patched = transformed.code
          .replace(
            /transport\.connect\s*\(\s*createHMRHandler\s*\(\s*handleMessage\s*\)\s*\)\s*;?/g,
            '/* HMR WebSocket disabled */'
          )
          .replace(
            /else\s+throw\s+new\s+SendBeforeConnectError\s*\(\s*["']send was called before connect["']\s*\)\s*;?/g,
            'else return;'
          )
          .replace(
            /else\s+throw\s+new\s+SendBeforeConnectError\s*\(\s*["']invoke was called before connect["']\s*\)\s*;?/g,
            'else return undefined;'
          );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.send(patched);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Food Express server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
