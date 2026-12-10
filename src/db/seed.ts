import { count } from 'drizzle-orm';
import { db } from './index.ts';
import {
  deliveryPricingRules,
  deliveryZones,
  foodCategories,
  partnerCategories,
  platformSettings,
} from './schema.ts';

const IMAGES = {
  burger: '/src/assets/images/dish_smash_burger_1795293018487.jpg',
  pizza: '/src/assets/images/dish_artisan_pizza_1795293019576.jpg',
  biryani: '/src/assets/images/dish_kacchi_biryani_1795293018282.jpg',
  thai: '/src/assets/images/dish_thai_noodles_1795293019190.jpg',
  bakery: '/src/assets/images/dish_bakery_desserts_1795293020075.jpg',
  healthy: '/src/assets/images/dish_healthy_bowl_1795293018900.jpg',
};

let seedPromise: Promise<void> | null = null;

/**
 * Ensures ONLY non-fictional core system configuration exists:
 * - Food category taxonomy
 * - Geographic delivery zone definitions
 * - Default delivery pricing tariff rule (editable by Super Admin)
 * - Default platform settings row
 *
 * STRICT POLICY: Never seeds fictional restaurants, fake menus, fake users,
 * fake riders, demo orders, fake reviews, or artificial business statistics.
 */
export async function ensureSeeded(): Promise<void> {
  if (!seedPromise) {
    seedPromise = runCoreConfigSeed().catch((err) => {
      seedPromise = null;
      throw err;
    });
  }
  return seedPromise;
}

async function runCoreConfigSeed(): Promise<void> {
  // 1. Core Food Categories Taxonomy
  const [{ total: catCount }] = await db.select({ total: count() }).from(foodCategories);
  if (catCount === 0) {
    await db
      .insert(foodCategories)
      .values([
        { name: 'Burgers', slug: 'burgers', imageUrl: IMAGES.burger, sortOrder: 1 },
        { name: 'Pizza', slug: 'pizza', imageUrl: IMAGES.pizza, sortOrder: 2 },
        { name: 'Bangladeshi', slug: 'bangladeshi', imageUrl: IMAGES.biryani, sortOrder: 3 },
        { name: 'Thai', slug: 'thai', imageUrl: IMAGES.thai, sortOrder: 4 },
        { name: 'Chinese', slug: 'chinese', imageUrl: IMAGES.thai, sortOrder: 5 },
        { name: 'Indian', slug: 'indian', imageUrl: IMAGES.biryani, sortOrder: 6 },
        { name: 'Fast Food', slug: 'fast-food', imageUrl: IMAGES.burger, sortOrder: 7 },
        { name: 'Desserts', slug: 'desserts', imageUrl: IMAGES.bakery, sortOrder: 8 },
        { name: 'Bakery', slug: 'bakery', imageUrl: IMAGES.bakery, sortOrder: 9 },
        { name: 'Healthy Food', slug: 'healthy-food', imageUrl: IMAGES.healthy, sortOrder: 10 },
        { name: 'Breakfast', slug: 'breakfast', imageUrl: IMAGES.bakery, sortOrder: 11 },
        { name: 'Beverages', slug: 'beverages', imageUrl: IMAGES.healthy, sortOrder: 12 },
      ])
      .onConflictDoNothing();
  }

  // 2. Geographic Delivery Zone Definitions (real Dhaka administrative coverage areas)
  const [{ total: zoneCount }] = await db.select({ total: count() }).from(deliveryZones);
  if (zoneCount === 0) {
    await db
      .insert(deliveryZones)
      .values([
        {
          name: 'Gulshan & Banani',
          city: 'Dhaka',
          centerLat: 23.7925,
          centerLng: 90.4078,
          radiusKm: 5.5,
          baseDeliveryFee: 40,
          perKmFee: 10,
          minOrderAmount: 150,
          taxRate: 0.05,
          isActive: true,
        },
        {
          name: 'Dhanmondi',
          city: 'Dhaka',
          centerLat: 23.7461,
          centerLng: 90.3742,
          radiusKm: 5,
          baseDeliveryFee: 35,
          perKmFee: 10,
          minOrderAmount: 150,
          taxRate: 0.05,
          isActive: true,
        },
        {
          name: 'Uttara',
          city: 'Dhaka',
          centerLat: 23.8759,
          centerLng: 90.3795,
          radiusKm: 6,
          baseDeliveryFee: 45,
          perKmFee: 12,
          minOrderAmount: 180,
          taxRate: 0.05,
          isActive: true,
        },
        {
          name: 'Bashundhara R/A',
          city: 'Dhaka',
          centerLat: 23.8151,
          centerLng: 90.4255,
          radiusKm: 5,
          baseDeliveryFee: 45,
          perKmFee: 12,
          minOrderAmount: 180,
          taxRate: 0.05,
          isActive: true,
        },
        {
          name: 'Mirpur',
          city: 'Dhaka',
          centerLat: 23.8223,
          centerLng: 90.3654,
          radiusKm: 6,
          baseDeliveryFee: 35,
          perKmFee: 9,
          minOrderAmount: 140,
          taxRate: 0.05,
          isActive: true,
        },
      ])
      .onConflictDoNothing();
  }

  // 3. Default Road-Distance Delivery Pricing Rule (Admin Configurable)
  const [{ total: pricingCount }] = await db.select({ total: count() }).from(deliveryPricingRules);
  if (pricingCount === 0) {
    await db.insert(deliveryPricingRules).values({
      zoneId: null,
      name: 'Standard Road-Distance Tariff',
      baseDeliveryFee: '40.00',
      perKmRate: '12.00',
      minDeliveryFee: '30.00',
      maxDeliveryFee: '250.00',
      zoneSurcharge: '0.00',
      freeDeliveryThreshold: '1500.00',
      riderBasePay: '45.00',
      riderPerKmRate: '8.00',
      isActive: true,
    });
  }

  // 4. Platform Settings baseline row
  const [{ total: settingsCount }] = await db.select({ total: count() }).from(platformSettings);
  if (settingsCount === 0) {
    await db.insert(platformSettings).values({});
  }

  // 5. Partner Categories Configuration (Admin toggleable — zero fake partners)
  const [{ total: partnerCatCount }] = await db.select({ total: count() }).from(partnerCategories);
  if (partnerCatCount === 0) {
    await db
      .insert(partnerCategories)
      .values([
        {
          slug: 'restaurant',
          name: 'Restaurant Partners',
          description: 'Verified food kitchens & dine-in restaurants offering delivery & pickup.',
          isEnabled: true,
          defaultCommissionPercent: '18.00',
          sortOrder: 1,
        },
        {
          slug: 'rider',
          name: 'Rider Partners',
          description: 'Verified independent delivery riders operating across active delivery zones.',
          isEnabled: true,
          defaultCommissionPercent: '15.00',
          sortOrder: 2,
        },
        {
          slug: 'mart_vendor',
          name: 'Mart Vendors',
          description: 'Food Express Mart stores supplying packaged foods and household essentials.',
          isEnabled: true,
          defaultCommissionPercent: '12.00',
          sortOrder: 3,
        },
        {
          slug: 'grocery',
          name: 'Grocery Partners',
          description: 'Local fresh produce, meat, dairy, and daily grocery merchants.',
          isEnabled: true,
          defaultCommissionPercent: '10.00',
          sortOrder: 4,
        },
        {
          slug: 'bakery',
          name: 'Bakery Partners',
          description: 'Artisanal bakeries, patisseries, and custom cake shops.',
          isEnabled: true,
          defaultCommissionPercent: '15.00',
          sortOrder: 5,
        },
        {
          slug: 'pharmacy',
          name: 'Pharmacy Partners',
          description: 'Licensed pharmacies operating under applicable healthcare & prescription regulations.',
          isEnabled: false,
          regulatoryNote: 'Requires valid Drug Administration retail license and pharmacist verification before activation.',
          defaultCommissionPercent: '8.00',
          sortOrder: 6,
        },
        {
          slug: 'flower_shop',
          name: 'Flower Shop Partners',
          description: 'Fresh floral bouquets and gift delivery shops.',
          isEnabled: true,
          defaultCommissionPercent: '14.00',
          sortOrder: 7,
        },
        {
          slug: 'electronics',
          name: 'Electronics Vendors',
          description: 'Consumer tech accessories and rapid urban electronics merchants.',
          isEnabled: false,
          defaultCommissionPercent: '10.00',
          sortOrder: 8,
        },
        {
          slug: 'other',
          name: 'Other Approved Business Vendors',
          description: 'Additional verified merchant categories approved by Super Admin.',
          isEnabled: true,
          defaultCommissionPercent: '12.00',
          sortOrder: 9,
        },
      ])
      .onConflictDoNothing();
  }
}
