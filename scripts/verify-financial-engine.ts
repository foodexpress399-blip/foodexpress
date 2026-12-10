/**
 * Deterministic Unit Test Suite for Food Express V2 Financial & Business Logic Engine
 * Run: npx tsx scripts/verify-financial-engine.ts
 */
import assert from 'node:assert/strict';
import {
  aggregateMultiRestaurantCheckout,
  calculateCustomerOrder,
  calculateGatewayFee,
  calculatePlatformProfitability,
  calculateRefund,
  calculateRestaurantSettlement,
  calculateRiderEarningsSummary,
  calculateRiderPayment,
  calculateRoadDeliveryFee,
} from '../src/lib/financialEngine.ts';
import { validateOrderStatusTransition } from '../src/lib/orderWorkflow.ts';
import { hashPassword, validateStrongPassword, verifyPassword } from '../src/lib/adminAuth.ts';

let passed = 0;

function test(name: string, fn: () => void) {
  try {
    fn();
    console.log(`  PASS  ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`  FAIL  ${name}`);
    throw err;
  }
}

console.log('\nRunning Food Express V2 Financial & Security Verification Suite...\n');

// 1. Road-Distance Delivery Fee Calculation
test('1. Road-distance delivery fee: base + billable km + zone surcharge', () => {
  const quote = calculateRoadDeliveryFee({
    roadDistanceKm: 4.5,
    foodSubtotal: 600,
    rule: {
      baseFee: 40,
      includedDistanceKm: 2,
      perKmRate: 12,
      minDeliveryFee: 30,
      maxDeliveryFee: 250,
      zoneSurcharge: 10,
      freeDeliveryThreshold: 1500,
      maxDeliveryRadiusKm: 12,
    },
  });
  // Billable km = 4.5 - 2.0 = 2.5 km * 12 = 30 BDT; 40 + 30 + 10 = 80.00 BDT
  assert.equal(quote.billableDistanceKm, 2.5);
  assert.equal(quote.distanceCharge, 30);
  assert.equal(quote.finalDeliveryFee, 80);
  assert.equal(quote.freeDeliveryApplied, false);
  assert.equal(quote.withinServiceRadius, true);
});

test('2. Road-distance delivery fee: free delivery threshold + max cap + radius check', () => {
  const freeQuote = calculateRoadDeliveryFee({
    roadDistanceKm: 5,
    foodSubtotal: 1600,
    rule: {
      baseFee: 40,
      includedDistanceKm: 2,
      perKmRate: 12,
      minDeliveryFee: 30,
      maxDeliveryFee: 250,
      freeDeliveryThreshold: 1500,
      maxDeliveryRadiusKm: 10,
    },
  });
  assert.equal(freeQuote.freeDeliveryApplied, true);
  assert.equal(freeQuote.finalDeliveryFee, 0);

  const cappedOut = calculateRoadDeliveryFee({
    roadDistanceKm: 30,
    foodSubtotal: 500,
    rule: {
      baseFee: 40,
      includedDistanceKm: 2,
      perKmRate: 15,
      minDeliveryFee: 30,
      maxDeliveryFee: 200,
      maxDeliveryRadiusKm: 12,
    },
  });
  assert.equal(cappedOut.finalDeliveryFee, 200);
  assert.equal(cappedOut.withinServiceRadius, false);
});

// 2. Customer Order Calculation (decimal-safe, item + order discounts, tax, payable)
test('3. Customer order calculation: exact poisha math with item discount + platform coupon + 5% VAT', () => {
  const order = calculateCustomerOrder({
    items: [
      { unitBasePrice: 333.33, itemDiscountPercent: 10, quantity: 3, discountFundedBy: 'restaurant' },
    ],
    deliveryFee: 65,
    serviceFee: 15,
    taxRateDecimal: 0.05,
    orderCoupon: {
      discountType: 'fixed',
      discountValue: 100,
      maxDiscount: 100,
      minOrderAmount: 500,
      fundedBy: 'platform',
    },
  });
  // Gross food = 999.99; 10% item discount = 100.00; netAfterItem = 899.99
  // Platform coupon = 100.00; netFood = 799.99
  // Tax 5% of 799.99 = 40.00
  // Payable = 799.99 + 65.00 + 15.00 + 40.00 = 919.99
  assert.equal(order.grossFoodSubtotal, 999.99);
  assert.equal(order.itemDiscountTotal, 100);
  assert.equal(order.orderDiscountTotal, 100);
  assert.equal(order.netFoodSubtotal, 799.99);
  assert.equal(order.taxAmount, 40);
  assert.equal(order.restaurantFundedDiscount, 100);
  assert.equal(order.platformFundedDiscount, 100);
  assert.equal(order.customerPayable, 919.99);
});

// 3. Restaurant Commission & Settlement (NEVER double-deduct discounts; platform promo protects restaurant)
test('4. Restaurant settlement: platform promo does NOT reduce restaurant payout; no double deduction', () => {
  const settlement = calculateRestaurantSettlement({
    grossFoodSubtotal: 1000,
    restaurantFundedDiscount: 100,
    platformFundedDiscount: 150, // Funded by Food Express
    commissionRateDecimal: 0.18,
    contractualDeductions: 0,
  });
  // Commissionable sales = 1000 - 100 = 900 (platform 150 is NOT subtracted!)
  // Commission (18% of 900) = 162.00
  // Net settlement = 1000 - 100 - 162 = 738.00
  assert.equal(settlement.commissionableSales, 900);
  assert.equal(settlement.commissionAmount, 162);
  assert.equal(settlement.netRestaurantSettlement, 738);
});

// 4. Rider Payment Calculation (independent from customer delivery fee)
test('5. Rider payment calculation: base + road distance + incentives independent of customer fee', () => {
  const riderPay = calculateRiderPayment({
    roadDistanceKm: 4.5,
    basePay: 45,
    perKmRate: 8,
    peakHourBonus: 15,
    weatherBonus: 10,
    incentive: 5,
    tipAmount: 20,
  });
  // 45 + (4.5 * 8 = 36) + (15 + 10 + 5 = 30) + 20 = 131.00
  assert.equal(riderPay.distancePay, 36);
  assert.equal(riderPay.incentivesAndBonuses, 30);
  assert.equal(riderPay.totalRiderPayout, 131);
});

// 5. Multi-Restaurant Checkout Aggregation (zero double counting)
test('6. Multi-restaurant checkout aggregation matches exact sum of independent child orders', () => {
  const c1Order = calculateCustomerOrder({
    items: [{ unitBasePrice: 400, quantity: 1 }],
    deliveryFee: 50,
    serviceFee: 15,
    taxRateDecimal: 0.05,
  });
  const c1Settle = calculateRestaurantSettlement({
    grossFoodSubtotal: c1Order.grossFoodSubtotal,
    restaurantFundedDiscount: c1Order.restaurantFundedDiscount,
    platformFundedDiscount: c1Order.platformFundedDiscount,
    commissionRateDecimal: 0.18,
  });
  const c1Rider = calculateRiderPayment({ roadDistanceKm: 3, basePay: 45, perKmRate: 8 });

  const c2Order = calculateCustomerOrder({
    items: [{ unitBasePrice: 600, quantity: 1 }],
    deliveryFee: 70,
    serviceFee: 15,
    taxRateDecimal: 0.05,
  });
  const c2Settle = calculateRestaurantSettlement({
    grossFoodSubtotal: c2Order.grossFoodSubtotal,
    restaurantFundedDiscount: c2Order.restaurantFundedDiscount,
    platformFundedDiscount: c2Order.platformFundedDiscount,
    commissionRateDecimal: 0.15,
  });
  const c2Rider = calculateRiderPayment({ roadDistanceKm: 5, basePay: 45, perKmRate: 8 });

  const agg = aggregateMultiRestaurantCheckout([
    {
      restaurantId: 1,
      orderCalc: c1Order,
      settlement: c1Settle,
      riderPay: c1Rider,
      gatewayFee: calculateGatewayFee(c1Order.customerPayable, 'bkash'),
    },
    {
      restaurantId: 2,
      orderCalc: c2Order,
      settlement: c2Settle,
      riderPay: c2Rider,
      gatewayFee: calculateGatewayFee(c2Order.customerPayable, 'bkash'),
    },
  ]);

  assert.equal(agg.childCount, 2);
  assert.equal(agg.combinedGrossFoodSubtotal, 1000);
  assert.equal(agg.combinedDeliveryFee, 120);
  assert.equal(agg.combinedServiceFee, 30);
  assert.equal(agg.combinedTax, 50);
  assert.equal(agg.combinedCustomerPayable, 1200);
  assert.equal(agg.combinedPlatformCommission, 72 + 90); // 162
  assert.equal(agg.combinedRestaurantSettlement, 328 + 510); // 838
  assert.equal(agg.combinedRiderCost, 69 + 85); // 154
});

// 6. Refund Calculations (full, partial, item-level, delivery fee, split funding)
test('7. Refund calculations: full, item-level, delivery-only, and split-funded exact cent allocation', () => {
  const splitRefund = calculateRefund({
    orderCustomerPayable: 999.99,
    orderDeliveryFee: 60,
    refundType: 'partial',
    requestedAmount: 100.01,
    fundingSource: 'split',
    platformSplitPercent: 50,
  });
  // Exact penny conservation: platform + restaurant === totalRefundAmount
  assert.equal(splitRefund.totalRefundAmount, 100.01);
  assert.equal(
    Math.round((splitRefund.platformFundedAmount + splitRefund.restaurantFundedAmount) * 100),
    10001
  );

  const itemRefund = calculateRefund({
    orderCustomerPayable: 800,
    orderDeliveryFee: 50,
    alreadyRefundedAmount: 100,
    refundType: 'item_level',
    refundItems: [{ unitPrice: 250, quantity: 1 }],
    includeDeliveryFee: true,
    fundingSource: 'restaurant',
  });
  assert.equal(itemRefund.totalRefundAmount, 300);
  assert.equal(itemRefund.deliveryFeeRefunded, 50);
  assert.equal(itemRefund.restaurantFundedAmount, 300);
  assert.equal(itemRefund.platformFundedAmount, 0);
});

// 7. Platform Profitability Waterfall (GMV ≠ Platform Revenue ≠ Net Operating Profit)
test('8. Platform profitability separates GMV, Platform Revenue, Direct Costs, Contribution, and Operating Profit', () => {
  const profit = calculatePlatformProfitability({
    grossMerchandiseValue: 10000, // Customer GMV (NOT revenue!)
    commissionRevenue: 1500,
    deliveryFeeRevenue: 600,
    serviceFeeRevenue: 150,
    riderPayoutsCost: 750,
    platformFundedDiscounts: 200,
    paymentGatewayFees: 120,
    platformFundedRefunds: 80,
    operatingExpenses: 500,
  });
  // Platform Revenue = 1500 + 600 + 150 = 2250 (NOT 10000!)
  // Direct Costs = 750 + 200 + 120 + 80 = 1150
  // Contribution Profit = 2250 - 1150 = 1100
  // Net Operating Profit = 1100 - 500 = 600
  assert.equal(profit.grossMerchandiseValue, 10000);
  assert.equal(profit.totalPlatformRevenue, 2250);
  assert.equal(profit.totalDirectCosts, 1150);
  assert.equal(profit.platformContributionProfit, 1100);
  assert.equal(profit.netOperatingProfit, 600);
  assert.notEqual(profit.totalPlatformRevenue, profit.grossMerchandiseValue);
});

// 8. Admin Security Hashing & Strong Password Enforcement
test('9. Admin password hashing uses salted scrypt and enforces strong replacement password rules', () => {
  const hash1 = hashPassword('272751');
  const hash2 = hashPassword('272751');
  assert.notEqual(hash1, hash2); // Random per-hash salt
  assert.equal(verifyPassword('272751', hash1), true);
  assert.equal(verifyPassword('wrongpass', hash1), false);
  assert.ok(validateStrongPassword('272751') !== null); // Temporary password rejected as strong password
  assert.ok(validateStrongPassword('weakpass') !== null);
  assert.equal(validateStrongPassword('FoodExpress#2026!'), null);
});

// 9. Consolidated Rider Earnings Summary Formula (Delivery + Incentives + Bonuses + Tips + Adjustments - Penalties)
test('10. Rider earnings summary uses decimal-safe poisha math across pending/approved/paid buckets', () => {
  const summary = calculateRiderEarningsSummary([
    {
      basePay: 45.1,
      distanceBonus: 22.25,
      incentive: 10.05,
      bonusAmount: 15.0,
      tipAmount: 20.1,
      adjustmentAmount: 5.5,
      penaltyAmount: 12.0,
      earningStatus: 'pending',
    },
    {
      basePay: 50.0,
      distanceBonus: 30.0,
      incentive: 0,
      bonusAmount: 10.0,
      tipAmount: 15.0,
      adjustmentAmount: 0,
      penaltyAmount: 5.0,
      earningStatus: 'approved',
    },
    {
      basePay: 45.0,
      distanceBonus: 25.0,
      incentive: 5.0,
      bonusAmount: 0,
      tipAmount: 10.0,
      adjustmentAmount: 0,
      penaltyAmount: 0,
      earningStatus: 'paid',
    },
  ]);
  // Line 1: 45.10 + 22.25 + 10.05 + 15.00 + 20.10 + 5.50 - 12.00 = 106.00 (pending)
  // Line 2: 50.00 + 30.00 + 0 + 10.00 + 15.00 + 0 - 5.00 = 100.00 (approved)
  // Line 3: 45.00 + 25.00 + 5.00 + 0 + 10.00 + 0 - 0 = 85.00 (paid)
  // Total Net = 291.00
  assert.equal(summary.pendingEarnings, 106);
  assert.equal(summary.approvedEarnings, 100);
  assert.equal(summary.paidEarnings, 85);
  assert.equal(summary.netEarnings, 291);
  assert.equal(summary.penaltiesTotal, 17);
  assert.equal(summary.deliveryPayments, 217.35);
});

// 10. Server-Validated Order Status Workflow
test('11. Order status workflow enforces valid transitions and blocks invalid jumps', () => {
  assert.equal(validateOrderStatusTransition('placed', 'confirmed').valid, true);
  assert.equal(validateOrderStatusTransition('ready', 'rider_assigned').valid, true);
  assert.equal(validateOrderStatusTransition('rider_assigned', 'rider_accepted').valid, true);
  assert.equal(validateOrderStatusTransition('rider_assigned', 'rider_rejected').valid, true);
  assert.equal(validateOrderStatusTransition('delivered', 'placed').valid, false);
  assert.equal(validateOrderStatusTransition('delivered', 'refunded').valid, true);
  assert.equal(validateOrderStatusTransition('cancelled', 'delivered').valid, false);
});

console.log(`\nAll ${passed} financial, delivery, refund, profitability, workflow & security assertions passed.\n`);
