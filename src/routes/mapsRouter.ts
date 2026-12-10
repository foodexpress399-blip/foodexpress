import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  deliveryPricingRules,
  locationRecords,
  restaurants,
  routeCalculations,
} from '../db/schema.ts';
import { ensureSeeded } from '../db/seed.ts';
import {
  computeDrivingRoute,
  fetchPlacePhoto,
  forwardGeocode,
  getPlaceDetails,
  MapsApiError,
  reverseGeocode,
  searchNearbyRestaurants,
  searchTextRestaurants,
} from '../lib/googleMaps.ts';
import { calculateRoadDeliveryFee, DeliveryPricingRuleInput } from '../lib/financialEngine.ts';
import { AuthRequest, optionalAuth } from '../middleware/auth.ts';

export function formatPricingRuleDto(r: typeof deliveryPricingRules.$inferSelect) {
  return {
    id: r.id,
    zoneId: r.zoneId,
    ruleName: r.name,
    baseFee: r.baseDeliveryFee,
    includedDistanceKm: 2,
    perKmRate: r.perKmRate,
    minDeliveryFee: r.minDeliveryFee,
    maxDeliveryFee: r.maxDeliveryFee,
    zoneSurcharge: r.zoneSurcharge,
    freeDeliveryThreshold: r.freeDeliveryThreshold,
    maxDeliveryRadiusKm: 12,
    riderBasePay: r.riderBasePay,
    riderPerKmPay: r.riderPerKmRate,
    isDefault: r.zoneId === null,
    isActive: r.isActive,
    updatedAt: r.updatedAt,
  };
}

export async function getActiveDeliveryPricingRule(): Promise<DeliveryPricingRuleInput & { id?: number; riderBasePay: number; riderPerKmPay: number }> {
  await ensureSeeded();
  const rows = await db
    .select()
    .from(deliveryPricingRules)
    .where(eq(deliveryPricingRules.isActive, true))
    .orderBy(desc(deliveryPricingRules.id))
    .limit(1);

  const r = rows[0];
  if (!r) {
    return {
      baseFee: 40,
      includedDistanceKm: 2,
      perKmRate: 12,
      minDeliveryFee: 30,
      maxDeliveryFee: 250,
      zoneSurcharge: 0,
      freeDeliveryThreshold: 1500,
      maxDeliveryRadiusKm: 12,
      riderBasePay: 45,
      riderPerKmPay: 8,
    };
  }
  return {
    id: r.id,
    baseFee: Number(r.baseDeliveryFee),
    includedDistanceKm: 2,
    perKmRate: Number(r.perKmRate),
    minDeliveryFee: Number(r.minDeliveryFee),
    maxDeliveryFee: Number(r.maxDeliveryFee),
    zoneSurcharge: Number(r.zoneSurcharge),
    freeDeliveryThreshold: Number(r.freeDeliveryThreshold),
    maxDeliveryRadiusKm: 12,
    riderBasePay: Number(r.riderBasePay),
    riderPerKmPay: Number(r.riderPerKmRate),
  };
}

function handleMapsError(res: Response, error: unknown, fallbackMsg: string) {
  if (error instanceof MapsApiError) {
    return res.status(error.status).json({
      error: error.message,
      code: error.code,
      source: 'google_maps_platform',
    });
  }
  console.error('Google Maps route error:', error);
  return res.status(502).json({
    error: error instanceof Error ? error.message : fallbackMsg,
    code: 'MAPS_PROXY_ERROR',
  });
}

export function createMapsRouter() {
  const router = Router();

  // ==========================================================================
  // 1. REAL RESTAURANT DISCOVERY (GOOGLE PLACES API NEW)
  // ==========================================================================
  router.get('/places/nearby', async (req: Request, res: Response) => {
    try {
      const lat = Number(req.query.lat);
      const lng = Number(req.query.lng);
      const radiusMeters = req.query.radius ? Number(req.query.radius) : 4000;
      const typeParam = typeof req.query.types === 'string' ? req.query.types : '';

      if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        return res.status(400).json({
          error: 'Valid GPS coordinates (lat, lng) are required to discover nearby restaurants.',
          code: 'INVALID_COORDINATES',
        });
      }

      const includedTypes = typeParam
        ? typeParam
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean)
        : ['restaurant', 'cafe', 'bakery', 'meal_takeaway'];

      const [places, existingPartners] = await Promise.all([
        searchNearbyRestaurants({ lat, lng, radiusMeters, includedTypes }),
        db
          .select({ id: restaurants.id, googlePlaceId: restaurants.googlePlaceId, partnershipStatus: restaurants.partnershipStatus })
          .from(restaurants),
      ]);

      const partnerByPlaceId = new Map(
        existingPartners
          .filter((p) => p.googlePlaceId)
          .map((p) => [p.googlePlaceId!, { id: p.id, partnershipStatus: p.partnershipStatus }])
      );

      res.json({
        source: 'google_places',
        coordinates: { lat, lng },
        radiusMeters,
        places: places.map((p) => {
          const linked = partnerByPlaceId.get(p.googlePlaceId);
          return {
            ...p,
            linkedPartnerRestaurantId: linked?.id ?? null,
            partnershipStatus: linked?.partnershipStatus ?? 'discovered',
          };
        }),
      });
    } catch (error) {
      handleMapsError(res, error, 'Unable to discover nearby restaurants via Google Places API.');
    }
  });

  router.get('/places/search', async (req: Request, res: Response) => {
    try {
      const q = String(req.query.q || '').trim();
      const lat = req.query.lat !== undefined ? Number(req.query.lat) : undefined;
      const lng = req.query.lng !== undefined ? Number(req.query.lng) : undefined;
      const radiusMeters = req.query.radius ? Number(req.query.radius) : 6000;

      if (q.length < 2) {
        return res.status(400).json({ error: 'Enter at least 2 characters to search real restaurants.' });
      }

      const [places, existingPartners] = await Promise.all([
        searchTextRestaurants({
          textQuery: q,
          lat: Number.isFinite(lat) ? lat : undefined,
          lng: Number.isFinite(lng) ? lng : undefined,
          radiusMeters,
        }),
        db
          .select({ id: restaurants.id, googlePlaceId: restaurants.googlePlaceId, partnershipStatus: restaurants.partnershipStatus })
          .from(restaurants),
      ]);

      const partnerByPlaceId = new Map(
        existingPartners
          .filter((p) => p.googlePlaceId)
          .map((p) => [p.googlePlaceId!, { id: p.id, partnershipStatus: p.partnershipStatus }])
      );

      res.json({
        source: 'google_places',
        query: q,
        places: places.map((p) => {
          const linked = partnerByPlaceId.get(p.googlePlaceId);
          return {
            ...p,
            linkedPartnerRestaurantId: linked?.id ?? null,
            partnershipStatus: linked?.partnershipStatus ?? 'discovered',
          };
        }),
      });
    } catch (error) {
      handleMapsError(res, error, 'Unable to search restaurants via Google Places API.');
    }
  });

  router.get('/places/details/:placeId', async (req: Request, res: Response) => {
    try {
      const place = await getPlaceDetails(req.params.placeId);
      res.json({ source: 'google_places', place });
    } catch (error) {
      handleMapsError(res, error, 'Unable to load place details from Google Places API.');
    }
  });

  router.get('/places/photo', async (req: Request, res: Response) => {
    try {
      const name = String(req.query.name || '').trim();
      const maxWidthPx = Number(req.query.maxWidthPx || 800);
      const { buffer, contentType } = await fetchPlacePhoto(name, maxWidthPx);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(buffer);
    } catch (error) {
      handleMapsError(res, error, 'Unable to load Google Place photo.');
    }
  });

  // ==========================================================================
  // 2. REAL GEOCODING (GPS REVERSE GEOCODE + MANUAL ADDRESS SEARCH)
  // ==========================================================================
  router.get('/geocode/reverse', optionalAuth, async (req: AuthRequest, res: Response) => {
    try {
      const lat = Number(req.query.lat);
      const lng = Number(req.query.lng);
      const source = String(req.query.source || 'browser_gps');
      const accuracyMeters = req.query.accuracy ? Number(req.query.accuracy) : null;

      if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        return res.status(400).json({ error: 'Valid latitude and longitude are required.' });
      }

      const geo = await reverseGeocode(lat, lng);

      // Persist verified location record
      await db.insert(locationRecords).values({
        userId: req.dbUser?.id ?? null,
        actorRole: 'customer',
        source,
        lat,
        lng,
        accuracyMeters: Number.isFinite(accuracyMeters) ? accuracyMeters : null,
        formattedAddress: geo.formattedAddress,
        googlePlaceId: geo.placeId,
      });

      res.json({ source: 'google_geocoding', result: geo });
    } catch (error) {
      handleMapsError(res, error, 'Unable to resolve address from GPS coordinates.');
    }
  });

  router.get('/geocode/address', async (req: Request, res: Response) => {
    try {
      const q = String(req.query.q || '').trim();
      if (q.length < 3) {
        return res.status(400).json({ error: 'Enter at least 3 characters for address search.' });
      }
      const results = await forwardGeocode(q);
      res.json({ source: 'google_geocoding', results });
    } catch (error) {
      handleMapsError(res, error, 'Unable to geocode the entered address.');
    }
  });

  // ==========================================================================
  // 3. ROAD-DISTANCE ROUTING & DYNAMIC DELIVERY FEE QUOTE (GOOGLE ROUTES API)
  // ==========================================================================
  router.post('/routes/compute', async (req: Request, res: Response) => {
    try {
      const schema = z.object({
        originLat: z.number().min(-90).max(90),
        originLng: z.number().min(-180).max(180),
        destLat: z.number().min(-90).max(90),
        destLng: z.number().min(-180).max(180),
        routeType: z
          .enum(['restaurant_to_customer', 'rider_to_restaurant', 'rider_to_customer'])
          .default('restaurant_to_customer'),
        foodSubtotal: z.number().min(0).default(0),
        restaurantFreeDelivery: z.boolean().default(false),
        membershipFreeDelivery: z.boolean().default(false),
        orderId: z.number().int().optional(),
      });

      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Valid origin and destination GPS coordinates are required.' });
      }

      const d = parsed.data;
      const route = await computeDrivingRoute({
        originLat: d.originLat,
        originLng: d.originLng,
        destLat: d.destLat,
        destLng: d.destLng,
      });

      const rule = await getActiveDeliveryPricingRule();
      const deliveryQuote = calculateRoadDeliveryFee({
        roadDistanceKm: route.distanceKm,
        foodSubtotal: d.foodSubtotal,
        rule,
        restaurantFreeDelivery: d.restaurantFreeDelivery,
        membershipFreeDelivery: d.membershipFreeDelivery,
      });

      // Persist route calculation audit record
      const [savedRoute] = await db
        .insert(routeCalculations)
        .values({
          orderId: d.orderId ?? null,
          routeType: d.routeType,
          originLat: d.originLat,
          originLng: d.originLng,
          destLat: d.destLat,
          destLng: d.destLng,
          distanceMeters: route.distanceMeters,
          distanceKm: route.distanceKm.toFixed(3),
          durationSeconds: route.durationSeconds,
          durationMins: route.durationMins,
          trafficAware: route.trafficAware,
          encodedPolyline: route.encodedPolyline,
          provider: route.provider,
        })
        .returning();

      res.json({
        routeCalculationId: savedRoute.id,
        route,
        deliveryQuote,
        pricingRule: rule,
      });
    } catch (error) {
      handleMapsError(res, error, 'Unable to compute driving route via Google Routes API.');
    }
  });

  return router;
}
