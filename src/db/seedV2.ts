import { count } from 'drizzle-orm';
import { db } from './index.ts';
import { rewardRules } from './schema.ts';

let v2SeedPromise: Promise<void> | null = null;

/**
 * Ensures ONLY non-fictional V2 policy configuration exists (reward_rules).
 * STRICT POLICY: Never creates fictional mart products, fake inventory, fake group orders,
 * fake corporate accounts, fake event bookings, fake rescue listings, fake expenses, or fake fraud alerts.
 */
export async function ensureV2Seeded(): Promise<void> {
  if (!v2SeedPromise) {
    v2SeedPromise = runV2ConfigSeed().catch((err) => {
      v2SeedPromise = null;
      console.error('V2 config seed error:', err);
    });
  }
  return v2SeedPromise;
}

async function runV2ConfigSeed(): Promise<void> {
  const [{ total: rulesCount }] = await db.select({ total: count() }).from(rewardRules);
  if (rulesCount === 0) {
    await db.insert(rewardRules).values({
      pointsPer100Bdt: 10,
      bdtPer100Points: 25,
      referralBonusPoints: 150,
      bronzeMin: 0,
      silverMin: 500,
      goldMin: 1500,
      platinumMin: 4000,
      goldFreeDeliveryMin: 400,
      platinumCashbackPercent: 5,
    });
  }
}
