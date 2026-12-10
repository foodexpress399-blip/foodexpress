/**
 * FOOD EXPRESS V2 – Decimal-Safe Financial & Delivery Calculation Engine
 *
 * Uses integer minor-unit arithmetic (1 BDT = 100 poisha) with half-up rounding
 * so every monetary calculation is exact to 2 decimal places with zero IEEE-754 drift.
 */

// ============================================================================
// DECIMAL-SAFE MINOR UNIT HELPERS (1 BDT = 100 POISHA)
// ============================================================================

export function toPoisha(amount: number | string): number {
  const n = typeof amount === 'string' ? Number(amount) : amount;
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100);
}

export function fromPoisha(poisha: number): number {
  return Math.round(poisha) / 100;
}

export function formatMoney(amount: number): string {
  return fromPoisha(toPoisha(amount)).toFixed(2);
}

export function multiplyRatePoisha(basePoisha: number, rateDecimal: number): number {
  if (!Number.isFinite(rateDecimal) || basePoisha === 0) return 0;
  return Math.round(basePoisha * rateDecimal);
}

// ============================================================================
// A. ROAD-DISTANCE DELIVERY FEE CALCULATION
// ============================================================================

export interface DeliveryPricingRuleInput {
  baseFee: number; // BDT
  includedDistanceKm: number; // km included in base fee (e.g. 2.0)
  perKmRate: number; // BDT per additional km
  minDeliveryFee: number; // BDT floor
  maxDeliveryFee: number; // BDT cap
  zoneSurcharge?: number; // BDT optional surcharge
  freeDeliveryThreshold?: number; // BDT food subtotal threshold for free delivery (0 = disabled)
  maxDeliveryRadiusKm?: number; // km max serviceable road distance
}

export interface DeliveryFeeCalculationResult {
  roadDistanceKm: number;
  includedDistanceKm: number;
  billableDistanceKm: number;
  baseFee: number;
  distanceCharge: number;
  zoneSurcharge: number;
  rawDeliveryFee: number;
  finalDeliveryFee: number;
  freeDeliveryApplied: boolean;
  withinServiceRadius: boolean;
  maxDeliveryRadiusKm: number;
}

export function calculateRoadDeliveryFee(params: {
  roadDistanceKm: number;
  foodSubtotal: number;
  rule: DeliveryPricingRuleInput;
  restaurantFreeDelivery?: boolean;
  membershipFreeDelivery?: boolean;
}): DeliveryFeeCalculationResult {
  const distKm = Math.max(0, Math.round(params.roadDistanceKm * 1000) / 1000);
  const includedKm = Math.max(0, params.rule.includedDistanceKm);
  const maxRadius = params.rule.maxDeliveryRadiusKm ?? 15;
  const withinServiceRadius = distKm <= maxRadius;

  const billableKm = Math.max(0, Math.round((distKm - includedKm) * 1000) / 1000);

  const basePoisha = toPoisha(params.rule.baseFee);
  const distanceChargePoisha = Math.round(billableKm * toPoisha(params.rule.perKmRate));
  const surchargePoisha = toPoisha(params.rule.zoneSurcharge ?? 0);
  const rawPoisha = basePoisha + distanceChargePoisha + surchargePoisha;

  const minPoisha = toPoisha(params.rule.minDeliveryFee);
  const maxPoisha = toPoisha(params.rule.maxDeliveryFee);
  const clampedPoisha = Math.min(Math.max(rawPoisha, minPoisha), Math.max(minPoisha, maxPoisha));

  const thresholdPoisha = toPoisha(params.rule.freeDeliveryThreshold ?? 0);
  const subtotalPoisha = toPoisha(params.foodSubtotal);
  const thresholdMet = thresholdPoisha > 0 && subtotalPoisha >= thresholdPoisha;
  const freeDeliveryApplied = Boolean(
    params.restaurantFreeDelivery || params.membershipFreeDelivery || thresholdMet
  );

  const finalPoisha = freeDeliveryApplied ? 0 : clampedPoisha;

  return {
    roadDistanceKm: Math.round(distKm * 100) / 100,
    includedDistanceKm: includedKm,
    billableDistanceKm: Math.round(billableKm * 100) / 100,
    baseFee: fromPoisha(basePoisha),
    distanceCharge: fromPoisha(distanceChargePoisha),
    zoneSurcharge: fromPoisha(surchargePoisha),
    rawDeliveryFee: fromPoisha(rawPoisha),
    finalDeliveryFee: fromPoisha(finalPoisha),
    freeDeliveryApplied,
    withinServiceRadius,
    maxDeliveryRadiusKm: maxRadius,
  };
}

// ============================================================================
// B. CUSTOMER ORDER CALCULATION
// ============================================================================

export interface OrderLineItemInput {
  unitBasePrice: number; // Base + variant + addons BEFORE item discount
  itemDiscountPercent?: number; // 0..100
  quantity: number;
  discountFundedBy?: 'restaurant' | 'platform'; // default: restaurant
}

export interface OrderCalculationInput {
  items: OrderLineItemInput[];
  deliveryFee: number;
  serviceFee: number;
  taxRateDecimal: number; // e.g. 0.05 for 5%
  orderCoupon?: {
    discountType: 'percentage' | 'fixed' | 'free_delivery';
    discountValue: number;
    maxDiscount: number;
    minOrderAmount: number;
    fundedBy: 'platform' | 'restaurant';
  } | null;
  taxAppliesToNetSubtotal?: boolean; // default true
}

export interface OrderCalculationResult {
  grossFoodSubtotal: number; // Sum of pre-discount unit prices * qty
  itemDiscountTotal: number; // Sum of item-level discounts
  netAfterItemDiscounts: number; // grossFoodSubtotal - itemDiscountTotal
  orderDiscountTotal: number; // Order/coupon discount
  deliveryDiscountTotal: number; // Free-delivery coupon discount
  netFoodSubtotal: number; // Net food amount after food discounts
  deliveryFee: number; // Net delivery fee payable by customer
  grossDeliveryFee: number; // Delivery fee before free_delivery coupon
  serviceFee: number;
  taxAmount: number;
  totalDiscount: number; // itemDiscountTotal + orderDiscountTotal + deliveryDiscountTotal
  platformFundedDiscount: number;
  restaurantFundedDiscount: number;
  customerPayable: number;
}

export function calculateCustomerOrder(input: OrderCalculationInput): OrderCalculationResult {
  let grossFoodPoisha = 0;
  let itemDiscountPoisha = 0;
  let restaurantItemDiscountPoisha = 0;
  let platformItemDiscountPoisha = 0;

  for (const item of input.items) {
    const qty = Math.max(0, Math.floor(item.quantity));
    if (qty === 0) continue;
    const unitGrossPoisha = Math.max(0, toPoisha(item.unitBasePrice));
    const lineGrossPoisha = unitGrossPoisha * qty;
    const pct = Math.min(100, Math.max(0, item.itemDiscountPercent ?? 0));
    const lineDiscPoisha = pct > 0 ? multiplyRatePoisha(lineGrossPoisha, pct / 100) : 0;

    grossFoodPoisha += lineGrossPoisha;
    itemDiscountPoisha += lineDiscPoisha;
    if ((item.discountFundedBy ?? 'restaurant') === 'platform') {
      platformItemDiscountPoisha += lineDiscPoisha;
    } else {
      restaurantItemDiscountPoisha += lineDiscPoisha;
    }
  }

  const netAfterItemPoisha = Math.max(0, grossFoodPoisha - itemDiscountPoisha);
  const grossDeliveryPoisha = Math.max(0, toPoisha(input.deliveryFee));
  const serviceFeePoisha = Math.max(0, toPoisha(input.serviceFee));

  let orderFoodDiscountPoisha = 0;
  let deliveryDiscountPoisha = 0;
  let platformOrderDiscountPoisha = 0;
  let restaurantOrderDiscountPoisha = 0;

  if (input.orderCoupon && netAfterItemPoisha >= toPoisha(input.orderCoupon.minOrderAmount)) {
    const c = input.orderCoupon;
    const maxCapPoisha = toPoisha(c.maxDiscount);
    if (c.discountType === 'percentage') {
      const raw = multiplyRatePoisha(netAfterItemPoisha, Math.min(100, Math.max(0, c.discountValue)) / 100);
      orderFoodDiscountPoisha = Math.min(raw, maxCapPoisha > 0 ? maxCapPoisha : raw, netAfterItemPoisha);
    } else if (c.discountType === 'fixed') {
      const raw = toPoisha(c.discountValue);
      orderFoodDiscountPoisha = Math.min(raw, maxCapPoisha > 0 ? maxCapPoisha : raw, netAfterItemPoisha);
    } else if (c.discountType === 'free_delivery') {
      deliveryDiscountPoisha = Math.min(
        grossDeliveryPoisha,
        maxCapPoisha > 0 ? maxCapPoisha : grossDeliveryPoisha
      );
    }

    const totalCouponPoisha = orderFoodDiscountPoisha + deliveryDiscountPoisha;
    if (c.fundedBy === 'restaurant') {
      restaurantOrderDiscountPoisha += totalCouponPoisha;
    } else {
      platformOrderDiscountPoisha += totalCouponPoisha;
    }
  }

  const netFoodPoisha = Math.max(0, netAfterItemPoisha - orderFoodDiscountPoisha);
  const netDeliveryPoisha = Math.max(0, grossDeliveryPoisha - deliveryDiscountPoisha);

  const taxBasePoisha = input.taxAppliesToNetSubtotal === false ? grossFoodPoisha : netFoodPoisha;
  const taxPoisha = multiplyRatePoisha(taxBasePoisha, Math.max(0, input.taxRateDecimal));

  const customerPayablePoisha = Math.max(
    0,
    netFoodPoisha + netDeliveryPoisha + serviceFeePoisha + taxPoisha
  );

  return {
    grossFoodSubtotal: fromPoisha(grossFoodPoisha),
    itemDiscountTotal: fromPoisha(itemDiscountPoisha),
    netAfterItemDiscounts: fromPoisha(netAfterItemPoisha),
    orderDiscountTotal: fromPoisha(orderFoodDiscountPoisha),
    deliveryDiscountTotal: fromPoisha(deliveryDiscountPoisha),
    netFoodSubtotal: fromPoisha(netFoodPoisha),
    deliveryFee: fromPoisha(netDeliveryPoisha),
    grossDeliveryFee: fromPoisha(grossDeliveryPoisha),
    serviceFee: fromPoisha(serviceFeePoisha),
    taxAmount: fromPoisha(taxPoisha),
    totalDiscount: fromPoisha(itemDiscountPoisha + orderFoodDiscountPoisha + deliveryDiscountPoisha),
    platformFundedDiscount: fromPoisha(platformItemDiscountPoisha + platformOrderDiscountPoisha),
    restaurantFundedDiscount: fromPoisha(restaurantItemDiscountPoisha + restaurantOrderDiscountPoisha),
    customerPayable: fromPoisha(customerPayablePoisha),
  };
}

// ============================================================================
// C. RESTAURANT COMMISSION & SETTLEMENT CALCULATION
// ============================================================================

export interface RestaurantSettlementInput {
  grossFoodSubtotal: number; // Full food menu subtotal BEFORE discounts
  restaurantFundedDiscount: number; // Discounts explicitly funded by restaurant
  platformFundedDiscount: number; // Discounts funded by Food Express (NEVER deducted from restaurant!)
  commissionRateDecimal: number; // e.g. 0.18 for 18%
  contractualDeductions?: number; // Packaging / restaurant-funded refund deductions
  commissionOnNetAfterRestaurantDiscount?: boolean; // default true
}

export interface RestaurantSettlementResult {
  grossFoodSubtotal: number;
  restaurantFundedDiscount: number;
  platformFundedDiscount: number;
  commissionableSales: number;
  commissionRatePercent: number;
  commissionAmount: number;
  contractualDeductions: number;
  netRestaurantSettlement: number;
}

/**
 * Crucial accounting invariant:
 * - Restaurant-funded discounts reduce the restaurant's commissionable sales & payout ONCE.
 * - Platform-funded promos are paid by Food Express — they do NOT reduce restaurant payout.
 * - Discounts are NEVER double-deducted.
 */
export function calculateRestaurantSettlement(
  input: RestaurantSettlementInput
): RestaurantSettlementResult {
  const grossPoisha = Math.max(0, toPoisha(input.grossFoodSubtotal));
  const restDiscPoisha = Math.min(grossPoisha, Math.max(0, toPoisha(input.restaurantFundedDiscount)));
  const platDiscPoisha = Math.max(0, toPoisha(input.platformFundedDiscount));
  const deductionsPoisha = Math.max(0, toPoisha(input.contractualDeductions ?? 0));

  const commissionablePoisha =
    input.commissionOnNetAfterRestaurantDiscount === false
      ? grossPoisha
      : Math.max(0, grossPoisha - restDiscPoisha);

  const rate = Math.min(1, Math.max(0, input.commissionRateDecimal));
  const commissionPoisha = multiplyRatePoisha(commissionablePoisha, rate);

  // Restaurant receives: Gross Food - Restaurant-Funded Discount - Platform Commission - Contractual Deductions
  // (Platform-funded discount is reimbursed by the platform, so it is NOT subtracted from restaurant.)
  const netSettlementPoisha = Math.max(
    0,
    grossPoisha - restDiscPoisha - commissionPoisha - deductionsPoisha
  );

  return {
    grossFoodSubtotal: fromPoisha(grossPoisha),
    restaurantFundedDiscount: fromPoisha(restDiscPoisha),
    platformFundedDiscount: fromPoisha(platDiscPoisha),
    commissionableSales: fromPoisha(commissionablePoisha),
    commissionRatePercent: Math.round(rate * 10000) / 100,
    commissionAmount: fromPoisha(commissionPoisha),
    contractualDeductions: fromPoisha(deductionsPoisha),
    netRestaurantSettlement: fromPoisha(netSettlementPoisha),
  };
}

// ============================================================================
// D. RIDER PAYMENT CALCULATION (INDEPENDENT OF CUSTOMER DELIVERY FEE)
// ============================================================================

export interface RiderPaymentInput {
  roadDistanceKm: number;
  basePay: number; // e.g. 45 BDT
  perKmRate: number; // e.g. 8 BDT/km
  peakHourBonus?: number;
  weatherBonus?: number;
  incentive?: number;
  tipAmount?: number;
}

export interface RiderPaymentResult {
  roadDistanceKm: number;
  basePay: number;
  distancePay: number;
  incentivesAndBonuses: number;
  tipAmount: number;
  totalRiderPayout: number;
}

export function calculateRiderPayment(input: RiderPaymentInput): RiderPaymentResult {
  const distKm = Math.max(0, Math.round(input.roadDistanceKm * 100) / 100);
  const basePoisha = Math.max(0, toPoisha(input.basePay));
  const distancePoisha = Math.round(distKm * Math.max(0, toPoisha(input.perKmRate)));
  const bonusPoisha =
    Math.max(0, toPoisha(input.peakHourBonus ?? 0)) +
    Math.max(0, toPoisha(input.weatherBonus ?? 0)) +
    Math.max(0, toPoisha(input.incentive ?? 0));
  const tipPoisha = Math.max(0, toPoisha(input.tipAmount ?? 0));

  const totalPoisha = basePoisha + distancePoisha + bonusPoisha + tipPoisha;

  return {
    roadDistanceKm: distKm,
    basePay: fromPoisha(basePoisha),
    distancePay: fromPoisha(distancePoisha),
    incentivesAndBonuses: fromPoisha(bonusPoisha),
    tipAmount: fromPoisha(tipPoisha),
    totalRiderPayout: fromPoisha(totalPoisha),
  };
}

// ============================================================================
// E. PAYMENT GATEWAY FEE HELPER
// ============================================================================

export function calculateGatewayFee(customerPayable: number, paymentMethod: string): number {
  const payablePoisha = Math.max(0, toPoisha(customerPayable));
  if (paymentMethod === 'bkash' || paymentMethod === 'nagad') {
    return fromPoisha(multiplyRatePoisha(payablePoisha, 0.015));
  }
  if (paymentMethod === 'card') {
    return fromPoisha(multiplyRatePoisha(payablePoisha, 0.022));
  }
  return 0; // COD & Wallet carry 0 external gateway fee
}

// ============================================================================
// F. MULTI-RESTAURANT CHECKOUT AGGREGATION (ZERO DOUBLE-COUNTING)
// ============================================================================

export interface ChildOrderFinancialSummary {
  restaurantId: number;
  orderCalc: OrderCalculationResult;
  settlement: RestaurantSettlementResult;
  riderPay: RiderPaymentResult;
  gatewayFee: number;
}

export interface MultiRestaurantCheckoutSummary {
  childCount: number;
  combinedGrossFoodSubtotal: number;
  combinedItemDiscounts: number;
  combinedOrderDiscounts: number;
  combinedNetFoodSubtotal: number;
  combinedDeliveryFee: number;
  combinedServiceFee: number;
  combinedTax: number;
  combinedTotalDiscount: number;
  combinedCustomerPayable: number;
  combinedPlatformCommission: number;
  combinedRestaurantSettlement: number;
  combinedRiderCost: number;
  combinedGatewayFee: number;
  children: ChildOrderFinancialSummary[];
}

export function aggregateMultiRestaurantCheckout(
  children: ChildOrderFinancialSummary[]
): MultiRestaurantCheckoutSummary {
  let grossFood = 0;
  let itemDisc = 0;
  let orderDisc = 0;
  let netFood = 0;
  let deliv = 0;
  let service = 0;
  let tax = 0;
  let totalDisc = 0;
  let payable = 0;
  let comm = 0;
  let restSettle = 0;
  let riderCost = 0;
  let gateway = 0;

  for (const c of children) {
    grossFood += toPoisha(c.orderCalc.grossFoodSubtotal);
    itemDisc += toPoisha(c.orderCalc.itemDiscountTotal);
    orderDisc += toPoisha(c.orderCalc.orderDiscountTotal + c.orderCalc.deliveryDiscountTotal);
    netFood += toPoisha(c.orderCalc.netFoodSubtotal);
    deliv += toPoisha(c.orderCalc.deliveryFee);
    service += toPoisha(c.orderCalc.serviceFee);
    tax += toPoisha(c.orderCalc.taxAmount);
    totalDisc += toPoisha(c.orderCalc.totalDiscount);
    payable += toPoisha(c.orderCalc.customerPayable);
    comm += toPoisha(c.settlement.commissionAmount);
    restSettle += toPoisha(c.settlement.netRestaurantSettlement);
    riderCost += toPoisha(c.riderPay.totalRiderPayout);
    gateway += toPoisha(c.gatewayFee);
  }

  return {
    childCount: children.length,
    combinedGrossFoodSubtotal: fromPoisha(grossFood),
    combinedItemDiscounts: fromPoisha(itemDisc),
    combinedOrderDiscounts: fromPoisha(orderDisc),
    combinedNetFoodSubtotal: fromPoisha(netFood),
    combinedDeliveryFee: fromPoisha(deliv),
    combinedServiceFee: fromPoisha(service),
    combinedTax: fromPoisha(tax),
    combinedTotalDiscount: fromPoisha(totalDisc),
    combinedCustomerPayable: fromPoisha(payable),
    combinedPlatformCommission: fromPoisha(comm),
    combinedRestaurantSettlement: fromPoisha(restSettle),
    combinedRiderCost: fromPoisha(riderCost),
    combinedGatewayFee: fromPoisha(gateway),
    children,
  };
}

// ============================================================================
// G. STRUCTURED REFUND CALCULATION ENGINE
// ============================================================================

export type RefundType = 'full' | 'partial' | 'item_level' | 'delivery_fee';
export type RefundFundingSource = 'platform' | 'restaurant' | 'split';

export interface RefundCalculationInput {
  orderCustomerPayable: number;
  orderDeliveryFee: number;
  alreadyRefundedAmount?: number;
  refundType: RefundType;
  fundingSource: RefundFundingSource;
  requestedAmount?: number; // for partial refunds
  refundItems?: { unitPrice: number; quantity: number }[]; // for item_level refunds
  includeDeliveryFee?: boolean;
  platformSplitPercent?: number; // 0..100 when fundingSource === 'split' (default 50)
}

export interface RefundCalculationResult {
  refundType: RefundType;
  fundingSource: RefundFundingSource;
  refundableCap: number;
  totalRefundAmount: number;
  deliveryFeeRefunded: number;
  platformFundedAmount: number;
  restaurantFundedAmount: number;
}

export function calculateRefund(input: RefundCalculationInput): RefundCalculationResult {
  const payablePoisha = Math.max(0, toPoisha(input.orderCustomerPayable));
  const alreadyPoisha = Math.max(0, toPoisha(input.alreadyRefundedAmount ?? 0));
  const capPoisha = Math.max(0, payablePoisha - alreadyPoisha);
  const deliveryPoisha = Math.max(0, toPoisha(input.orderDeliveryFee));

  let rawRefundPoisha = 0;
  let deliveryRefundPoisha = 0;

  if (input.refundType === 'full') {
    rawRefundPoisha = capPoisha;
    deliveryRefundPoisha = Math.min(deliveryPoisha, capPoisha);
  } else if (input.refundType === 'delivery_fee') {
    deliveryRefundPoisha = Math.min(deliveryPoisha, capPoisha);
    rawRefundPoisha = deliveryRefundPoisha;
  } else if (input.refundType === 'item_level') {
    const itemsTotal = (input.refundItems ?? []).reduce(
      (sum, it) => sum + Math.max(0, toPoisha(it.unitPrice)) * Math.max(0, Math.floor(it.quantity)),
      0
    );
    deliveryRefundPoisha = input.includeDeliveryFee ? deliveryPoisha : 0;
    rawRefundPoisha = Math.min(capPoisha, itemsTotal + deliveryRefundPoisha);
  } else {
    // partial
    rawRefundPoisha = Math.min(capPoisha, Math.max(0, toPoisha(input.requestedAmount ?? 0)));
    deliveryRefundPoisha = input.includeDeliveryFee ? Math.min(deliveryPoisha, rawRefundPoisha) : 0;
  }

  let platformPoisha = 0;
  let restaurantPoisha = 0;

  if (input.fundingSource === 'platform') {
    platformPoisha = rawRefundPoisha;
  } else if (input.fundingSource === 'restaurant') {
    restaurantPoisha = rawRefundPoisha;
  } else {
    const pct = Math.min(100, Math.max(0, input.platformSplitPercent ?? 50));
    platformPoisha = multiplyRatePoisha(rawRefundPoisha, pct / 100);
    restaurantPoisha = rawRefundPoisha - platformPoisha; // Exact remainder, zero rounding leak
  }

  return {
    refundType: input.refundType,
    fundingSource: input.fundingSource,
    refundableCap: fromPoisha(capPoisha),
    totalRefundAmount: fromPoisha(rawRefundPoisha),
    deliveryFeeRefunded: fromPoisha(deliveryRefundPoisha),
    platformFundedAmount: fromPoisha(platformPoisha),
    restaurantFundedAmount: fromPoisha(restaurantPoisha),
  };
}

// ============================================================================
// H. PLATFORM PROFITABILITY WATERFALL (GMV ≠ REVENUE ≠ PROFIT)
// ============================================================================

export interface PlatformProfitabilityInput {
  grossMerchandiseValue: number; // GMV (informational ONLY, never treated as revenue)
  commissionRevenue: number;
  deliveryFeeRevenue: number;
  serviceFeeRevenue: number;
  martCommissionRevenue?: number;
  cateringCommissionRevenue?: number;
  eventCommissionRevenue?: number;
  rescueCommissionRevenue?: number;
  otherRevenue?: number;
  // Direct variable costs
  riderPayoutsCost: number;
  platformFundedDiscounts: number;
  paymentGatewayFees: number;
  platformFundedRefunds: number;
  // Fixed / operating expenses
  operatingExpenses: number;
}

export interface PlatformProfitabilityResult {
  grossMerchandiseValue: number;
  commissionRevenue: number;
  deliveryFeeRevenue: number;
  serviceFeeRevenue: number;
  ancillaryRevenue: number;
  totalPlatformRevenue: number;
  riderPayoutsCost: number;
  platformFundedDiscounts: number;
  paymentGatewayFees: number;
  platformFundedRefunds: number;
  totalDirectCosts: number;
  platformContributionProfit: number; // Platform Revenue - Direct Costs
  operatingExpenses: number;
  netOperatingProfit: number; // Platform Contribution - Operating Expenses
  contributionMarginPercent: number;
  operatingMarginPercent: number;
}

export function calculatePlatformProfitability(
  input: PlatformProfitabilityInput
): PlatformProfitabilityResult {
  const gmvP = toPoisha(input.grossMerchandiseValue);
  const commP = toPoisha(input.commissionRevenue);
  const delivRevP = toPoisha(input.deliveryFeeRevenue);
  const servRevP = toPoisha(input.serviceFeeRevenue);
  const ancillaryP =
    toPoisha(input.martCommissionRevenue ?? 0) +
    toPoisha(input.cateringCommissionRevenue ?? 0) +
    toPoisha(input.eventCommissionRevenue ?? 0) +
    toPoisha(input.rescueCommissionRevenue ?? 0) +
    toPoisha(input.otherRevenue ?? 0);

  const totalRevP = commP + delivRevP + servRevP + ancillaryP;

  const riderCostP = toPoisha(input.riderPayoutsCost);
  const platDiscP = toPoisha(input.platformFundedDiscounts);
  const gatewayP = toPoisha(input.paymentGatewayFees);
  const platRefundP = toPoisha(input.platformFundedRefunds);
  const totalDirectP = riderCostP + platDiscP + gatewayP + platRefundP;

  const contributionP = totalRevP - totalDirectP;
  const opExP = toPoisha(input.operatingExpenses);
  const operatingProfitP = contributionP - opExP;

  const contributionMarginPercent =
    totalRevP > 0 ? Math.round((contributionP / totalRevP) * 1000) / 10 : 0;
  const operatingMarginPercent =
    totalRevP > 0 ? Math.round((operatingProfitP / totalRevP) * 1000) / 10 : 0;

  return {
    grossMerchandiseValue: fromPoisha(gmvP),
    commissionRevenue: fromPoisha(commP),
    deliveryFeeRevenue: fromPoisha(delivRevP),
    serviceFeeRevenue: fromPoisha(servRevP),
    ancillaryRevenue: fromPoisha(ancillaryP),
    totalPlatformRevenue: fromPoisha(totalRevP),
    riderPayoutsCost: fromPoisha(riderCostP),
    platformFundedDiscounts: fromPoisha(platDiscP),
    paymentGatewayFees: fromPoisha(gatewayP),
    platformFundedRefunds: fromPoisha(platRefundP),
    totalDirectCosts: fromPoisha(totalDirectP),
    platformContributionProfit: fromPoisha(contributionP),
    operatingExpenses: fromPoisha(opExP),
    netOperatingProfit: fromPoisha(operatingProfitP),
    contributionMarginPercent,
    operatingMarginPercent,
  };
}

// ============================================================================
// I. RIDER EARNINGS AGGREGATION & VOUCHER PAYABLE CALCULATION (INTEGER POISHA)
// Total Rider Earnings = Delivery Payments + Incentives + Bonuses + Tips + Adjustments - Penalties
// ============================================================================

export interface RiderEarningLineInput {
  id?: number;
  basePay: number;
  distanceBonus: number;
  incentive: number;
  bonusAmount?: number;
  tipAmount?: number;
  adjustmentAmount?: number;
  penaltyAmount?: number;
  earningStatus?: string; // pending | approved | paid
  voucherId?: number | null;
  createdAt?: Date | string;
}

export interface RiderEarningsSummaryResult {
  deliveryPayments: number;
  basePayTotal: number;
  distancePayTotal: number;
  incentivesTotal: number;
  bonusesTotal: number;
  tipsTotal: number;
  adjustmentsTotal: number;
  penaltiesTotal: number;
  grossEarnings: number;
  netEarnings: number;
  pendingEarnings: number;
  approvedEarnings: number;
  paidEarnings: number;
  unvoucheredPayableEarnings: number;
  unvoucheredRecordIds: number[];
  todayEarnings: number;
  weeklyEarnings: number;
  monthlyEarnings: number;
}

export function calculateRiderEarningLineNet(line: RiderEarningLineInput): number {
  const deliveryP = toPoisha(line.basePay) + toPoisha(line.distanceBonus);
  const incP = toPoisha(line.incentive);
  const bonusP = toPoisha(line.bonusAmount ?? 0);
  const tipP = toPoisha(line.tipAmount ?? 0);
  const adjP = toPoisha(line.adjustmentAmount ?? 0);
  const penP = Math.max(0, toPoisha(line.penaltyAmount ?? 0));
  return fromPoisha(deliveryP + incP + bonusP + tipP + adjP - penP);
}

export function calculateRiderEarningsSummary(
  lines: RiderEarningLineInput[],
  now: Date = new Date()
): RiderEarningsSummaryResult {
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const weekAgo = now.getTime() - 7 * 86_400_000;
  const monthAgo = now.getTime() - 30 * 86_400_000;

  let baseP = 0;
  let distP = 0;
  let incP = 0;
  let bonusP = 0;
  let tipP = 0;
  let adjP = 0;
  let penP = 0;
  let pendingP = 0;
  let approvedP = 0;
  let paidP = 0;
  let unvoucheredP = 0;
  let todayP = 0;
  let weeklyP = 0;
  let monthlyP = 0;
  const unvoucheredRecordIds: number[] = [];

  for (const l of lines) {
    const lb = toPoisha(l.basePay);
    const ld = toPoisha(l.distanceBonus);
    const li = toPoisha(l.incentive);
    const lbo = toPoisha(l.bonusAmount ?? 0);
    const lt = toPoisha(l.tipAmount ?? 0);
    const la = toPoisha(l.adjustmentAmount ?? 0);
    const lp = Math.max(0, toPoisha(l.penaltyAmount ?? 0));
    const lineNetP = lb + ld + li + lbo + lt + la - lp;

    baseP += lb;
    distP += ld;
    incP += li;
    bonusP += lbo;
    tipP += lt;
    adjP += la;
    penP += lp;

    const status = l.earningStatus || 'pending';
    if (status === 'paid') {
      paidP += lineNetP;
    } else if (status === 'approved') {
      approvedP += lineNetP;
    } else {
      pendingP += lineNetP;
    }

    if (status !== 'paid' && !l.voucherId) {
      unvoucheredP += lineNetP;
      if (l.id) unvoucheredRecordIds.push(l.id);
    }

    if (l.createdAt) {
      const ts = new Date(l.createdAt).getTime();
      if (Number.isFinite(ts)) {
        if (ts >= todayStart) todayP += lineNetP;
        if (ts >= weekAgo) weeklyP += lineNetP;
        if (ts >= monthAgo) monthlyP += lineNetP;
      }
    }
  }

  const deliveryPaymentsP = baseP + distP;
  const grossP = deliveryPaymentsP + incP + bonusP + tipP + Math.max(0, adjP);
  const netP = deliveryPaymentsP + incP + bonusP + tipP + adjP - penP;

  return {
    deliveryPayments: fromPoisha(deliveryPaymentsP),
    basePayTotal: fromPoisha(baseP),
    distancePayTotal: fromPoisha(distP),
    incentivesTotal: fromPoisha(incP),
    bonusesTotal: fromPoisha(bonusP),
    tipsTotal: fromPoisha(tipP),
    adjustmentsTotal: fromPoisha(adjP),
    penaltiesTotal: fromPoisha(penP),
    grossEarnings: fromPoisha(grossP),
    netEarnings: fromPoisha(netP),
    pendingEarnings: fromPoisha(pendingP),
    approvedEarnings: fromPoisha(approvedP),
    paidEarnings: fromPoisha(paidP),
    unvoucheredPayableEarnings: fromPoisha(Math.max(0, unvoucheredP)),
    unvoucheredRecordIds,
    todayEarnings: fromPoisha(todayP),
    weeklyEarnings: fromPoisha(weeklyP),
    monthlyEarnings: fromPoisha(monthlyP),
  };
}

