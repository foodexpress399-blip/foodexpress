import { Router, Request, Response } from 'express';
import { and, desc, eq, gt, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import QRCode from 'qrcode';
import { db } from '../db/index.ts';
import {
  aiUsageLogs,
  cateringOrders,
  checkoutSessions,
  commissionRecords,
  corporateAccounts,
  coupons,
  customerProfiles,
  deliveryAssignments,
  deliveryZones,
  dynamicPricingRules,
  eventBookings,
  financialTransactions,
  foodAddons,
  foodItems,
  foodRescueListings,
  foodRescueOrders,
  foodVariants,
  fraudAlerts,
  groupOrderMembers,
  groupOrders,
  inventoryItems,
  inventoryMovements,
  loyaltyTransactions,
  martOrders,
  martProducts,
  notifications,
  orderItems,
  orders,
  orderStatusHistory,
  payments,
  platformExpenses,
  priceHistory,
  refunds,
  restaurants,
  reviews,
  rewardRules,
  riderEarnings,
  riders,
  routeCalculations,
} from '../db/schema.ts';
import { ensureSeeded } from '../db/seed.ts';
import { ensureV2Seeded } from '../db/seedV2.ts';
import { AuthRequest, optionalAuth, requireAuth } from '../middleware/auth.ts';
import { AdminRequest, recordAdminAudit, requireAdmin } from '../lib/adminAuth.ts';
import {
  aggregateMultiRestaurantCheckout,
  calculateCustomerOrder,
  calculateGatewayFee,
  calculatePlatformProfitability,
  calculateRestaurantSettlement,
  calculateRiderPayment,
  calculateRoadDeliveryFee,
  ChildOrderFinancialSummary,
} from '../lib/financialEngine.ts';
import { computeDrivingRoute, MapsApiError } from '../lib/googleMaps.ts';
import { getActiveDeliveryPricingRule } from './mapsRouter.ts';
import { createAdminNotification } from './adminConsolidationRouter.ts';
import {
  runRestaurantBusinessAnalyst,
  runReviewSentimentAnalyzer,
  runVisualFoodSearch,
} from '../lib/gemini.ts';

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

function computeTier(lifetimePoints: number, rules: typeof rewardRules.$inferSelect): string {
  if (lifetimePoints >= rules.platinumMin) return 'Platinum';
  if (lifetimePoints >= rules.goldMin) return 'Gold';
  if (lifetimePoints >= rules.silverMin) return 'Silver';
  return 'Bronze';
}

function toCsv(headers: string[], rows: (string | number | boolean | null | undefined)[][]): string {
  const esc = (v: unknown) => {
    const str = String(v ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  return [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
}

export function createV2Router(
  broadcast: (event: string, payload: unknown) => void,
  hydrateOrders: (rows: (typeof orders.$inferSelect)[]) => Promise<any[]>
) {
  const router = Router();

  const ensureAll = async () => {
    await ensureSeeded();
    await ensureV2Seeded();
  };

  // ==========================================================================
  // F06: SEARCH FOOD BY PHOTO (MULTIMODAL GEMINI VISION)
  // ==========================================================================
  router.post('/ai/photo-search', optionalAuth, async (req: AuthRequest, res: Response) => {
    try {
      await ensureAll();
      const schema = z.object({
        imageBase64: z.string().min(50),
        mimeType: z.string().default('image/jpeg'),
        note: z.string().max(200).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Please upload a valid food photo.' });
      }

      const [restRows, itemRows] = await Promise.all([
        db
          .select()
          .from(restaurants)
          .where(and(eq(restaurants.approvalStatus, 'approved'), eq(restaurants.isVerified, true))),
        db.select().from(foodItems).where(eq(foodItems.isAvailable, true)),
      ]);
      const restMap = new Map(restRows.map((r) => [r.id, r]));

      const result = await runVisualFoodSearch(
        parsed.data.imageBase64,
        parsed.data.mimeType,
        {
          restaurants: restRows.map((r) => ({
            id: r.id,
            name: r.name,
            area: r.area,
            cuisines: r.cuisineTypes,
          })),
          items: itemRows
            .filter((i) => restMap.has(i.restaurantId))
            .map((i) => ({
              id: i.id,
              restaurantId: i.restaurantId,
              restaurantName: restMap.get(i.restaurantId)?.name ?? '',
              name: i.name,
              description: i.description,
              price: i.basePrice,
            })),
        },
        parsed.data.note
      );

      res.json({
        ...result,
        matchedItems: itemRows
          .filter((i) => result.matchedItemIds.includes(i.id))
          .map((i) => ({ ...i, restaurantName: restMap.get(i.restaurantId)?.name ?? '' })),
        matchedRestaurants: restRows.filter((r) => result.matchedRestaurantIds.includes(r.id)),
      });
    } catch (error: any) {
      console.error('Visual food search error:', error);
      res.status(502).json({ error: error?.message || 'Unable to analyze food photo right now.' });
    }
  });

  // ==========================================================================
  // F08: MULTI-RESTAURANT CART & PARENT-CHILD CHECKOUT (REAL ROUTES + DECIMAL-SAFE ENGINE)
  // ==========================================================================
  router.post('/checkout/multi', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      await ensureAll();
      const schema = z.object({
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
        groups: z
          .array(
            z.object({
              restaurantId: z.number().int(),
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
            })
          )
          .min(1),
      });

      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: 'Please set a verified GPS or map delivery location and complete all checkout fields.',
        });
      }

      const user = req.dbUser!;
      const data = parsed.data;

      const rawIdemKey =
        (typeof req.headers['idempotency-key'] === 'string' && req.headers['idempotency-key'].trim()) ||
        data.idempotencyKey?.trim() ||
        null;
      if (rawIdemKey) {
        const existingDup = await db
          .select()
          .from(orders)
          .where(eq(orders.idempotencyKey, `${rawIdemKey}:0`))
          .limit(1);
        if (existingDup.length > 0 && existingDup[0].checkoutSessionId) {
          const [existingSession] = await db
            .select()
            .from(checkoutSessions)
            .where(eq(checkoutSessions.id, existingDup[0].checkoutSessionId))
            .limit(1);
          const sessionOrders = await db
            .select()
            .from(orders)
            .where(eq(orders.checkoutSessionId, existingDup[0].checkoutSessionId));
          const hydratedExisting = await hydrateOrders(sessionOrders);
          return res.status(200).json({
            session: existingSession,
            orders: hydratedExisting,
            idempotentReplay: true,
          });
        }
      }
      const restIds = data.groups.map((g) => g.restaurantId);
      const allFoodIds = data.groups.flatMap((g) => g.items.map((i) => i.foodItemId));

      const [restRows, dbItems, dbVariants, dbAddons, zoneRows, [rRules], [profile], pricingRule] =
        await Promise.all([
          db.select().from(restaurants).where(inArray(restaurants.id, restIds)),
          db.select().from(foodItems).where(inArray(foodItems.id, allFoodIds)),
          db.select().from(foodVariants).where(inArray(foodVariants.foodItemId, allFoodIds)),
          db.select().from(foodAddons).where(inArray(foodAddons.foodItemId, allFoodIds)),
          db.select().from(deliveryZones).where(eq(deliveryZones.name, data.deliveryArea)).limit(1),
          db.select().from(rewardRules).limit(1),
          db.select().from(customerProfiles).where(eq(customerProfiles.userId, user.id)).limit(1),
          getActiveDeliveryPricingRule(),
        ]);

      const restMap = new Map(restRows.map((r) => [r.id, r]));
      const itemMap = new Map(dbItems.map((i) => [i.id, i]));
      const zone = zoneRows[0];
      const taxRate = zone?.taxRate ?? 0.05;

      let couponRecord: typeof coupons.$inferSelect | null = null;
      if (data.couponCode && data.couponCode.trim()) {
        const [c] = await db
          .select()
          .from(coupons)
          .where(and(eq(coupons.code, data.couponCode.trim().toUpperCase()), eq(coupons.isActive, true)))
          .limit(1);
        if (c) couponRecord = c;
      }

      type PreparedChild = {
        rest: typeof restaurants.$inferSelect;
        financial: ChildOrderFinancialSummary;
        roadDistanceKm: number;
        routeDurationMins: number;
        routeMeta: {
          distanceMeters: number;
          durationSeconds: number;
          encodedPolyline: string;
        };
        etaMins: number;
        lineItems: {
          foodItemId: number;
          itemName: string;
          variantName: string | null;
          addonsJson: { name: string; price: number }[];
          quantity: number;
          unitPrice: number;
          totalPrice: number;
          specialInstructions: string;
        }[];
      };

      const preparedChildren: PreparedChild[] = [];

      for (const group of data.groups) {
        const rest = restMap.get(group.restaurantId);
        if (!rest) return res.status(404).json({ error: `Restaurant #${group.restaurantId} not found.` });
        if (!rest.isVerified || rest.approvalStatus !== 'approved') {
          return res.status(400).json({
            error: `${rest.name} is not an active verified Food Express Partner and cannot accept online orders.`,
          });
        }
        if (!rest.isOpen || rest.isTemporarilyClosed) {
          return res.status(400).json({ error: `${rest.name} is currently closed.` });
        }

        const engineLineInputs: {
          unitBasePrice: number;
          itemDiscountPercent: number;
          quantity: number;
          discountFundedBy: 'restaurant';
        }[] = [];
        const lineItems: PreparedChild['lineItems'] = [];
        let preCouponNetFood = 0;

        for (const reqItem of group.items) {
          const dbItem = itemMap.get(reqItem.foodItemId);
          if (!dbItem || dbItem.restaurantId !== rest.id || !dbItem.isAvailable) {
            return res.status(400).json({ error: `Item from ${rest.name} is currently unavailable.` });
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

          engineLineInputs.push({
            unitBasePrice: unitGross,
            itemDiscountPercent: dbItem.discountPercent || 0,
            quantity: reqItem.quantity,
            discountFundedBy: 'restaurant',
          });

          lineItems.push({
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
            error: `Minimum order for ${rest.name} is ৳${rest.minOrderAmount} (current: ৳${preCouponNetFood.toFixed(2)}).`,
          });
        }

        // Compute REAL road distance & traffic-aware ETA via Google Routes API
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
            return res.status(err.status).json({
              error: `Unable to calculate road delivery distance for ${rest.name}: ${err.message}`,
              code: err.code,
            });
          }
          throw err;
        }

        const isGoldFreeDelivery = Boolean(
          profile &&
            (profile.membershipTier === 'Gold' || profile.membershipTier === 'Platinum') &&
            rRules &&
            preCouponNetFood >= rRules.goldFreeDeliveryMin
        );

        const deliveryQuote = calculateRoadDeliveryFee({
          roadDistanceKm: route.distanceKm,
          foodSubtotal: preCouponNetFood,
          rule: pricingRule,
          restaurantFreeDelivery: rest.freeDelivery,
          membershipFreeDelivery: isGoldFreeDelivery,
        });

        if (!deliveryQuote.withinServiceRadius) {
          return res.status(400).json({
            error: `${rest.name} is ${route.distanceKm} km by road — outside the ${deliveryQuote.maxDeliveryRadiusKm} km delivery radius.`,
          });
        }

        const applicableCoupon =
          couponRecord && (!couponRecord.restaurantId || couponRecord.restaurantId === rest.id)
            ? {
                discountType: couponRecord.discountType as 'percentage' | 'fixed' | 'free_delivery',
                discountValue: couponRecord.discountValue,
                maxDiscount: couponRecord.maxDiscount,
                minOrderAmount: couponRecord.minOrderAmount,
                fundedBy: (couponRecord.restaurantId ? 'restaurant' : 'platform') as 'platform' | 'restaurant',
              }
            : null;

        const orderCalc = calculateCustomerOrder({
          items: engineLineInputs,
          deliveryFee: deliveryQuote.finalDeliveryFee,
          serviceFee: 15,
          taxRateDecimal: taxRate,
          orderCoupon: applicableCoupon,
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

        preparedChildren.push({
          rest,
          financial: {
            restaurantId: rest.id,
            orderCalc,
            settlement,
            riderPay,
            gatewayFee,
          },
          roadDistanceKm: route.distanceKm,
          routeDurationMins: route.durationMins,
          routeMeta: {
            distanceMeters: route.distanceMeters,
            durationSeconds: route.durationSeconds,
            encodedPolyline: route.encodedPolyline,
          },
          etaMins: Math.max(10, rest.avgPrepTimeMins + route.durationMins),
          lineItems,
        });
      }

      const aggregated = aggregateMultiRestaurantCheckout(preparedChildren.map((c) => c.financial));

      let initialPaymentStatus: 'pending' | 'processing' | 'paid' = 'pending';
      if (data.paymentMethod === 'wallet') {
        if (!profile || profile.walletBalance < aggregated.combinedCustomerPayable) {
          return res.status(400).json({ error: 'Insufficient Food Express Wallet balance for combined checkout.' });
        }
        await db
          .update(customerProfiles)
          .set({
            walletBalance: Math.round((profile.walletBalance - aggregated.combinedCustomerPayable) * 100) / 100,
            updatedAt: new Date(),
          })
          .where(eq(customerProfiles.userId, user.id));
        initialPaymentStatus = 'paid';
      } else if (data.paymentMethod === 'cod') {
        initialPaymentStatus = 'pending';
      } else {
        initialPaymentStatus = 'processing';
      }

      const sessionNumber = `FE-CHK-${Date.now().toString().slice(-6)}`;
      const [session] = await db
        .insert(checkoutSessions)
        .values({
          sessionNumber,
          customerId: user.id,
          customerName: user.fullName,
          childOrderCount: aggregated.childCount,
          combinedSubtotal: aggregated.combinedNetFoodSubtotal,
          combinedDeliveryFee: aggregated.combinedDeliveryFee,
          combinedServiceFee: aggregated.combinedServiceFee,
          combinedTax: aggregated.combinedTax,
          combinedDiscount: aggregated.combinedTotalDiscount,
          combinedTotal: aggregated.combinedCustomerPayable,
          paymentMethod: data.paymentMethod,
          paymentStatus: initialPaymentStatus,
        })
        .returning();

      const createdOrders: (typeof orders.$inferSelect)[] = [];
      for (let idx = 0; idx < preparedChildren.length; idx++) {
        const child = preparedChildren[idx];
        const { orderCalc, settlement, riderPay, gatewayFee } = child.financial;
        const orderNumber = `FE-2026-${Math.floor(1000 + Math.random() * 8999)}`;
        const deliveryOtp = String(Math.floor(1000 + Math.random() * 8999));
        const isHighCod = orderCalc.customerPayable > 3500 && data.paymentMethod === 'cod';

        const [createdOrder] = await db
          .insert(orders)
          .values({
            orderNumber,
            idempotencyKey: rawIdemKey ? `${rawIdemKey}:${idx}` : null,
            riderAssignmentStatus: 'unassigned',
            checkoutSessionId: session.id,
            customerId: user.id,
            customerName: user.fullName,
            restaurantId: child.rest.id,
            status: 'placed',
            kitchenStage: 'order_received',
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
            roadDistanceKm: child.roadDistanceKm.toFixed(3),
            routeDurationMins: child.routeDurationMins,
            totalAmount: orderCalc.customerPayable,
            couponCode: orderCalc.orderDiscountTotal + orderCalc.deliveryDiscountTotal > 0 ? couponRecord?.code ?? null : null,
            deliveryOtp,
            estimatedArrivalMins: child.etaMins,
            fraudRiskFlag: isHighCod ? 'medium' : 'low',
          })
          .returning();

        await db.insert(orderItems).values(
          child.lineItems.map((li) => ({
            orderId: createdOrder.id,
            ...li,
          }))
        );

        await db.insert(routeCalculations).values({
          orderId: createdOrder.id,
          routeType: 'restaurant_to_customer',
          originLat: child.rest.lat,
          originLng: child.rest.lng,
          destLat: data.deliveryLat,
          destLng: data.deliveryLng,
          distanceMeters: child.routeMeta.distanceMeters,
          distanceKm: child.roadDistanceKm.toFixed(3),
          durationSeconds: child.routeMeta.durationSeconds,
          durationMins: child.routeDurationMins,
          trafficAware: true,
          encodedPolyline: child.routeMeta.encodedPolyline,
          provider: 'google_routes_api',
        });

        await db.insert(commissionRecords).values({
          orderId: createdOrder.id,
          restaurantId: child.rest.id,
          foodSubtotal: settlement.grossFoodSubtotal.toFixed(2),
          restaurantFundedDiscount: settlement.restaurantFundedDiscount.toFixed(2),
          platformFundedDiscount: settlement.platformFundedDiscount.toFixed(2),
          commissionableSales: settlement.commissionableSales.toFixed(2),
          commissionPercent: settlement.commissionRatePercent.toFixed(2),
          commissionAmount: settlement.commissionAmount.toFixed(2),
          contractualDeductions: settlement.contractualDeductions.toFixed(2),
          netRestaurantSettlement: settlement.netRestaurantSettlement.toFixed(2),
        });

        await db.insert(financialTransactions).values([
          {
            transactionRef: `PAY-${createdOrder.id}-${Date.now()}`,
            orderId: createdOrder.id,
            checkoutSessionId: session.id,
            restaurantId: child.rest.id,
            entryType: 'customer_payment',
            direction: 'credit',
            amount: orderCalc.customerPayable.toFixed(2),
            fundingSource: 'customer',
            description: `Customer payable for ${orderNumber}`,
          },
          {
            transactionRef: `COMM-${createdOrder.id}-${Date.now()}`,
            orderId: createdOrder.id,
            checkoutSessionId: session.id,
            restaurantId: child.rest.id,
            entryType: 'restaurant_commission',
            direction: 'credit',
            amount: settlement.commissionAmount.toFixed(2),
            fundingSource: 'platform',
            description: `${settlement.commissionRatePercent}% commission on ৳${settlement.commissionableSales.toFixed(2)}`,
          },
          {
            transactionRef: `SETTLE-${createdOrder.id}-${Date.now()}`,
            orderId: createdOrder.id,
            checkoutSessionId: session.id,
            restaurantId: child.rest.id,
            entryType: 'restaurant_settlement',
            direction: 'debit',
            amount: settlement.netRestaurantSettlement.toFixed(2),
            fundingSource: 'restaurant',
            description: `Net settlement payable to ${child.rest.name}`,
          },
        ]);

        await db.insert(orderStatusHistory).values({
          orderId: createdOrder.id,
          status: 'placed',
          note:
            preparedChildren.length > 1
              ? `Child order ${idx + 1} of ${preparedChildren.length} (${sessionNumber}, ${child.roadDistanceKm} km road) — sent to ${child.rest.name}`
              : `Order placed (${child.roadDistanceKm} km road route) — sent to ${child.rest.name}`,
          actorRole: 'customer',
        });

        await db.insert(payments).values({
          orderId: createdOrder.id,
          userId: user.id,
          gateway: data.paymentMethod,
          transactionRef: `${data.paymentMethod.toUpperCase()}-${Date.now().toString().slice(-6)}-${createdOrder.id}`,
          amount: orderCalc.customerPayable,
          status: initialPaymentStatus,
          verifiedAt: initialPaymentStatus === 'paid' ? new Date() : null,
        });

        if (isHighCod) {
          await db.insert(fraudAlerts).values({
            orderId: createdOrder.id,
            userId: user.id,
            alertType: 'high_value_cod',
            riskScore: 66,
            riskLevel: 'medium',
            indicatorsJson: [
              `High-value Cash on Delivery order (৳${orderCalc.customerPayable.toFixed(2)})`,
              'Recommended for human phone confirmation prior to kitchen dispatch',
            ],
            explanation: 'Explainable anomaly indicator only — no automatic account action taken.',
            status: 'open',
          });
        }

        createdOrders.push(createdOrder);
      }

      if (couponRecord && aggregated.combinedOrderDiscounts > 0) {
        await db
          .update(coupons)
          .set({ usageCount: sql`${coupons.usageCount} + 1` })
          .where(eq(coupons.id, couponRecord.id));
      }

      const pointsRate = rRules?.pointsPer100Bdt ?? 10;
      const earnedPoints = Math.max(5, Math.floor((aggregated.combinedCustomerPayable / 100) * pointsRate));
      if (profile) {
        const nextLifetime = (profile.lifetimePoints ?? 0) + earnedPoints;
        const nextTier = rRules ? computeTier(nextLifetime, rRules) : profile.membershipTier;
        const cashback =
          nextTier === 'Platinum' && rRules
            ? Math.round(((aggregated.combinedCustomerPayable * rRules.platinumCashbackPercent) / 100) * 100) / 100
            : 0;
        await db
          .update(customerProfiles)
          .set({
            loyaltyPoints: profile.loyaltyPoints + earnedPoints,
            lifetimePoints: nextLifetime,
            membershipTier: nextTier,
            walletBalance:
              Math.round(
                (profile.walletBalance + cashback - (data.paymentMethod === 'wallet' ? aggregated.combinedCustomerPayable : 0)) *
                  100
              ) / 100,
            cashbackEarned: Math.round(((profile.cashbackEarned ?? 0) + cashback) * 100) / 100,
            updatedAt: new Date(),
          })
          .where(eq(customerProfiles.userId, user.id));
      }

      await db.insert(loyaltyTransactions).values({
        userId: user.id,
        pointsDelta: earnedPoints,
        description: `Earned on ${preparedChildren.length > 1 ? `Multi-Restaurant Checkout ${sessionNumber}` : createdOrders[0].orderNumber}`,
        orderId: createdOrders[0]?.id ?? null,
      });

      await db.insert(notifications).values({
        userId: user.id,
        title:
          preparedChildren.length > 1
            ? `${preparedChildren.length} orders placed (${sessionNumber})`
            : `Order ${createdOrders[0].orderNumber} placed`,
        body: `Separate kitchen preparation & riders dispatched for ${preparedChildren.map((c) => c.rest.name).join(' & ')}.`,
        type: 'order',
      });

      const hydrated = await hydrateOrders(createdOrders);
      for (const h of hydrated) {
        broadcast('order:created', h);
        await createAdminNotification(broadcast, {
          category: 'new_order',
          title: `New Order ${h.orderNumber} — ৳${Number(h.totalAmount || 0).toFixed(2)}`,
          body: `${user.fullName} (${data.contactPhone}) ordered ${(h.items || []).length} item(s) from ${h.restaurantName} → ${data.deliveryAddress}`,
          orderId: h.id,
          orderNumber: h.orderNumber,
          entityType: 'order',
          entityId: h.id,
          payload: {
            orderId: h.id,
            orderNumber: h.orderNumber,
            customerName: user.fullName,
            contactPhone: data.contactPhone,
            deliveryAddress: data.deliveryAddress,
            deliveryArea: data.deliveryArea,
            restaurantId: h.restaurantId,
            restaurantName: h.restaurantName,
            itemsCount: (h.items || []).length,
            itemsSummary: (h.items || []).map((i: any) => `${i.quantity}x ${i.itemName}`).join(', '),
            totalAmount: h.totalAmount,
            paymentMethod: data.paymentMethod,
            paymentStatus: initialPaymentStatus,
            createdAt: h.createdAt,
          },
        });
      }

      res.status(201).json({
        session,
        orders: hydrated,
        financialSummary: aggregated,
        earnedPoints,
      });
    } catch (error) {
      console.error('Multi-restaurant checkout error:', error);
      res.status(500).json({ error: 'Unable to complete multi-restaurant checkout.' });
    }
  });

  // ==========================================================================
  // F02: GROUP ORDERING SYSTEM
  // ==========================================================================
  router.get('/group-orders', async (_req: Request, res: Response) => {
    try {
      await ensureAll();
      const [groups, members, restRows] = await Promise.all([
        db.select().from(groupOrders).orderBy(desc(groupOrders.createdAt)).limit(20),
        db.select().from(groupOrderMembers),
        db.select().from(restaurants),
      ]);
      const restMap = new Map(restRows.map((r) => [r.id, r.name]));
      res.json(
        groups.map((g) => {
          const gMembers = members.filter((m) => m.groupOrderId === g.id);
          return {
            ...g,
            restaurantName: restMap.get(g.restaurantId) ?? 'Partner Kitchen',
            members: gMembers,
            totalAmount: gMembers.reduce((s, m) => s + m.subtotal, 0),
          };
        })
      );
    } catch (error) {
      console.error('GET group-orders error:', error);
      res.status(500).json({ error: 'Failed to load group orders.' });
    }
  });

  router.post('/group-orders', optionalAuth, async (req: AuthRequest, res: Response) => {
    try {
      await ensureAll();
      const schema = z.object({
        hostName: z.string().min(2).max(80),
        restaurantId: z.number().int(),
        title: z.string().min(3).max(120),
        budgetLimit: z.number().min(200).max(500000).default(3500),
        deadlineAt: z.string().min(2).max(60).default('Today, 8:00 PM'),
        paymentResponsibility: z.enum(['host_pays', 'split_equal', 'pay_own']).default('host_pays'),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Please complete all group order details.' });

      const shareCode = `GRP-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
      const [created] = await db
        .insert(groupOrders)
        .values({
          shareCode,
          hostUserId: req.dbUser?.id ?? null,
          hostName: parsed.data.hostName,
          restaurantId: parsed.data.restaurantId,
          title: parsed.data.title,
          budgetLimit: parsed.data.budgetLimit,
          deadlineAt: parsed.data.deadlineAt,
          paymentResponsibility: parsed.data.paymentResponsibility,
          status: 'open',
        })
        .returning();

      broadcast('group_order:updated', created);
      res.status(201).json({ ...created, members: [], totalAmount: 0 });
    } catch (error) {
      console.error('POST group-orders error:', error);
      res.status(500).json({ error: 'Failed to create group order.' });
    }
  });

  router.post('/group-orders/:shareCode/items', async (req: Request, res: Response) => {
    try {
      const shareCode = req.params.shareCode.trim().toUpperCase();
      const schema = z.object({
        memberName: z.string().min(2).max(80),
        memberEmail: z.string().max(120).optional(),
        foodItemId: z.number().int(),
        quantity: z.number().int().min(1).max(20).default(1),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid participant item payload.' });

      const [grp] = await db.select().from(groupOrders).where(eq(groupOrders.shareCode, shareCode)).limit(1);
      if (!grp) return res.status(404).json({ error: 'Group order code not found.' });
      if (grp.status !== 'open') return res.status(400).json({ error: 'This group order is locked or completed.' });

      const [item] = await db
        .select()
        .from(foodItems)
        .where(and(eq(foodItems.id, parsed.data.foodItemId), eq(foodItems.restaurantId, grp.restaurantId)))
        .limit(1);
      if (!item) return res.status(404).json({ error: 'Dish does not belong to this group order restaurant.' });

      const existingMembers = await db
        .select()
        .from(groupOrderMembers)
        .where(eq(groupOrderMembers.groupOrderId, grp.id));
      const currentTotal = existingMembers.reduce((s, m) => s + m.subtotal, 0);
      const addCost = item.basePrice * parsed.data.quantity;
      if (currentTotal + addCost > grp.budgetLimit) {
        return res.status(400).json({
          error: `Adding this dish exceeds the group budget limit of ৳${grp.budgetLimit}.`,
        });
      }

      const existingMember = existingMembers.find(
        (m) => m.memberName.toLowerCase() === parsed.data.memberName.trim().toLowerCase()
      );
      if (existingMember) {
        const nextItems = [...(existingMember.itemsJson ?? [])];
        const found = nextItems.find((x) => x.foodItemId === item.id);
        if (found) found.quantity += parsed.data.quantity;
        else nextItems.push({ foodItemId: item.id, name: item.name, price: item.basePrice, quantity: parsed.data.quantity });
        const nextSubtotal = nextItems.reduce((s, i) => s + i.price * i.quantity, 0);
        await db
          .update(groupOrderMembers)
          .set({ itemsJson: nextItems, subtotal: nextSubtotal, isReady: true })
          .where(eq(groupOrderMembers.id, existingMember.id));
      } else {
        await db.insert(groupOrderMembers).values({
          groupOrderId: grp.id,
          memberName: parsed.data.memberName.trim(),
          memberEmail: parsed.data.memberEmail ?? '',
          itemsJson: [{ foodItemId: item.id, name: item.name, price: item.basePrice, quantity: parsed.data.quantity }],
          subtotal: addCost,
          isReady: true,
        });
      }

      const updatedMembers = await db
        .select()
        .from(groupOrderMembers)
        .where(eq(groupOrderMembers.groupOrderId, grp.id));
      broadcast('group_order:updated', { shareCode, groupId: grp.id });
      res.json({
        ...grp,
        members: updatedMembers,
        totalAmount: updatedMembers.reduce((s, m) => s + m.subtotal, 0),
      });
    } catch (error) {
      console.error('Group order add item error:', error);
      res.status(500).json({ error: 'Unable to add item to group order.' });
    }
  });

  router.post('/group-orders/:shareCode/lock', async (req: Request, res: Response) => {
    try {
      const shareCode = req.params.shareCode.trim().toUpperCase();
      const [grp] = await db.select().from(groupOrders).where(eq(groupOrders.shareCode, shareCode)).limit(1);
      if (!grp) return res.status(404).json({ error: 'Group order not found.' });
      const nextStatus = grp.status === 'open' ? 'locked' : 'open';
      const [updated] = await db
        .update(groupOrders)
        .set({ status: nextStatus })
        .where(eq(groupOrders.id, grp.id))
        .returning();
      broadcast('group_order:updated', updated);
      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: 'Failed to toggle group order lock.' });
    }
  });

  router.post('/group-orders/:shareCode/checkout', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const shareCode = req.params.shareCode.trim().toUpperCase();
      const deliveryAddress = String(req.body.deliveryAddress || '').trim();
      const deliveryArea = String(req.body.deliveryArea || '').trim();
      const deliveryLat = Number(req.body.deliveryLat);
      const deliveryLng = Number(req.body.deliveryLng);
      const contactPhone = String(req.body.contactPhone || req.dbUser!.phone);

      if (!deliveryAddress || !Number.isFinite(deliveryLat) || !Number.isFinite(deliveryLng)) {
        return res.status(400).json({ error: 'A verified delivery address and GPS coordinates are required for group checkout.' });
      }

      const [grp] = await db.select().from(groupOrders).where(eq(groupOrders.shareCode, shareCode)).limit(1);
      if (!grp) return res.status(404).json({ error: 'Group order not found.' });
      if (grp.status === 'ordered') return res.status(400).json({ error: 'Group order was already submitted.' });

      const members = await db.select().from(groupOrderMembers).where(eq(groupOrderMembers.groupOrderId, grp.id));
      const allLineItems = members.flatMap((m) =>
        (m.itemsJson ?? []).map((it) => ({
          ...it,
          memberName: m.memberName,
        }))
      );
      if (allLineItems.length === 0) {
        return res.status(400).json({ error: 'Add at least one participant dish before checking out.' });
      }

      const [rest] = await db.select().from(restaurants).where(eq(restaurants.id, grp.restaurantId)).limit(1);
      if (!rest) return res.status(404).json({ error: 'Restaurant not found.' });

      const subtotal = allLineItems.reduce((s, i) => s + i.price * i.quantity, 0);
      const deliveryFee = rest.freeDelivery ? 0 : rest.deliveryFee;
      const serviceFee = 15;
      const taxAmount = Math.round(subtotal * 0.05 * 100) / 100;
      const totalAmount = Math.round((subtotal + deliveryFee + serviceFee + taxAmount) * 100) / 100;
      const orderNumber = `FE-GRP-${Math.floor(1000 + Math.random() * 8999)}`;

      const [createdOrder] = await db
        .insert(orders)
        .values({
          orderNumber,
          customerId: req.dbUser!.id,
          customerName: `${grp.hostName} (Group: ${grp.title})`,
          restaurantId: rest.id,
          status: 'placed',
          kitchenStage: 'order_received',
          deliveryAddress,
          deliveryArea: deliveryArea || rest.area,
          deliveryLat,
          deliveryLng,
          contactPhone,
          deliveryInstructions: `Group Order ${grp.shareCode} — ${members.length} participants (${grp.paymentResponsibility})`,
          paymentMethod: 'cod',
          paymentStatus: 'pending',
          subtotal,
          deliveryFee,
          serviceFee,
          taxAmount,
          discountAmount: 0,
          totalAmount,
          deliveryOtp: String(Math.floor(1000 + Math.random() * 8999)),
          estimatedArrivalMins: rest.avgPrepTimeMins + 14,
        })
        .returning();

      await db.insert(orderItems).values(
        allLineItems.map((li) => ({
          orderId: createdOrder.id,
          foodItemId: li.foodItemId,
          itemName: `${li.name} (${li.memberName})`,
          quantity: li.quantity,
          unitPrice: li.price,
          totalPrice: li.price * li.quantity,
          addonsJson: [],
          specialInstructions: `For ${li.memberName}`,
        }))
      );

      await db.insert(orderStatusHistory).values({
        orderId: createdOrder.id,
        status: 'placed',
        note: `Group order ${grp.shareCode} finalized by host (${members.length} participants)`,
        actorRole: 'customer',
      });

      await db
        .update(groupOrders)
        .set({ status: 'ordered', orderId: createdOrder.id })
        .where(eq(groupOrders.id, grp.id));

      const [hydrated] = await hydrateOrders([createdOrder]);
      broadcast('order:created', hydrated);
      res.status(201).json({ order: hydrated, groupCode: grp.shareCode });
    } catch (error) {
      console.error('Group order checkout error:', error);
      res.status(500).json({ error: 'Unable to submit group order.' });
    }
  });

  // ==========================================================================
  // F05: FOOD EXPRESS REWARDS & MEMBERSHIP TIERS
  // ==========================================================================
  router.get('/rewards', optionalAuth, async (req: AuthRequest, res: Response) => {
    try {
      await ensureAll();
      const [rules] = await db.select().from(rewardRules).limit(1);
      let userRewards: any = null;
      if (req.dbUser) {
        const [[profile], txns] = await Promise.all([
          db.select().from(customerProfiles).where(eq(customerProfiles.userId, req.dbUser.id)).limit(1),
          db
            .select()
            .from(loyaltyTransactions)
            .where(eq(loyaltyTransactions.userId, req.dbUser.id))
            .orderBy(desc(loyaltyTransactions.createdAt))
            .limit(20),
        ]);
        const lifetime = profile?.lifetimePoints ?? 0;
        const tier = rules ? computeTier(lifetime, rules) : 'Bronze';
        userRewards = {
          loyaltyPoints: profile?.loyaltyPoints ?? 0,
          lifetimePoints: lifetime,
          membershipTier: tier,
          walletBalance: profile?.walletBalance ?? 0,
          cashbackEarned: profile?.cashbackEarned ?? 0,
          referralCode: profile?.referralCode ?? `FE${req.dbUser.id}VIP`,
          transactions: txns,
        };
      }
      res.json({ rules, userRewards });
    } catch (error) {
      res.status(500).json({ error: 'Failed to load rewards.' });
    }
  });

  router.post('/rewards/redeem', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      await ensureAll();
      const pointsToRedeem = Number(req.body.points);
      if (!Number.isInteger(pointsToRedeem) || pointsToRedeem < 100) {
        return res.status(400).json({ error: 'Minimum redemption is 100 reward points.' });
      }
      const [[rules], [profile]] = await Promise.all([
        db.select().from(rewardRules).limit(1),
        db.select().from(customerProfiles).where(eq(customerProfiles.userId, req.dbUser!.id)).limit(1),
      ]);
      if (!profile || profile.loyaltyPoints < pointsToRedeem) {
        return res.status(400).json({ error: 'Not enough reward points available.' });
      }
      const creditBdt = Math.round((pointsToRedeem / 100) * (rules?.bdtPer100Points ?? 25));
      const [updated] = await db
        .update(customerProfiles)
        .set({
          loyaltyPoints: profile.loyaltyPoints - pointsToRedeem,
          walletBalance: profile.walletBalance + creditBdt,
          updatedAt: new Date(),
        })
        .where(eq(customerProfiles.userId, req.dbUser!.id))
        .returning();

      await db.insert(loyaltyTransactions).values({
        userId: req.dbUser!.id,
        pointsDelta: -pointsToRedeem,
        description: `Redeemed ${pointsToRedeem} pts for ৳${creditBdt} Food Express Wallet credit`,
      });

      res.json({
        redeemedPoints: pointsToRedeem,
        creditBdt,
        walletBalance: updated.walletBalance,
        loyaltyPoints: updated.loyaltyPoints,
      });
    } catch (error) {
      res.status(500).json({ error: 'Reward redemption failed.' });
    }
  });

  router.patch('/admin/rewards/rules', requireAdmin('marketing'), async (req: AdminRequest, res: Response) => {
    try {
      await ensureAll();
      const schema = z.object({
        pointsPer100Bdt: z.number().int().min(1).max(100).optional(),
        bdtPer100Points: z.number().min(5).max(500).optional(),
        referralBonusPoints: z.number().int().min(10).max(5000).optional(),
        silverMin: z.number().int().min(100).optional(),
        goldMin: z.number().int().min(200).optional(),
        platinumMin: z.number().int().min(500).optional(),
        goldFreeDeliveryMin: z.number().min(100).optional(),
        platinumCashbackPercent: z.number().min(1).max(20).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid reward rule parameters.' });

      const [existing] = await db.select().from(rewardRules).limit(1);
      const [updated] = await db
        .update(rewardRules)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(eq(rewardRules.id, existing.id))
        .returning();

      await recordAdminAudit({
        req,
        action: 'rewards:update_rules',
        entityType: 'reward_rules',
        entityId: updated.id,
        previousValue: existing as unknown as Record<string, unknown>,
        newValue: updated as unknown as Record<string, unknown>,
      });

      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: 'Failed to update reward rules.' });
    }
  });

  // ==========================================================================
  // F07: LIVE KITCHEN STATUS (7 REAL STAGES — NO FAKE KITCHEN CAMERAS)
  // ==========================================================================
  router.patch('/orders/:id/kitchen-stage', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const orderId = Number(req.params.id);
      const schema = z.object({
        stage: z.enum([
          'order_received',
          'order_accepted',
          'preparing_ingredients',
          'cooking',
          'packaging',
          'ready_for_pickup',
          'picked_up',
        ]),
        note: z.string().max(180).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid kitchen stage.' });

      const stageToOrderStatus: Record<string, string> = {
        order_received: 'placed',
        order_accepted: 'confirmed',
        preparing_ingredients: 'preparing',
        cooking: 'preparing',
        packaging: 'preparing',
        ready_for_pickup: 'ready',
        picked_up: 'picked_up',
      };

      const stageLabels: Record<string, string> = {
        order_received: 'Order Received by Kitchen',
        order_accepted: 'Order Accepted by Chef',
        preparing_ingredients: 'Preparing Fresh Ingredients',
        cooking: 'Cooking on Line',
        packaging: 'Sealing & Thermal Packaging',
        ready_for_pickup: 'Ready for Rider Pickup',
        picked_up: 'Picked Up by Rider',
      };

      const mappedStatus = stageToOrderStatus[parsed.data.stage];
      const [updated] = await db
        .update(orders)
        .set({
          kitchenStage: parsed.data.stage,
          status: mappedStatus,
          updatedAt: new Date(),
        })
        .where(eq(orders.id, orderId))
        .returning();

      if (!updated) return res.status(404).json({ error: 'Order not found.' });

      await db.insert(orderStatusHistory).values({
        orderId,
        status: mappedStatus,
        note: parsed.data.note || `Kitchen Live Stage: ${stageLabels[parsed.data.stage]}`,
        actorRole: 'restaurant_owner',
      });

      const [hydrated] = await hydrateOrders([updated]);
      broadcast('order:updated', hydrated);
      res.json(hydrated);
    } catch (error) {
      console.error('Kitchen stage update error:', error);
      res.status(500).json({ error: 'Failed to update kitchen stage.' });
    }
  });

  // ==========================================================================
  // F09: DIGITAL RESTAURANT QR MENU
  // ==========================================================================
  router.get('/restaurants/:slugOrId/qr', async (req: Request, res: Response) => {
    try {
      await ensureAll();
      const param = req.params.slugOrId;
      const numericId = Number(param);
      const [rest] = Number.isInteger(numericId)
        ? await db.select().from(restaurants).where(eq(restaurants.id, numericId)).limit(1)
        : await db.select().from(restaurants).where(eq(restaurants.slug, param)).limit(1);

      if (!rest) return res.status(404).json({ error: 'Restaurant not found.' });

      const origin = `${req.protocol}://${req.get('host')}`;
      const menuUrl = `${origin}/?menu=${encodeURIComponent(rest.slug)}`;
      const qrDataUrl = await QRCode.toDataURL(menuUrl, {
        width: 320,
        margin: 2,
        color: { dark: '#171717', light: '#FFFFFF' },
      });

      res.json({
        restaurantId: rest.id,
        restaurantName: rest.name,
        slug: rest.slug,
        menuUrl,
        qrDataUrl,
      });
    } catch (error) {
      console.error('QR generation error:', error);
      res.status(500).json({ error: 'Failed to generate restaurant QR menu.' });
    }
  });

  // ==========================================================================
  // F10: SMART DYNAMIC PRICING + PRICE HISTORY
  // ==========================================================================
  router.get('/restaurants/:id/dynamic-pricing', async (req: Request, res: Response) => {
    try {
      await ensureAll();
      const restaurantId = Number(req.params.id);
      const [rules, menu] = await Promise.all([
        db
          .select()
          .from(dynamicPricingRules)
          .where(eq(dynamicPricingRules.restaurantId, restaurantId))
          .orderBy(desc(dynamicPricingRules.createdAt)),
        db.select().from(foodItems).where(eq(foodItems.restaurantId, restaurantId)),
      ]);
      const itemIds = menu.map((m) => m.id);
      const history =
        itemIds.length > 0
          ? await db
              .select()
              .from(priceHistory)
              .where(inArray(priceHistory.foodItemId, itemIds))
              .orderBy(desc(priceHistory.createdAt))
              .limit(30)
          : [];
      res.json({ rules, history });
    } catch (error) {
      res.status(500).json({ error: 'Failed to load dynamic pricing rules.' });
    }
  });

  router.post('/restaurants/:id/dynamic-pricing', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.id);
      const schema = z.object({
        foodItemId: z.number().int().nullable().optional(),
        ruleName: z.string().min(3).max(120),
        ruleType: z.enum(['time_of_day', 'demand', 'promo', 'availability']).default('time_of_day'),
        adjustmentPercent: z.number().min(-30).max(15),
        activeHours: z.string().min(3).max(80).default('2:00 PM – 5:00 PM'),
        applyNow: z.boolean().default(false),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res
          .status(400)
          .json({ error: 'Adjustment must stay within Admin policy bounds (-30% to +15%).' });
      }

      const [created] = await db
        .insert(dynamicPricingRules)
        .values({
          restaurantId,
          foodItemId: parsed.data.foodItemId ?? null,
          ruleName: parsed.data.ruleName,
          ruleType: parsed.data.ruleType,
          adjustmentPercent: parsed.data.adjustmentPercent,
          minAllowedPercent: -30,
          maxAllowedPercent: 15,
          activeHours: parsed.data.activeHours,
          isApprovedByAdmin: true,
          isActive: true,
        })
        .returning();

      // Apply to item base price ONLY for future orders (never modifies confirmed order records)
      if (parsed.data.applyNow && parsed.data.foodItemId) {
        const [item] = await db
          .select()
          .from(foodItems)
          .where(and(eq(foodItems.id, parsed.data.foodItemId), eq(foodItems.restaurantId, restaurantId)))
          .limit(1);
        if (item) {
          const nextPrice = Math.max(40, Math.round(item.basePrice * (1 + parsed.data.adjustmentPercent / 100)));
          await db.update(foodItems).set({ basePrice: nextPrice }).where(eq(foodItems.id, item.id));
          await db.insert(priceHistory).values({
            foodItemId: item.id,
            previousPrice: item.basePrice,
            newPrice: nextPrice,
            reason: `Dynamic rule: ${parsed.data.ruleName} (${parsed.data.adjustmentPercent > 0 ? '+' : ''}${parsed.data.adjustmentPercent}%)`,
            changedBy: req.dbUser!.fullName,
          });
        }
      }

      res.status(201).json(created);
    } catch (error) {
      res.status(500).json({ error: 'Failed to create dynamic pricing rule.' });
    }
  });

  // ==========================================================================
  // F11: SMART INVENTORY MANAGEMENT
  // ==========================================================================
  router.get('/inventory', async (req: Request, res: Response) => {
    try {
      await ensureAll();
      const restaurantId = req.query.restaurantId ? Number(req.query.restaurantId) : undefined;
      const scope = String(req.query.scope || 'restaurant');

      const items = restaurantId
        ? await db.select().from(inventoryItems).where(eq(inventoryItems.restaurantId, restaurantId))
        : await db.select().from(inventoryItems).where(eq(inventoryItems.ownerScope, scope));

      const soonThreshold = Date.now() + 1000 * 60 * 60 * 24 * 7;
      const enriched = items.map((it) => {
        const expMs = Date.parse(it.expiryDate);
        return {
          ...it,
          isLowStock: it.stockQuantity <= it.minStockLevel,
          isExpiringSoon: !Number.isNaN(expMs) && expMs <= soonThreshold,
        };
      });

      res.json({
        items: enriched,
        summary: {
          totalItems: enriched.length,
          lowStockCount: enriched.filter((i) => i.isLowStock).length,
          expiringSoonCount: enriched.filter((i) => i.isExpiringSoon).length,
          totalInventoryValue: Math.round(enriched.reduce((s, i) => s + i.stockQuantity * i.purchasePrice, 0)),
          totalWastageValue: Math.round(enriched.reduce((s, i) => s + i.wastageQuantity * i.purchasePrice, 0)),
        },
      });
    } catch (error) {
      res.status(500).json({ error: 'Failed to load inventory.' });
    }
  });

  router.post('/inventory', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const schema = z.object({
        restaurantId: z.number().int().nullable().optional(),
        ownerScope: z.enum(['restaurant', 'mart']).default('restaurant'),
        ingredientName: z.string().min(2).max(120),
        category: z.string().default('Fresh Produce'),
        stockQuantity: z.number().min(0),
        unit: z.string().default('kg'),
        purchasePrice: z.number().min(0),
        supplierName: z.string().default('Dhaka Fresh Wholesale'),
        expiryDate: z.string().default('2026-12-30'),
        minStockLevel: z.number().min(0).default(5),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Please provide valid inventory fields.' });

      const [created] = await db
        .insert(inventoryItems)
        .values({
          restaurantId: parsed.data.restaurantId ?? null,
          ownerScope: parsed.data.ownerScope,
          ingredientName: parsed.data.ingredientName,
          category: parsed.data.category,
          stockQuantity: parsed.data.stockQuantity,
          unit: parsed.data.unit,
          purchasePrice: parsed.data.purchasePrice,
          supplierName: parsed.data.supplierName,
          expiryDate: parsed.data.expiryDate,
          minStockLevel: parsed.data.minStockLevel,
        })
        .returning();

      res.status(201).json(created);
    } catch (error) {
      res.status(500).json({ error: 'Failed to add inventory item.' });
    }
  });

  router.post('/inventory/:id/movement', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      const schema = z.object({
        movementType: z.enum(['purchase', 'consumption', 'wastage', 'adjustment']),
        quantity: z.number().positive(),
        note: z.string().max(180).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid stock movement.' });

      const [item] = await db.select().from(inventoryItems).where(eq(inventoryItems.id, id)).limit(1);
      if (!item) return res.status(404).json({ error: 'Inventory item not found.' });

      const delta =
        parsed.data.movementType === 'purchase'
          ? parsed.data.quantity
          : parsed.data.movementType === 'adjustment'
          ? parsed.data.quantity - item.stockQuantity
          : -parsed.data.quantity;

      const nextStock = Math.max(0, Math.round((item.stockQuantity + delta) * 100) / 100);
      const nextWastage =
        parsed.data.movementType === 'wastage'
          ? Math.round((item.wastageQuantity + parsed.data.quantity) * 100) / 100
          : item.wastageQuantity;

      const [updated] = await db
        .update(inventoryItems)
        .set({ stockQuantity: nextStock, wastageQuantity: nextWastage, updatedAt: new Date() })
        .where(eq(inventoryItems.id, id))
        .returning();

      await db.insert(inventoryMovements).values({
        inventoryItemId: id,
        movementType: parsed.data.movementType,
        quantityDelta: delta,
        note: parsed.data.note ?? '',
      });

      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: 'Failed to record stock movement.' });
    }
  });

  // ==========================================================================
  // F12: AI RESTAURANT BUSINESS ANALYST & F13: AI REVIEW SENTIMENT ANALYZER
  // ==========================================================================
  router.post('/ai/business-analyst', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      await ensureAll();
      const restaurantId = Number(req.body.restaurantId);
      const [rest] = await db.select().from(restaurants).where(eq(restaurants.id, restaurantId)).limit(1);
      if (!rest) return res.status(404).json({ error: 'Restaurant not found.' });

      const [menu, orderRows, invRows] = await Promise.all([
        db.select().from(foodItems).where(eq(foodItems.restaurantId, restaurantId)),
        db.select().from(orders).where(eq(orders.restaurantId, restaurantId)),
        db.select().from(inventoryItems).where(eq(inventoryItems.restaurantId, restaurantId)),
      ]);
      const orderIds = orderRows.map((o) => o.id);
      const soldRows =
        orderIds.length > 0 ? await db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds)) : [];

      const soldCountByItem = new Map<number, number>();
      for (const s of soldRows) {
        if (s.foodItemId) {
          soldCountByItem.set(s.foodItemId, (soldCountByItem.get(s.foodItemId) ?? 0) + s.quantity);
        }
      }

      const result = await runRestaurantBusinessAnalyst({
        restaurantName: rest.name,
        rating: rest.rating,
        commissionRate: rest.commissionRate,
        menuItems: menu.map((m) => ({
          name: m.name,
          price: m.basePrice,
          isAvailable: m.isAvailable,
          isTrending: m.isTrending,
          unitsSold: soldCountByItem.get(m.id) ?? 0,
        })),
        totalOrders: orderRows.length,
        cancelledOrders: orderRows.filter((o) => o.status === 'cancelled').length,
        totalRevenue: Math.round(orderRows.filter((o) => o.status !== 'cancelled').reduce((s, o) => s + o.subtotal, 0)),
        peakHoursSummary: 'Lunch rush 12:30 PM – 2:30 PM & Dinner rush 7:30 PM – 10:00 PM',
        inventoryAlerts: invRows.map((i) => ({
          ingredientName: i.ingredientName,
          stockQuantity: i.stockQuantity,
          minStockLevel: i.minStockLevel,
          wastageQuantity: i.wastageQuantity,
        })),
      });

      res.json(result);
    } catch (error: any) {
      res.status(502).json({ error: error?.message || 'AI Business Analyst unavailable.' });
    }
  });

  router.post('/ai/review-analyzer', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      await ensureAll();
      const restaurantId = Number(req.body.restaurantId);
      const [rest] = await db.select().from(restaurants).where(eq(restaurants.id, restaurantId)).limit(1);
      if (!rest) return res.status(404).json({ error: 'Restaurant not found.' });

      const revRows = await db
        .select()
        .from(reviews)
        .where(eq(reviews.restaurantId, restaurantId))
        .orderBy(desc(reviews.createdAt))
        .limit(40);

      if (revRows.length === 0) {
        return res.json({
          overallSentiment: 'Neutral',
          sentimentScore: 70,
          summary: 'No customer reviews have been submitted yet for this kitchen.',
          praisedHighlights: [],
          complaintCategories: [],
          improvementActions: ['Encourage verified customers to rate orders after delivery.'],
        });
      }

      const result = await runReviewSentimentAnalyzer({
        restaurantName: rest.name,
        reviews: revRows.map((r) => ({
          rating: r.rating,
          comment: r.comment,
          reviewerName: r.reviewerName,
        })),
      });
      res.json(result);
    } catch (error: any) {
      res.status(502).json({ error: error?.message || 'AI Review Analyzer unavailable.' });
    }
  });

  // ==========================================================================
  // F03 SMART RIDER ASSIGNMENT, F14 SMART MULTI-DELIVERY, F15 RIDER PERFORMANCE
  // ==========================================================================
  router.get('/dispatch/recommendations/:orderId', async (req: Request, res: Response) => {
    try {
      await ensureAll();
      const orderId = Number(req.params.orderId);
      const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
      if (!order) return res.status(404).json({ error: 'Order not found.' });

      const [rest] = await db.select().from(restaurants).where(eq(restaurants.id, order.restaurantId)).limit(1);
      const [allRiders, activeOrders] = await Promise.all([
        db.select().from(riders).where(and(eq(riders.isActive, true), eq(riders.approvalStatus, 'approved'))),
        db
          .select()
          .from(orders)
          .where(inArray(orders.status, ['rider_assigned', 'picked_up', 'on_the_way'])),
      ]);

      const restLat = rest?.lat ?? 23.7925;
      const restLng = rest?.lng ?? 90.4078;

      const ranked = allRiders
        .map((r) => {
          const activeCount = activeOrders.filter((o) => o.riderId === r.id).length;
          const distKm = haversineKm(r.currentLat, r.currentLng, restLat, restLng);
          const hasCapacity = activeCount < r.maxActiveOrders && r.status !== 'offline';
          const distanceScore = Math.max(0, 40 - distKm * 6);
          const availabilityScore = r.status === 'available' ? 25 : hasCapacity ? 14 : 0;
          const perfScore = (r.performanceScore / 100) * 25;
          const vehicleScore = r.vehicleType.toLowerCase().includes('motor') ? 10 : 7;
          const matchScore = Math.round(distanceScore + availabilityScore + perfScore + vehicleScore);

          return {
            rider: r,
            distanceToRestaurantKm: distKm,
            activeOrderCount: activeCount,
            hasCapacity,
            matchScore,
            reason: !hasCapacity
              ? `At capacity (${activeCount}/${r.maxActiveOrders}) or offline`
              : `${distKm} km away · ${r.vehicleType} · Perf ${r.performanceScore}/100 · ${activeCount}/${r.maxActiveOrders} active`,
          };
        })
        .sort((a, b) => Number(b.hasCapacity) - Number(a.hasCapacity) || b.matchScore - a.matchScore);

      res.json({ orderId, restaurantName: rest?.name ?? '', recommendations: ranked });
    } catch (error) {
      res.status(500).json({ error: 'Failed to compute smart rider recommendations.' });
    }
  });

  router.post('/admin/dispatch/assign', requireAdmin('orders'), async (req: AdminRequest, res: Response) => {
    try {
      const schema = z.object({
        orderId: z.number().int(),
        riderId: z.number().int(),
        overrideReason: z.string().max(180).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Provide valid orderId and riderId.' });

      const [updated] = await db
        .update(orders)
        .set({
          riderId: parsed.data.riderId,
          status: 'rider_assigned',
          updatedAt: new Date(),
        })
        .where(eq(orders.id, parsed.data.orderId))
        .returning();
      if (!updated) return res.status(404).json({ error: 'Order not found.' });

      await db
        .update(riders)
        .set({ status: 'assigned', updatedAt: new Date() })
        .where(eq(riders.id, parsed.data.riderId));

      await db.insert(deliveryAssignments).values({
        orderId: parsed.data.orderId,
        riderId: parsed.data.riderId,
        status: 'assigned',
        distanceKm: 2.2,
        riderEarning: 65,
      });

      await db.insert(orderStatusHistory).values({
        orderId: parsed.data.orderId,
        status: 'rider_assigned',
        note: parsed.data.overrideReason
          ? `Smart Dispatch (Admin): ${parsed.data.overrideReason}`
          : 'Assigned via Smart Rider Dispatch Engine',
        actorRole: 'admin',
      });

      await recordAdminAudit({
        req,
        action: 'dispatch:assign_rider',
        entityType: 'order',
        entityId: parsed.data.orderId,
        newValue: { riderId: parsed.data.riderId, overrideReason: parsed.data.overrideReason },
      });

      const [hydrated] = await hydrateOrders([updated]);
      broadcast('order:updated', hydrated);
      res.json(hydrated);
    } catch (error) {
      res.status(500).json({ error: 'Failed to assign rider.' });
    }
  });

  router.post('/dispatch/multi-delivery-eval', async (req: Request, res: Response) => {
    try {
      await ensureAll();
      const riderId = Number(req.body.riderId);
      const orderIds: number[] = Array.isArray(req.body.orderIds) ? req.body.orderIds.map(Number) : [];
      if (!riderId || orderIds.length < 2) {
        return res.status(400).json({ error: 'Select a rider and at least 2 orders to evaluate batching.' });
      }
      const [[rider], selectedOrders] = await Promise.all([
        db.select().from(riders).where(eq(riders.id, riderId)).limit(1),
        db.select().from(orders).where(inArray(orders.id, orderIds)),
      ]);
      if (!rider || selectedOrders.length < 2) {
        return res.status(404).json({ error: 'Rider or selected orders not found.' });
      }
      const restIds = Array.from(new Set(selectedOrders.map((o) => o.restaurantId)));
      const restRows = await db.select().from(restaurants).where(inArray(restaurants.id, restIds));
      const restMap = new Map(restRows.map((r) => [r.id, r]));

      const o1 = selectedOrders[0];
      const o2 = selectedOrders[1];
      const r1 = restMap.get(o1.restaurantId);
      const r2 = restMap.get(o2.restaurantId);

      const pickupGapKm = r1 && r2 ? haversineKm(r1.lat, r1.lng, r2.lat, r2.lng) : 0;
      const dropoffGapKm = haversineKm(o1.deliveryLat, o1.deliveryLng, o2.deliveryLat, o2.deliveryLng);
      const prepDiffMins = Math.abs(o1.estimatedArrivalMins - o2.estimatedArrivalMins);
      const capacityOk = selectedOrders.length <= rider.maxActiveOrders;
      const qualitySafe = pickupGapKm <= 2.5 && dropoffGapKm <= 3.5 && prepDiffMins <= 12 && capacityOk;

      res.json({
        recommended: qualitySafe,
        capacityCheck: `${selectedOrders.length}/${rider.maxActiveOrders} orders (${capacityOk ? 'Within Limit' : 'Exceeds Limit'})`,
        pickupGapKm,
        dropoffGapKm,
        prepDiffMins,
        estimatedDetourMins: Math.round((pickupGapKm + dropoffGapKm) * 3.5),
        foodQualityVerdict: qualitySafe
          ? 'Safe to batch: pickups and drop-offs are aligned along a compact corridor with minimal heat loss.'
          : 'Do NOT batch: route detour or prep time gap risks cold food or SLA delay. Dispatch separate riders.',
      });
    } catch (error) {
      res.status(500).json({ error: 'Failed to evaluate multi-delivery batch.' });
    }
  });

  router.get('/riders/:id/performance', async (req: Request, res: Response) => {
    try {
      await ensureAll();
      const riderId = Number(req.params.id);
      const [allRiders, earningsRows] = await Promise.all([
        db.select().from(riders).orderBy(desc(riders.performanceScore)),
        db.select().from(riderEarnings).where(eq(riderEarnings.riderId, riderId)).orderBy(desc(riderEarnings.createdAt)),
      ]);
      const rider = allRiders.find((r) => r.id === riderId);
      if (!rider) return res.status(404).json({ error: 'Rider not found.' });

      const rank = allRiders.findIndex((r) => r.id === riderId) + 1;
      const totalEarned = earningsRows.reduce((s, e) => s + e.totalAmount, 0);
      const incentiveTier =
        rider.performanceScore >= 95
          ? 'Platinum Fleet Bonus (+৳1,500/week)'
          : rider.performanceScore >= 88
          ? 'Gold Punctuality Bonus (+৳800/week)'
          : 'Standard Fleet Rate';

      res.json({
        rider,
        rank,
        totalRiders: allRiders.length,
        incentiveTier,
        metrics: {
          performanceScore: rider.performanceScore,
          acceptanceRate: rider.acceptanceRate,
          onTimeRate: rider.onTimeRate,
          deliveryAccuracy: rider.deliveryAccuracy,
          cancellationRate: rider.cancellationRate,
          verifiedComplaints: rider.verifiedComplaints,
          rating: rider.rating,
          totalDeliveries: rider.totalDeliveries,
          loggedEarnings: Math.round(totalEarned),
        },
        leaderboard: allRiders.slice(0, 6).map((r, i) => ({
          rank: i + 1,
          id: r.id,
          fullName: r.fullName,
          performanceScore: r.performanceScore,
          onTimeRate: r.onTimeRate,
          rating: r.rating,
          totalDeliveries: r.totalDeliveries,
        })),
      });
    } catch (error) {
      res.status(500).json({ error: 'Failed to load rider performance report.' });
    }
  });

  // ==========================================================================
  // F17: RESTAURANT RANKING SYSTEM (REAL DATABASE METRICS)
  // ==========================================================================
  router.get('/rankings', async (_req: Request, res: Response) => {
    try {
      await ensureAll();
      const [restRows, orderRows, itemRows] = await Promise.all([
        db
          .select()
          .from(restaurants)
          .where(and(eq(restaurants.approvalStatus, 'approved'), eq(restaurants.isVerified, true))),
        db.select().from(orders),
        db.select().from(foodItems),
      ]);

      const enriched = restRows.map((r) => {
        const rOrders = orderRows.filter((o) => o.restaurantId === r.id && o.status !== 'cancelled');
        const rItems = itemRows.filter((i) => i.restaurantId === r.id);
        const avgPrice =
          rItems.length > 0 ? Math.round(rItems.reduce((s, i) => s + i.basePrice, 0) / rItems.length) : 320;
        const valueScore = Math.round((r.rating * 20) - avgPrice / 25 + (r.freeDelivery ? 10 : 0));
        const trendingScore = Math.round(rOrders.length * 14 + r.rating * 12 + (r.isFeatured ? 15 : 0));
        return {
          ...r,
          orderVolume: rOrders.length,
          avgItemPrice: avgPrice,
          valueScore,
          trendingScore,
        };
      });

      res.json({
        topRated: [...enriched].sort((a, b) => b.rating - a.rating || b.reviewCount - a.reviewCount).slice(0, 6),
        mostPopular: [...enriched].sort((a, b) => b.orderVolume - a.orderVolume || b.reviewCount - a.reviewCount).slice(0, 6),
        fastDelivery: [...enriched].sort((a, b) => a.avgPrepTimeMins - b.avgPrepTimeMins).slice(0, 6),
        bestValue: [...enriched].sort((a, b) => b.valueScore - a.valueScore).slice(0, 6),
        trending: [...enriched].sort((a, b) => b.trendingScore - a.trendingScore).slice(0, 6),
      });
    } catch (error) {
      res.status(500).json({ error: 'Failed to compute restaurant rankings.' });
    }
  });

  // ==========================================================================
  // F16 DEMAND HEATMAP, F04 COMMAND CENTER, F22 PROFIT CALCULATOR, F18 FRAUD, CSV
  // ==========================================================================
  router.get('/analytics/heatmap', requireAdmin(), async (req: AdminRequest, res: Response) => {
    try {
      await ensureAll();
      const areaFilter = String(req.query.area || 'All');
      const [zoneRows, orderRows, restRows] = await Promise.all([
        db.select().from(deliveryZones),
        db.select().from(orders),
        db.select().from(restaurants),
      ]);

      const zonesMap = new Map<
        string,
        { area: string; lat: number; lng: number; orderCount: number; gmv: number; activeRestaurants: number }
      >();

      for (const z of zoneRows) {
        zonesMap.set(z.name, {
          area: z.name,
          lat: z.centerLat,
          lng: z.centerLng,
          orderCount: 0,
          gmv: 0,
          activeRestaurants: restRows.filter((r) => r.area.toLowerCase().includes(z.name.split(' ')[0].toLowerCase())).length,
        });
      }

      for (const o of orderRows) {
        const key = o.deliveryArea || 'Gulshan & Banani';
        const existing = zonesMap.get(key) ?? {
          area: key,
          lat: o.deliveryLat,
          lng: o.deliveryLng,
          orderCount: 0,
          gmv: 0,
          activeRestaurants: 1,
        };
        existing.orderCount += 1;
        existing.gmv += Math.round(o.totalAmount);
        zonesMap.set(key, existing);
      }

      const points = Array.from(zonesMap.values())
        .filter((p) => areaFilter === 'All' || p.area === areaFilter)
        .map((p) => ({
          ...p,
          demandLevel: p.orderCount >= 4 ? 'High Demand' : p.orderCount >= 2 ? 'Medium Demand' : 'Steady',
          intensityScore: Math.min(100, 25 + p.orderCount * 18),
        }))
        .sort((a, b) => b.orderCount - a.orderCount);

      res.json({
        privacyNote: 'Aggregated zone-level demand coordinates only — zero individual customer home addresses exposed.',
        points,
      });
    } catch (error) {
      res.status(500).json({ error: 'Failed to load demand heatmap.' });
    }
  });

  router.get('/analytics/command-center', requireAdmin(), async (_req: AdminRequest, res: Response) => {
    try {
      await ensureAll();
      const [orderRows, martRows, rescueRows, cateringRows, eventRows, fraudRows, aiRows, riderRows] = await Promise.all([
        db.select().from(orders).orderBy(desc(orders.createdAt)).limit(25),
        db.select().from(martOrders).orderBy(desc(martOrders.createdAt)).limit(10),
        db.select().from(foodRescueOrders).orderBy(desc(foodRescueOrders.createdAt)).limit(10),
        db.select().from(cateringOrders).orderBy(desc(cateringOrders.createdAt)).limit(10),
        db.select().from(eventBookings).orderBy(desc(eventBookings.createdAt)).limit(10),
        db.select().from(fraudAlerts).orderBy(desc(fraudAlerts.createdAt)).limit(15),
        db.select().from(aiUsageLogs).orderBy(desc(aiUsageLogs.createdAt)).limit(20),
        db.select().from(riders),
      ]);

      const feed = [
        ...orderRows.slice(0, 8).map((o) => ({
          id: `ord-${o.id}`,
          type: 'food_order',
          title: `Order ${o.orderNumber} (${o.status.replace(/_/g, ' ')})`,
          subtitle: `${o.customerName} · ${o.deliveryArea} · ৳${Math.round(o.totalAmount)}`,
          ts: o.createdAt,
        })),
        ...martRows.slice(0, 4).map((m) => ({
          id: `mart-${m.id}`,
          type: 'mart_order',
          title: `Mart ${m.orderNumber} (${m.status})`,
          subtitle: `${m.customerName} · ৳${Math.round(m.totalAmount)}`,
          ts: m.createdAt,
        })),
        ...fraudRows
          .filter((f) => f.status === 'open')
          .slice(0, 3)
          .map((f) => ({
            id: `fraud-${f.id}`,
            type: 'fraud_alert',
            title: `Risk Alert (${f.riskLevel.toUpperCase()} · ${f.riskScore}/100)`,
            subtitle: f.explanation,
            ts: f.createdAt,
          })),
      ].sort((a, b) => new Date(b.ts).getTime() - new Date(a.ts).getTime());

      res.json({
        kpis: {
          activeFoodOrders: orderRows.filter((o) => !['delivered', 'cancelled'].includes(o.status)).length,
          martOrdersCount: martRows.length,
          rescueOrdersCount: rescueRows.length,
          cateringContracts: cateringRows.length,
          eventBookingsCount: eventRows.length,
          openFraudAlerts: fraudRows.filter((f) => f.status === 'open').length,
          onlineRiders: riderRows.filter((r) => r.status !== 'offline' && r.isActive).length,
          aiCallsLogged: aiRows.length,
        },
        activityFeed: feed,
        aiUsageLogs: aiRows,
      });
    } catch (error) {
      res.status(500).json({ error: 'Failed to load command center.' });
    }
  });

  router.get('/analytics/profit', requireAdmin('finance'), async (_req: AdminRequest, res: Response) => {
    try {
      await ensureAll();
      const [orderRows, restRows, refundRows, expenseRows, martRows, cateringRows, eventRows, rescueRows] =
        await Promise.all([
          db.select().from(orders),
          db.select().from(restaurants),
          db.select().from(refunds),
          db.select().from(platformExpenses).orderBy(desc(platformExpenses.createdAt)),
          db.select().from(martOrders),
          db.select().from(cateringOrders),
          db.select().from(eventBookings),
          db.select().from(foodRescueOrders),
        ]);

      const restCommissionMap = new Map(restRows.map((r) => [r.id, r.commissionRate]));
      const validFoodOrders = orderRows.filter((o) => o.status !== 'cancelled');

      const foodGmv = validFoodOrders.reduce((s, o) => s + o.totalAmount, 0);
      const foodCommission = validFoodOrders.reduce((s, o) => {
        if (o.commissionAmount && Number(o.commissionAmount) > 0) return s + Number(o.commissionAmount);
        return s + o.subtotal * (restCommissionMap.get(o.restaurantId) ?? 0.18);
      }, 0);
      const deliveryFeeRevenue = validFoodOrders.reduce((s, o) => s + o.deliveryFee, 0);
      const serviceFeeRevenue = validFoodOrders.reduce((s, o) => s + o.serviceFee, 0);
      const platformDiscounts = validFoodOrders.reduce((s, o) => s + (o.platformDiscountFunded || 0), 0);
      const gatewayFees = validFoodOrders.reduce((s, o) => s + (o.gatewayFeeAmount || 0), 0);
      const riderCosts = validFoodOrders.reduce((s, o) => s + (o.riderCostAmount || 0), 0);

      // Only PLATFORM-FUNDED refunds reduce platform profit (restaurant-funded refunds are deducted from restaurant settlement)
      const platformFundedRefunds = refundRows
        .filter((r) => r.status === 'approved' || r.status === 'processed')
        .reduce((s, r) => {
          const pAmt = Number(r.platformFundedAmount ?? 0);
          return s + (pAmt > 0 || r.fundingSource === 'restaurant' ? pAmt : r.amount);
        }, 0);
      const operatingExpenses = expenseRows.reduce((s, e) => s + e.amount, 0);

      const martGmv = martRows.filter((m) => m.status !== 'cancelled').reduce((s, m) => s + m.totalAmount, 0);
      const cateringGmv = cateringRows.reduce((s, c) => s + c.totalAmount, 0);
      const eventGmv = eventRows.reduce((s, e) => s + (e.depositAmount || 0), 0);
      const rescueGmv = rescueRows.reduce((s, r) => s + r.totalAmount, 0);

      const profit = calculatePlatformProfitability({
        grossMerchandiseValue: foodGmv + martGmv + cateringGmv + eventGmv + rescueGmv,
        commissionRevenue: foodCommission,
        deliveryFeeRevenue,
        serviceFeeRevenue,
        martCommissionRevenue: martGmv * 0.14,
        cateringCommissionRevenue: cateringGmv * 0.12,
        eventCommissionRevenue: eventGmv * 0.1,
        rescueCommissionRevenue: rescueGmv * 0.08,
        riderPayoutsCost: riderCosts,
        platformFundedDiscounts: platformDiscounts,
        paymentGatewayFees: gatewayFees,
        platformFundedRefunds,
        operatingExpenses,
      });

      res.json({
        summary: {
          totalGmv: profit.grossMerchandiseValue,
          grossPlatformRevenue: profit.totalPlatformRevenue,
          foodCommission: profit.commissionRevenue,
          deliveryFeeRevenue: profit.deliveryFeeRevenue,
          serviceFeeRevenue: profit.serviceFeeRevenue,
          deliveryAndServiceFees: Math.round((profit.deliveryFeeRevenue + profit.serviceFeeRevenue) * 100) / 100,
          platformDiscounts: profit.platformFundedDiscounts,
          gatewayFees: profit.paymentGatewayFees,
          riderCosts: profit.riderPayoutsCost,
          totalRefunds: profit.platformFundedRefunds,
          totalDirectCosts: profit.totalDirectCosts,
          platformContributionProfit: profit.platformContributionProfit,
          operatingExpenses: profit.operatingExpenses,
          netPlatformContribution: profit.netOperatingProfit,
          netOperatingProfit: profit.netOperatingProfit,
          contributionMarginPercent: profit.contributionMarginPercent,
          marginPercent: profit.operatingMarginPercent,
        },
        segments: [
          { name: 'Food Delivery', gmv: Math.round(foodGmv * 100) / 100, orders: validFoodOrders.length },
          { name: 'Food Express Mart', gmv: Math.round(martGmv * 100) / 100, orders: martRows.length },
          { name: 'Office Catering', gmv: Math.round(cateringGmv * 100) / 100, orders: cateringRows.length },
          { name: 'Event Bookings (Deposits)', gmv: Math.round(eventGmv * 100) / 100, orders: eventRows.length },
          { name: 'Food Rescue', gmv: Math.round(rescueGmv * 100) / 100, orders: rescueRows.length },
        ],
        expenses: expenseRows,
      });
    } catch (error) {
      res.status(500).json({ error: 'Failed to calculate profit breakdown.' });
    }
  });

  router.post('/analytics/expenses', requireAdmin('finance'), async (req: AdminRequest, res: Response) => {
    try {
      const schema = z.object({
        category: z.string().min(2).max(60),
        description: z.string().min(3).max(200),
        amount: z.number().positive(),
        periodDate: z.string().default(new Date().toISOString().slice(0, 10)),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid expense payload.' });

      const [created] = await db.insert(platformExpenses).values(parsed.data).returning();
      await recordAdminAudit({
        req,
        action: 'finance:add_expense',
        entityType: 'platform_expense',
        entityId: created.id,
        newValue: parsed.data,
      });
      res.status(201).json(created);
    } catch (error) {
      res.status(500).json({ error: 'Failed to add platform expense.' });
    }
  });

  router.get('/admin/fraud-alerts', requireAdmin(), async (_req: AdminRequest, res: Response) => {
    try {
      await ensureAll();
      const rows = await db.select().from(fraudAlerts).orderBy(desc(fraudAlerts.createdAt)).limit(40);
      res.json(rows);
    } catch (error) {
      res.status(500).json({ error: 'Failed to load fraud alerts.' });
    }
  });

  router.patch('/admin/fraud-alerts/:id', requireAdmin(), async (req: AdminRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      const schema = z.object({
        status: z.enum(['open', 'investigating', 'resolved', 'dismissed']),
        adminNote: z.string().max(300).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid fraud alert review update.' });

      const [updated] = await db
        .update(fraudAlerts)
        .set({ status: parsed.data.status, adminNote: parsed.data.adminNote ?? '' })
        .where(eq(fraudAlerts.id, id))
        .returning();
      if (!updated) return res.status(404).json({ error: 'Fraud alert not found.' });

      await recordAdminAudit({
        req,
        action: 'fraud:review_alert',
        entityType: 'fraud_alert',
        entityId: id,
        newValue: parsed.data,
      });
      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: 'Failed to update fraud alert.' });
    }
  });

  router.get('/admin/reports/:type/csv', requireAdmin(), async (req: AdminRequest, res: Response) => {
    try {
      await ensureAll();
      const type = req.params.type;
      let csv = '';
      if (type === 'orders') {
        const rows = await db.select().from(orders).orderBy(desc(orders.createdAt));
        csv = toCsv(
          ['OrderNumber', 'Customer', 'Area', 'Status', 'KitchenStage', 'Payment', 'Subtotal', 'DeliveryFee', 'Discount', 'Total', 'CreatedAt'],
          rows.map((r) => [
            r.orderNumber,
            r.customerName,
            r.deliveryArea,
            r.status,
            r.kitchenStage,
            `${r.paymentMethod}/${r.paymentStatus}`,
            r.subtotal,
            r.deliveryFee,
            r.discountAmount,
            r.totalAmount,
            r.createdAt.toISOString(),
          ])
        );
      } else if (type === 'restaurants') {
        const rows = await db.select().from(restaurants);
        csv = toCsv(
          ['ID', 'Name', 'Area', 'Rating', 'Reviews', 'CommissionRate', 'DeliveryFee', 'Status'],
          rows.map((r) => [r.id, r.name, r.area, r.rating, r.reviewCount, r.commissionRate, r.deliveryFee, r.approvalStatus])
        );
      } else if (type === 'riders') {
        const rows = await db.select().from(riders);
        csv = toCsv(
          ['ID', 'Name', 'Phone', 'Vehicle', 'Deliveries', 'Rating', 'PerformanceScore', 'OnTimeRate', 'Status'],
          rows.map((r) => [
            r.id,
            r.fullName,
            r.phone,
            r.vehicleType,
            r.totalDeliveries,
            r.rating,
            r.performanceScore,
            r.onTimeRate,
            r.status,
          ])
        );
      } else if (type === 'mart') {
        const rows = await db.select().from(martOrders).orderBy(desc(martOrders.createdAt));
        csv = toCsv(
          ['OrderNumber', 'Customer', 'Area', 'Slot', 'Status', 'Total', 'CreatedAt'],
          rows.map((r) => [r.orderNumber, r.customerName, r.deliveryArea, r.scheduledSlot, r.status, r.totalAmount, r.createdAt.toISOString()])
        );
      } else if (type === 'expenses') {
        const rows = await db.select().from(platformExpenses).orderBy(desc(platformExpenses.createdAt));
        csv = toCsv(
          ['ID', 'Category', 'Description', 'Amount', 'PeriodDate'],
          rows.map((r) => [r.id, r.category, r.description, r.amount, r.periodDate])
        );
      } else {
        return res.status(400).json({ error: 'Unsupported report type.' });
      }

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="food-express-${type}-report.csv"`);
      res.send(csv);
    } catch (error) {
      res.status(500).json({ error: 'Failed to export CSV report.' });
    }
  });

  // ==========================================================================
  // F19: FOOD EXPRESS MART (GROCERY MARKETPLACE + VENDOR PORTAL)
  // ==========================================================================
  router.get('/mart/products', async (req: Request, res: Response) => {
    try {
      await ensureAll();
      const category = req.query.category ? String(req.query.category) : '';
      const rows = await db.select().from(martProducts).orderBy(desc(martProducts.createdAt));
      const filtered =
        category && category !== 'All'
          ? rows.filter((p) => p.category.toLowerCase() === category.toLowerCase())
          : rows;
      res.json(filtered);
    } catch (error) {
      res.status(500).json({ error: 'Failed to load Food Express Mart products.' });
    }
  });

  router.post('/mart/products', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const schema = z.object({
        vendorName: z.string().min(2).max(100).default('Food Express Mart Gulshan'),
        category: z.string().min(2).max(60),
        name: z.string().min(2).max(140),
        description: z.string().min(4).max(300),
        price: z.number().positive(),
        discountPercent: z.number().min(0).max(70).default(0),
        unit: z.string().default('1 kg'),
        stockQuantity: z.number().int().min(0).default(30),
        imageUrl: z.string().default('/src/assets/images/dish_healthy_bowl_1795293018900.jpg'),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Please complete all Mart product fields.' });

      const [created] = await db
        .insert(martProducts)
        .values({
          ...parsed.data,
          variationsJson: [{ label: parsed.data.unit, price: parsed.data.price }],
          isAvailable: parsed.data.stockQuantity > 0,
        })
        .returning();
      res.status(201).json(created);
    } catch (error) {
      res.status(500).json({ error: 'Failed to create Mart product.' });
    }
  });

  router.patch('/mart/products/:id', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      const schema = z.object({
        price: z.number().positive().optional(),
        discountPercent: z.number().min(0).max(70).optional(),
        stockQuantity: z.number().int().min(0).optional(),
        isAvailable: z.boolean().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid Mart product update.' });

      const [updated] = await db.update(martProducts).set(parsed.data).where(eq(martProducts.id, id)).returning();
      if (!updated) return res.status(404).json({ error: 'Mart product not found.' });
      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: 'Failed to update Mart product.' });
    }
  });

  router.get('/mart/orders', optionalAuth, async (_req: AuthRequest, res: Response) => {
    try {
      await ensureAll();
      const rows = await db.select().from(martOrders).orderBy(desc(martOrders.createdAt)).limit(40);
      res.json(rows);
    } catch (error) {
      res.status(500).json({ error: 'Failed to load Mart orders.' });
    }
  });

  router.post('/mart/orders', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const schema = z.object({
        deliveryAddress: z.string().min(4).max(250),
        deliveryArea: z.string().default('Gulshan & Banani'),
        scheduledSlot: z.string().default('Express 30–45 min'),
        paymentMethod: z.enum(['cod', 'bkash', 'nagad', 'card', 'wallet']).default('cod'),
        items: z
          .array(
            z.object({
              productId: z.number().int(),
              variation: z.string().default('Standard'),
              quantity: z.number().int().min(1).max(30),
            })
          )
          .min(1),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Please complete your Mart checkout details.' });

      const prodIds = parsed.data.items.map((i) => i.productId);
      const dbProds = await db.select().from(martProducts).where(inArray(martProducts.id, prodIds));
      const prodMap = new Map(dbProds.map((p) => [p.id, p]));

      const computedItems: { productId: number; name: string; variation: string; price: number; quantity: number }[] = [];
      let subtotal = 0;
      for (const reqItem of parsed.data.items) {
        const prod = prodMap.get(reqItem.productId);
        if (!prod || !prod.isAvailable || prod.stockQuantity < reqItem.quantity) {
          return res.status(400).json({ error: `${prod?.name ?? 'Product'} does not have enough stock.` });
        }
        const matchedVar = prod.variationsJson?.find((v) => v.label === reqItem.variation);
        const rawPrice = matchedVar?.price ?? prod.price;
        const unitPrice = Math.round(rawPrice * (1 - prod.discountPercent / 100));
        subtotal += unitPrice * reqItem.quantity;
        computedItems.push({
          productId: prod.id,
          name: prod.name,
          variation: reqItem.variation,
          price: unitPrice,
          quantity: reqItem.quantity,
        });
      }

      const deliveryFee = subtotal >= 1000 ? 0 : 40;
      const totalAmount = subtotal + deliveryFee;
      const orderNumber = `FE-MRT-${Math.floor(1000 + Math.random() * 8999)}`;

      const [created] = await db
        .insert(martOrders)
        .values({
          orderNumber,
          customerId: req.dbUser!.id,
          customerName: req.dbUser!.fullName,
          itemsJson: computedItems,
          deliveryAddress: parsed.data.deliveryAddress,
          deliveryArea: parsed.data.deliveryArea,
          scheduledSlot: parsed.data.scheduledSlot,
          paymentMethod: parsed.data.paymentMethod,
          subtotal,
          deliveryFee,
          totalAmount,
          status: 'placed',
        })
        .returning();

      for (const item of computedItems) {
        await db
          .update(martProducts)
          .set({ stockQuantity: sql`GREATEST(0, ${martProducts.stockQuantity} - ${item.quantity})` })
          .where(eq(martProducts.id, item.productId));
      }

      broadcast('mart:order_created', created);
      await createAdminNotification(broadcast, {
        category: 'new_order',
        title: `New Mart Order ${orderNumber} — ৳${totalAmount}`,
        body: `${req.dbUser!.fullName} ordered ${computedItems.length} Mart item(s) → ${parsed.data.deliveryAddress}`,
        orderNumber,
        entityType: 'mart_order',
        entityId: created.id,
        payload: {
          martOrderId: created.id,
          orderNumber,
          customerName: req.dbUser!.fullName,
          deliveryAddress: parsed.data.deliveryAddress,
          deliveryArea: parsed.data.deliveryArea,
          itemsSummary: computedItems.map((i) => `${i.quantity}x ${i.name}`).join(', '),
          totalAmount,
          paymentMethod: parsed.data.paymentMethod,
        },
      });
      res.status(201).json(created);
    } catch (error) {
      res.status(500).json({ error: 'Unable to place Mart order.' });
    }
  });

  router.patch('/mart/orders/:id/status', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      const status = String(req.body.status || '');
      if (!['placed', 'packing', 'out_for_delivery', 'delivered', 'cancelled'].includes(status)) {
        return res.status(400).json({ error: 'Invalid Mart order status.' });
      }
      const [updated] = await db.update(martOrders).set({ status }).where(eq(martOrders.id, id)).returning();
      if (!updated) return res.status(404).json({ error: 'Mart order not found.' });
      broadcast('mart:order_updated', updated);
      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: 'Failed to update Mart order status.' });
    }
  });

  // ==========================================================================
  // F20: OFFICE CATERING PLATFORM
  // ==========================================================================
  router.get('/catering', async (_req: Request, res: Response) => {
    try {
      await ensureAll();
      const [accounts, ordersList] = await Promise.all([
        db.select().from(corporateAccounts).orderBy(desc(corporateAccounts.createdAt)),
        db.select().from(cateringOrders).orderBy(desc(cateringOrders.createdAt)),
      ]);
      res.json({ corporateAccounts: accounts, cateringOrders: ordersList });
    } catch (error) {
      res.status(500).json({ error: 'Failed to load office catering data.' });
    }
  });

  router.post('/catering/corporate', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const schema = z.object({
        companyName: z.string().min(2).max(120),
        contactName: z.string().min(2).max(80),
        contactEmail: z.string().email(),
        contactPhone: z.string().min(6).max(30),
        billingType: z.enum(['prepaid', 'monthly_invoice']).default('monthly_invoice'),
        monthlyBudget: z.number().min(5000).default(150000),
        departments: z.array(z.string()).default(['Engineering', 'Operations']),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Please complete corporate account details.' });

      const [created] = await db
        .insert(corporateAccounts)
        .values({
          companyName: parsed.data.companyName,
          contactName: parsed.data.contactName,
          contactEmail: parsed.data.contactEmail,
          contactPhone: parsed.data.contactPhone,
          billingType: parsed.data.billingType,
          monthlyBudget: parsed.data.monthlyBudget,
          departmentsJson: parsed.data.departments,
          status: 'approved',
        })
        .returning();
      res.status(201).json(created);
    } catch (error) {
      res.status(500).json({ error: 'Failed to register corporate account.' });
    }
  });

  router.post('/catering/orders', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const schema = z.object({
        corporateAccountId: z.number().int().nullable().optional(),
        companyName: z.string().min(2).max(120),
        restaurantId: z.number().int(),
        department: z.string().default('All Staff'),
        headcount: z.number().int().min(5).max(2000),
        mealPlan: z.string().min(3).max(200),
        recurringSchedule: z.string().default('Sun–Thu Lunch (1:00 PM)'),
        budgetPerHead: z.number().min(100).max(5000),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Please complete all catering schedule fields.' });

      const [rest] = await db.select().from(restaurants).where(eq(restaurants.id, parsed.data.restaurantId)).limit(1);
      const totalAmount = Math.round(parsed.data.headcount * parsed.data.budgetPerHead);
      const invoiceNumber = `FE-CORP-2026-${Math.floor(100 + Math.random() * 899)}`;

      const [created] = await db
        .insert(cateringOrders)
        .values({
          corporateAccountId: parsed.data.corporateAccountId ?? null,
          companyName: parsed.data.companyName,
          restaurantId: parsed.data.restaurantId,
          restaurantName: rest?.name ?? 'Partner Kitchen',
          department: parsed.data.department,
          headcount: parsed.data.headcount,
          mealPlan: parsed.data.mealPlan,
          recurringSchedule: parsed.data.recurringSchedule,
          budgetPerHead: parsed.data.budgetPerHead,
          totalAmount,
          status: 'scheduled',
          invoiceNumber,
          paymentStatus: 'invoiced',
        })
        .returning();
      res.status(201).json(created);
    } catch (error) {
      res.status(500).json({ error: 'Failed to schedule catering order.' });
    }
  });

  // ==========================================================================
  // F21: EVENT FOOD BOOKING
  // ==========================================================================
  router.get('/events', async (_req: Request, res: Response) => {
    try {
      await ensureAll();
      const rows = await db.select().from(eventBookings).orderBy(desc(eventBookings.createdAt));
      res.json(rows);
    } catch (error) {
      res.status(500).json({ error: 'Failed to load event bookings.' });
    }
  });

  router.post('/events', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const schema = z.object({
        customerName: z.string().min(2).max(100),
        contactPhone: z.string().min(6).max(30),
        eventType: z.string().min(2).max(60),
        eventDate: z.string().min(4).max(30),
        eventTime: z.string().min(2).max(30),
        location: z.string().min(4).max(200),
        guestCount: z.number().int().min(10).max(5000),
        foodPreferences: z.string().min(4).max(400),
        budget: z.number().min(2000),
        requirements: z.string().max(400).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Please complete all event booking fields.' });

      const bookingNumber = `FE-EVT-2026-${Math.floor(100 + Math.random() * 899)}`;
      const [created] = await db
        .insert(eventBookings)
        .values({
          bookingNumber,
          customerId: req.dbUser!.id,
          ...parsed.data,
          requirements: parsed.data.requirements ?? '',
          status: 'requested',
        })
        .returning();
      res.status(201).json(created);
    } catch (error) {
      res.status(500).json({ error: 'Failed to create event booking.' });
    }
  });

  router.post('/events/:id/quotes', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      const schema = z.object({
        providerName: z.string().min(2).max(120),
        pricePerGuest: z.number().min(100),
        menuSummary: z.string().min(5).max(400),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Please enter valid quotation details.' });

      const [evt] = await db.select().from(eventBookings).where(eq(eventBookings.id, id)).limit(1);
      if (!evt) return res.status(404).json({ error: 'Event booking not found.' });

      const nextQuotes = [
        ...(evt.quotationsJson ?? []),
        {
          providerName: parsed.data.providerName,
          pricePerGuest: parsed.data.pricePerGuest,
          totalPrice: Math.round(parsed.data.pricePerGuest * evt.guestCount),
          menuSummary: parsed.data.menuSummary,
          createdAt: new Date().toISOString(),
        },
      ];
      const [updated] = await db
        .update(eventBookings)
        .set({ quotationsJson: nextQuotes, status: 'quoted' })
        .where(eq(eventBookings.id, id))
        .returning();
      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: 'Failed to submit quotation.' });
    }
  });

  router.post('/events/:id/confirm', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      const quoteIndex = Number(req.body.quoteIndex ?? 0);
      const [evt] = await db.select().from(eventBookings).where(eq(eventBookings.id, id)).limit(1);
      if (!evt) return res.status(404).json({ error: 'Event booking not found.' });
      const quote = evt.quotationsJson?.[quoteIndex];
      if (!quote) return res.status(400).json({ error: 'Selected quotation not found.' });

      const depositAmount = Math.round(quote.totalPrice * 0.25);
      const [updated] = await db
        .update(eventBookings)
        .set({
          selectedQuoteIndex: quoteIndex,
          depositAmount,
          paymentStatus: 'deposit_paid',
          status: 'confirmed',
        })
        .where(eq(eventBookings.id, id))
        .returning();
      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: 'Failed to confirm event booking.' });
    }
  });

  // ==========================================================================
  // F23: FOOD RESCUE / SURPLUS DISCOUNTED FOOD
  // ==========================================================================
  router.get('/rescue/listings', async (req: Request, res: Response) => {
    try {
      await ensureAll();
      const includeExpired = req.query.includeExpired === 'true';
      const now = new Date();
      const rows = includeExpired
        ? await db.select().from(foodRescueListings).orderBy(desc(foodRescueListings.createdAt))
        : await db
            .select()
            .from(foodRescueListings)
            .where(
              and(
                eq(foodRescueListings.isActive, true),
                eq(foodRescueListings.safetyChecked, true),
                gt(foodRescueListings.expiresAt, now),
                gt(foodRescueListings.availableQuantity, 0)
              )
            )
            .orderBy(foodRescueListings.expiresAt);
      res.json(rows);
    } catch (error) {
      res.status(500).json({ error: 'Failed to load Food Rescue listings.' });
    }
  });

  router.post('/rescue/listings', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const schema = z.object({
        restaurantId: z.number().int(),
        title: z.string().min(3).max(120),
        description: z.string().min(4).max(300),
        originalPrice: z.number().positive(),
        discountedPrice: z.number().positive(),
        availableQuantity: z.number().int().min(1).max(100),
        fulfillmentType: z.enum(['pickup', 'delivery', 'both']).default('both'),
        allergens: z.string().min(2).max(200),
        expiresInHours: z.number().min(1).max(12).default(4),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Please complete all Food Rescue fields.' });
      if (parsed.data.discountedPrice >= parsed.data.originalPrice) {
        return res.status(400).json({ error: 'Discounted rescue price must be lower than original price.' });
      }

      const [rest] = await db.select().from(restaurants).where(eq(restaurants.id, parsed.data.restaurantId)).limit(1);
      if (!rest) return res.status(404).json({ error: 'Restaurant not found.' });

      const [created] = await db
        .insert(foodRescueListings)
        .values({
          restaurantId: rest.id,
          restaurantName: rest.name,
          title: parsed.data.title,
          description: parsed.data.description,
          imageUrl: rest.coverImageUrl,
          originalPrice: parsed.data.originalPrice,
          discountedPrice: parsed.data.discountedPrice,
          availableQuantity: parsed.data.availableQuantity,
          fulfillmentType: parsed.data.fulfillmentType,
          allergens: parsed.data.allergens,
          safetyChecked: true,
          expiresAt: new Date(Date.now() + parsed.data.expiresInHours * 3600 * 1000),
          isActive: true,
        })
        .returning();
      res.status(201).json(created);
    } catch (error) {
      res.status(500).json({ error: 'Failed to publish Food Rescue listing.' });
    }
  });

  router.post('/rescue/orders', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const schema = z.object({
        listingId: z.number().int(),
        quantity: z.number().int().min(1).max(10).default(1),
        fulfillmentType: z.enum(['pickup', 'delivery']).default('pickup'),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid rescue order request.' });

      const [listing] = await db
        .select()
        .from(foodRescueListings)
        .where(eq(foodRescueListings.id, parsed.data.listingId))
        .limit(1);
      if (!listing || !listing.isActive || listing.expiresAt <= new Date()) {
        return res.status(400).json({ error: 'This surplus Food Rescue offer has expired.' });
      }
      if (listing.availableQuantity < parsed.data.quantity) {
        return res.status(400).json({ error: `Only ${listing.availableQuantity} pack(s) left.` });
      }

      const totalAmount =
        listing.discountedPrice * parsed.data.quantity + (parsed.data.fulfillmentType === 'delivery' ? 35 : 0);
      const orderNumber = `FE-RSC-${Math.floor(1000 + Math.random() * 8999)}`;

      const [order] = await db
        .insert(foodRescueOrders)
        .values({
          orderNumber,
          listingId: listing.id,
          customerId: req.dbUser!.id,
          customerName: req.dbUser!.fullName,
          quantity: parsed.data.quantity,
          fulfillmentType: parsed.data.fulfillmentType,
          totalAmount,
          status: 'confirmed',
        })
        .returning();

      const nextQty = listing.availableQuantity - parsed.data.quantity;
      await db
        .update(foodRescueListings)
        .set({ availableQuantity: nextQty, isActive: nextQty > 0 })
        .where(eq(foodRescueListings.id, listing.id));

      res.status(201).json(order);
    } catch (error) {
      res.status(500).json({ error: 'Failed to reserve Food Rescue pack.' });
    }
  });

  return router;
}
