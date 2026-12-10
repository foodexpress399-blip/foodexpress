import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull(),
    fullName: text('full_name').notNull().default('Food Express User'),
    phone: text('phone').notNull().default('+880 1700-000000'),
    role: text('role').notNull().default('customer'), // customer | restaurant_owner | rider | admin | support
    avatarUrl: text('avatar_url'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('users_email_idx').on(table.email), index('users_role_idx').on(table.role)]
);

export const customerProfiles = pgTable('customer_profiles', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  walletBalance: doublePrecision('wallet_balance').notNull().default(250),
  loyaltyPoints: integer('loyalty_points').notNull().default(120),
  lifetimePoints: integer('lifetime_points').notNull().default(320),
  membershipTier: text('membership_tier').notNull().default('Bronze'), // Bronze | Silver | Gold | Platinum
  cashbackEarned: doublePrecision('cashback_earned').notNull().default(0),
  dietaryPreferences: jsonb('dietary_preferences').$type<string[]>().notNull().default([]),
  savedRestaurantIds: jsonb('saved_restaurant_ids').$type<number[]>().notNull().default([]),
  favoriteItemIds: jsonb('favorite_item_ids').$type<number[]>().notNull().default([]),
  referralCode: text('referral_code').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const addresses = pgTable(
  'addresses',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    label: text('label').notNull().default('Home'),
    streetAddress: text('street_address').notNull(),
    division: text('division').notNull().default('Dhaka'),
    district: text('district').notNull().default('Dhaka'),
    thana: text('thana').notNull().default('Gulshan'),
    area: text('area').notNull(),
    road: text('road').default(''),
    houseNumber: text('house_number').default(''),
    apartment: text('apartment').default(''),
    city: text('city').notNull().default('Dhaka'),
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
    instructions: text('instructions').default(''),
    isDefault: boolean('is_default').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('addresses_user_idx').on(table.userId)]
);

export const deliveryZones = pgTable('delivery_zones', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  city: text('city').notNull().default('Dhaka'),
  centerLat: doublePrecision('center_lat').notNull(),
  centerLng: doublePrecision('center_lng').notNull(),
  radiusKm: doublePrecision('radius_km').notNull().default(6),
  baseDeliveryFee: doublePrecision('base_delivery_fee').notNull().default(40),
  perKmFee: doublePrecision('per_km_fee').notNull().default(10),
  minOrderAmount: doublePrecision('min_order_amount').notNull().default(150),
  taxRate: doublePrecision('tax_rate').notNull().default(0.05),
  isActive: boolean('is_active').notNull().default(true),
});

export const foodCategories = pgTable('food_categories', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  slug: text('slug').notNull().unique(),
  imageUrl: text('image_url'),
  sortOrder: integer('sort_order').notNull().default(0),
});

export const restaurants = pgTable(
  'restaurants',
  {
    id: serial('id').primaryKey(),
    ownerUserId: integer('owner_user_id').references(() => users.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    description: text('description').notNull(),
    logoText: text('logo_text').notNull().default('FE'),
    logoUrl: text('logo_url'),
    coverImageUrl: text('cover_image_url').notNull(),
    ownerName: text('owner_name').notNull().default(''),
    ownerPhone: text('owner_phone').notNull().default(''),
    ownerEmail: text('owner_email').notNull().default(''),
    cuisineTypes: jsonb('cuisine_types').$type<string[]>().notNull().default([]),
    address: text('address').notNull(),
    division: text('division').notNull().default(''),
    district: text('district').notNull().default(''),
    area: text('area').notNull(),
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
    phone: text('phone').notNull().default(''),
    websiteUrl: text('website_url').default(''),
    googlePlaceId: text('google_place_id'),
    googleMapsUrl: text('google_maps_url').default(''),
    discoverySource: text('discovery_source').notNull().default('manual_admin'), // google_places | manual_admin
    partnershipStatus: text('partnership_status').notNull().default('partner_pending'), // discovered | contacted | verification_in_progress | partner_approved | partner_active | suspended | rejected
    isDataVerified: boolean('is_data_verified').notNull().default(false),
    rating: doublePrecision('rating').notNull().default(0),
    reviewCount: integer('review_count').notNull().default(0),
    googleRating: numeric('google_rating', { precision: 3, scale: 2 }),
    googleReviewCount: integer('google_review_count').notNull().default(0),
    avgPrepTimeMins: integer('avg_prep_time_mins').notNull().default(25),
    deliveryRadiusKm: doublePrecision('delivery_radius_km').notNull().default(6),
    deliveryFee: doublePrecision('delivery_fee').notNull().default(40),
    minOrderAmount: doublePrecision('min_order_amount').notNull().default(150),
    discountLabel: text('discount_label'),
    freeDelivery: boolean('free_delivery').notNull().default(false),
    isOpen: boolean('is_open').notNull().default(true),
    isTemporarilyClosed: boolean('is_temporarily_closed').notNull().default(false),
    isVerified: boolean('is_verified').notNull().default(false),
    approvalStatus: text('approval_status').notNull().default('pending'), // approved | pending | rejected
    isFeatured: boolean('is_featured').notNull().default(false),
    openingHours: text('opening_hours').notNull().default('Hours not verified'),
    commissionRate: doublePrecision('commission_rate').notNull().default(0.18),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('restaurants_area_idx').on(table.area),
    index('restaurants_google_place_idx').on(table.googlePlaceId),
    index('restaurants_partnership_idx').on(table.partnershipStatus),
  ]
);

export const restaurantStaff = pgTable('restaurant_staff', {
  id: serial('id').primaryKey(),
  restaurantId: integer('restaurant_id')
    .references(() => restaurants.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  name: text('name').notNull(),
  email: text('email').notNull(),
  staffRole: text('staff_role').notNull().default('manager'), // manager | chef | cashier
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const restaurantCategories = pgTable('restaurant_categories', {
  id: serial('id').primaryKey(),
  restaurantId: integer('restaurant_id')
    .references(() => restaurants.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
});

export const foodItems = pgTable(
  'food_items',
  {
    id: serial('id').primaryKey(),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull(),
    categoryId: integer('category_id').references(() => foodCategories.id, {
      onDelete: 'set null',
    }),
    menuSection: text('menu_section').notNull().default('Signature'),
    name: text('name').notNull(),
    description: text('description').notNull(),
    imageUrl: text('image_url').notNull(),
    basePrice: doublePrecision('base_price').notNull(),
    discountPercent: doublePrecision('discount_percent').notNull().default(0),
    isAvailable: boolean('is_available').notNull().default(true),
    isTrending: boolean('is_trending').notNull().default(false),
    isFeatured: boolean('is_featured').notNull().default(false),
    prepTimeMins: integer('prep_time_mins').notNull().default(18),
    calories: integer('calories'),
    isVeg: boolean('is_veg').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('food_items_restaurant_idx').on(table.restaurantId)]
);

export const foodVariants = pgTable('food_variants', {
  id: serial('id').primaryKey(),
  foodItemId: integer('food_item_id')
    .references(() => foodItems.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  priceDelta: doublePrecision('price_delta').notNull().default(0),
  isDefault: boolean('is_default').notNull().default(false),
});

export const foodAddons = pgTable('food_addons', {
  id: serial('id').primaryKey(),
  foodItemId: integer('food_item_id')
    .references(() => foodItems.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  price: doublePrecision('price').notNull().default(0),
  isAvailable: boolean('is_available').notNull().default(true),
});

export const riders = pgTable('riders', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  riderCode: text('rider_code').default(''),
  fullName: text('full_name').notNull(),
  phone: text('phone').notNull(),
  email: text('email').default(''),
  profilePhotoUrl: text('profile_photo_url').default(''),
  nationalId: text('national_id').default(''),
  address: text('address').default(''),
  emergencyContact: text('emergency_contact').default(''),
  assignedZoneId: integer('assigned_zone_id').references(() => deliveryZones.id, { onDelete: 'set null' }),
  vehicleType: text('vehicle_type').notNull().default('Motorbike'),
  vehicleNumber: text('vehicle_number').notNull().default(''),
  status: text('status').notNull().default('offline'), // available | assigned | arrived_at_restaurant | picked_up | delivering | delivered | offline
  shiftStatus: text('shift_status').notNull().default('off_shift'), // off_shift | on_shift | break
  isVerified: boolean('is_verified').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
  approvalStatus: text('approval_status').notNull().default('pending'), // approved | pending | rejected | suspended
  commissionRate: doublePrecision('commission_rate').notNull().default(0.15),
  maxActiveOrders: integer('max_active_orders').notNull().default(2),
  acceptanceRate: doublePrecision('acceptance_rate').notNull().default(0),
  onTimeRate: doublePrecision('on_time_rate').notNull().default(0),
  cancellationRate: doublePrecision('cancellation_rate').notNull().default(0),
  deliveryAccuracy: doublePrecision('delivery_accuracy').notNull().default(0),
  verifiedComplaints: integer('verified_complaints').notNull().default(0),
  performanceScore: doublePrecision('performance_score').notNull().default(0),
  rating: doublePrecision('rating').notNull().default(0),
  totalDeliveries: integer('total_deliveries').notNull().default(0),
  bankName: text('bank_name').default(''),
  mfsProvider: text('mfs_provider').default(''),
  payoutAccountNumber: text('payout_account_number').default(''),
  joiningDate: timestamp('joining_date').defaultNow().notNull(),
  currentLat: doublePrecision('current_lat').notNull().default(0),
  currentLng: doublePrecision('current_lng').notNull().default(0),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const checkoutSessions = pgTable('checkout_sessions', {
  id: serial('id').primaryKey(),
  sessionNumber: text('session_number').notNull().unique(),
  customerId: integer('customer_id').references(() => users.id, { onDelete: 'set null' }),
  customerName: text('customer_name').notNull().default('Customer'),
  childOrderCount: integer('child_order_count').notNull().default(1),
  combinedSubtotal: doublePrecision('combined_subtotal').notNull().default(0),
  combinedDeliveryFee: doublePrecision('combined_delivery_fee').notNull().default(0),
  combinedServiceFee: doublePrecision('combined_service_fee').notNull().default(0),
  combinedTax: doublePrecision('combined_tax').notNull().default(0),
  combinedDiscount: doublePrecision('combined_discount').notNull().default(0),
  combinedTotal: doublePrecision('combined_total').notNull().default(0),
  paymentMethod: text('payment_method').notNull().default('cod'),
  paymentStatus: text('payment_status').notNull().default('pending'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const orders = pgTable(
  'orders',
  {
    id: serial('id').primaryKey(),
    orderNumber: text('order_number').notNull().unique(),
    checkoutSessionId: integer('checkout_session_id').references(() => checkoutSessions.id, {
      onDelete: 'set null',
    }),
    customerId: integer('customer_id')
      .references(() => users.id, { onDelete: 'set null' }),
    customerName: text('customer_name').notNull().default('Guest Customer'),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull(),
    riderId: integer('rider_id').references(() => riders.id, { onDelete: 'set null' }),
    status: text('status').notNull().default('placed'), // placed | confirmed | preparing | ready | rider_assigned | rider_accepted | picked_up | on_the_way | delivered | cancelled | restaurant_rejected | customer_cancelled | admin_cancelled | rider_rejected | delivery_failed | refund_requested | refund_processing | refunded
    kitchenStage: text('kitchen_stage').notNull().default('order_received'), // order_received | order_accepted | preparing_ingredients | cooking | packaging | ready_for_pickup | picked_up
    idempotencyKey: text('idempotency_key').unique(),
    riderAssignmentStatus: text('rider_assignment_status').notNull().default('unassigned'), // unassigned | pending_acceptance | accepted | rejected | reassigned
    deliveryAddress: text('delivery_address').notNull(),
    deliveryArea: text('delivery_area').notNull().default('Gulshan'),
    deliveryLat: doublePrecision('delivery_lat').notNull().default(23.7925),
    deliveryLng: doublePrecision('delivery_lng').notNull().default(90.4078),
    contactPhone: text('contact_phone').notNull(),
    deliveryInstructions: text('delivery_instructions').default(''),
    isAsap: boolean('is_asap').notNull().default(true),
    scheduledFor: text('scheduled_for'),
    paymentMethod: text('payment_method').notNull().default('cod'), // cod | bkash | nagad | card | wallet
    paymentStatus: text('payment_status').notNull().default('pending'), // pending | processing | paid | failed | refunded
    subtotal: doublePrecision('subtotal').notNull(),
    deliveryFee: doublePrecision('delivery_fee').notNull().default(0),
    serviceFee: doublePrecision('service_fee').notNull().default(15),
    taxAmount: doublePrecision('tax_amount').notNull().default(0),
    discountAmount: doublePrecision('discount_amount').notNull().default(0),
    itemDiscountAmount: numeric('item_discount_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    platformDiscountFunded: doublePrecision('platform_discount_funded').notNull().default(0),
    restaurantDiscountFunded: numeric('restaurant_discount_funded', { precision: 12, scale: 2 }).notNull().default('0.00'),
    gatewayFeeAmount: doublePrecision('gateway_fee_amount').notNull().default(0),
    riderCostAmount: doublePrecision('rider_cost_amount').notNull().default(0),
    commissionAmount: numeric('commission_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    restaurantSettlementAmount: numeric('restaurant_settlement_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    roadDistanceKm: numeric('road_distance_km', { precision: 10, scale: 3 }),
    routeDurationMins: integer('route_duration_mins'),
    totalAmount: doublePrecision('total_amount').notNull(),
    couponCode: text('coupon_code'),
    deliveryOtp: text('delivery_otp').notNull().default('4829'),
    estimatedArrivalMins: integer('estimated_arrival_mins').notNull().default(28),
    fraudRiskFlag: text('fraud_risk_flag').default('low'),
    cancelReason: text('cancel_reason'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('orders_customer_idx').on(table.customerId),
    index('orders_restaurant_idx').on(table.restaurantId),
    index('orders_status_idx').on(table.status),
  ]
);

export const orderItems = pgTable('order_items', {
  id: serial('id').primaryKey(),
  orderId: integer('order_id')
    .references(() => orders.id, { onDelete: 'cascade' })
    .notNull(),
  foodItemId: integer('food_item_id').references(() => foodItems.id, { onDelete: 'set null' }),
  itemName: text('item_name').notNull(),
  variantName: text('variant_name'),
  addonsJson: jsonb('addons_json').$type<{ name: string; price: number }[]>().notNull().default([]),
  quantity: integer('quantity').notNull().default(1),
  unitPrice: doublePrecision('unit_price').notNull(),
  totalPrice: doublePrecision('total_price').notNull(),
  specialInstructions: text('special_instructions').default(''),
});

export const orderStatusHistory = pgTable('order_status_history', {
  id: serial('id').primaryKey(),
  orderId: integer('order_id')
    .references(() => orders.id, { onDelete: 'cascade' })
    .notNull(),
  status: text('status').notNull(),
  note: text('note').notNull().default(''),
  actorRole: text('actor_role').notNull().default('system'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const riderLocations = pgTable('rider_locations', {
  id: serial('id').primaryKey(),
  riderId: integer('rider_id')
    .references(() => riders.id, { onDelete: 'cascade' })
    .notNull(),
  orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  recordedAt: timestamp('recorded_at').defaultNow().notNull(),
});

export const deliveryAssignments = pgTable('delivery_assignments', {
  id: serial('id').primaryKey(),
  orderId: integer('order_id')
    .references(() => orders.id, { onDelete: 'cascade' })
    .notNull(),
  riderId: integer('rider_id')
    .references(() => riders.id, { onDelete: 'cascade' })
    .notNull(),
  status: text('status').notNull().default('assigned'),
  distanceKm: doublePrecision('distance_km').notNull().default(2.4),
  riderEarning: doublePrecision('rider_earning').notNull().default(65),
  pickupTime: timestamp('pickup_time'),
  deliveredTime: timestamp('delivered_time'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const payments = pgTable('payments', {
  id: serial('id').primaryKey(),
  orderId: integer('order_id')
    .references(() => orders.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  gateway: text('gateway').notNull(), // cod | bkash | nagad | card | wallet
  transactionRef: text('transaction_ref').notNull().unique(),
  amount: doublePrecision('amount').notNull(),
  status: text('status').notNull().default('pending'), // pending | processing | paid | failed | refunded
  verifiedAt: timestamp('verified_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const refunds = pgTable('refunds', {
  id: serial('id').primaryKey(),
  orderId: integer('order_id')
    .references(() => orders.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  refundType: text('refund_type').notNull().default('full'), // full | partial | item_level | delivery_fee
  fundingSource: text('funding_source').notNull().default('platform'), // platform | restaurant | split
  platformFundedAmount: numeric('platform_funded_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
  restaurantFundedAmount: numeric('restaurant_funded_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
  deliveryFeeRefunded: numeric('delivery_fee_refunded', { precision: 10, scale: 2 }).notNull().default('0.00'),
  itemsJson: jsonb('items_json').$type<{ itemName: string; quantity: number; amount: number }[]>().notNull().default([]),
  amount: doublePrecision('amount').notNull(),
  reason: text('reason').notNull(),
  status: text('status').notNull().default('pending'), // pending | approved | rejected | processed
  adminNote: text('admin_note').default(''),
  approvedByAdminId: integer('approved_by_admin_id'),
  processedAt: timestamp('processed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const restaurantSettlements = pgTable('restaurant_settlements', {
  id: serial('id').primaryKey(),
  restaurantId: integer('restaurant_id')
    .references(() => restaurants.id, { onDelete: 'cascade' })
    .notNull(),
  periodLabel: text('period_label').notNull(),
  grossSales: doublePrecision('gross_sales').notNull(),
  commissionAmount: doublePrecision('commission_amount').notNull(),
  netPayout: doublePrecision('net_payout').notNull(),
  status: text('status').notNull().default('scheduled'), // scheduled | paid | processing
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const riderEarnings = pgTable('rider_earnings', {
  id: serial('id').primaryKey(),
  riderId: integer('rider_id')
    .references(() => riders.id, { onDelete: 'cascade' })
    .notNull(),
  orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
  basePay: doublePrecision('base_pay').notNull().default(45),
  distanceBonus: doublePrecision('distance_bonus').notNull().default(0),
  incentive: doublePrecision('incentive').notNull().default(0),
  bonusAmount: numeric('bonus_amount', { precision: 10, scale: 2 }).notNull().default('0.00'),
  tipAmount: numeric('tip_amount', { precision: 10, scale: 2 }).notNull().default('0.00'),
  adjustmentAmount: numeric('adjustment_amount', { precision: 10, scale: 2 }).notNull().default('0.00'),
  penaltyAmount: numeric('penalty_amount', { precision: 10, scale: 2 }).notNull().default('0.00'),
  netAmount: numeric('net_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
  earningStatus: text('earning_status').notNull().default('pending'), // pending | approved | paid
  voucherId: integer('voucher_id'),
  note: text('note').default(''),
  totalAmount: doublePrecision('total_amount').notNull().default(45),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const coupons = pgTable('coupons', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  discountType: text('discount_type').notNull().default('percentage'), // percentage | fixed | free_delivery
  discountValue: doublePrecision('discount_value').notNull().default(15),
  minOrderAmount: doublePrecision('min_order_amount').notNull().default(250),
  maxDiscount: doublePrecision('max_discount').notNull().default(150),
  restaurantId: integer('restaurant_id').references(() => restaurants.id, { onDelete: 'cascade' }),
  firstOrderOnly: boolean('first_order_only').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
  startsAt: timestamp('starts_at').defaultNow().notNull(),
  endsAt: timestamp('ends_at'),
  usageCount: integer('usage_count').notNull().default(0),
});

export const promotions = pgTable('promotions', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  subtitle: text('subtitle').notNull(),
  badgeText: text('badge_text').notNull(),
  couponCode: text('coupon_code'),
  imageUrl: text('image_url').notNull(),
  targetCategory: text('target_category'),
  isActive: boolean('is_active').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
});

export const reviews = pgTable('reviews', {
  id: serial('id').primaryKey(),
  orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  reviewerName: text('reviewer_name').notNull().default('Customer'),
  restaurantId: integer('restaurant_id')
    .references(() => restaurants.id, { onDelete: 'cascade' })
    .notNull(),
  riderId: integer('rider_id').references(() => riders.id, { onDelete: 'set null' }),
  rating: integer('rating').notNull(),
  riderRating: integer('rider_rating'),
  comment: text('comment').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const supportTickets = pgTable('support_tickets', {
  id: serial('id').primaryKey(),
  ticketNumber: text('ticket_number').notNull().unique(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  customerName: text('customer_name').notNull().default('Customer'),
  orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
  category: text('category').notNull().default('general'), // missing_item | wrong_item | late_delivery | refund_request | restaurant_issue | rider_issue | general
  priority: text('priority').notNull().default('medium'), // low | medium | high | urgent
  status: text('status').notNull().default('open'), // open | in_progress | resolved | closed
  assignedTo: text('assigned_to').default('Unassigned'),
  subject: text('subject').notNull(),
  description: text('description').notNull(),
  messagesJson: jsonb('messages_json')
    .$type<{ id: string; sender: string; role: string; text: string; createdAt: string }[]>()
    .notNull()
    .default([]),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const notifications = pgTable('notifications', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  body: text('body').notNull(),
  type: text('type').notNull().default('order'),
  isRead: boolean('is_read').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const loyaltyTransactions = pgTable('loyalty_transactions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  pointsDelta: integer('points_delta').notNull(),
  description: text('description').notNull(),
  orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const adminAccounts = pgTable(
  'admin_accounts',
  {
    id: serial('id').primaryKey(),
    email: text('email').notNull().unique(),
    username: text('username').notNull().unique(),
    fullName: text('full_name').notNull(),
    passwordHash: text('password_hash').notNull(),
    role: text('role').notNull().default('admin'), // super_admin | admin | operations | finance | support
    permissionsJson: jsonb('permissions_json').$type<string[]>().notNull().default([]),
    twoFactorEnabled: boolean('two_factor_enabled').notNull().default(false),
    twoFactorSecret: text('two_factor_secret'),
    mustChangePassword: boolean('must_change_password').notNull().default(false),
    passwordChangedAt: timestamp('password_changed_at'),
    isActive: boolean('is_active').notNull().default(true),
    lastLoginAt: timestamp('last_login_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('admin_accounts_email_idx').on(table.email)]
);

export const adminSessions = pgTable(
  'admin_sessions',
  {
    id: serial('id').primaryKey(),
    adminId: integer('admin_id')
      .references(() => adminAccounts.id, { onDelete: 'cascade' })
      .notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    ipAddress: text('ip_address').default(''),
    userAgent: text('user_agent').default(''),
    expiresAt: timestamp('expires_at').notNull(),
    revokedAt: timestamp('revoked_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('admin_sessions_admin_idx').on(table.adminId)]
);

export const adminLoginAttempts = pgTable('admin_login_attempts', {
  id: serial('id').primaryKey(),
  identifier: text('identifier').notNull().unique(),
  ipAddress: text('ip_address').default(''),
  failedCount: integer('failed_count').notNull().default(0),
  lockedUntil: timestamp('locked_until'),
  lastAttemptAt: timestamp('last_attempt_at').defaultNow().notNull(),
});

export const platformSettings = pgTable('platform_settings', {
  id: serial('id').primaryKey(),
  platformName: text('platform_name').notNull().default('Food Express'),
  logoUrl: text('logo_url').default(''),
  primaryColor: text('primary_color').notNull().default('#E21B70'),
  accentColor: text('accent_color').notNull().default('#18181B'),
  contactEmail: text('contact_email').notNull().default('hello@foodexpress.bd'),
  contactPhone: text('contact_phone').notNull().default('+880 9612-345678'),
  supportEmail: text('support_email').notNull().default('support@foodexpress.bd'),
  supportPhone: text('support_phone').notNull().default('+880 9612-345679'),
  supportHours: text('support_hours').notNull().default('24/7 Live Support'),
  businessAddress: text('business_address').notNull().default('Level 9, Gulshan Avenue, Dhaka 1212'),
  currencySymbol: text('currency_symbol').notNull().default('৳'),
  defaultMinOrder: doublePrecision('default_min_order').notNull().default(150),
  defaultDeliveryFee: doublePrecision('default_delivery_fee').notNull().default(45),
  serviceCharge: doublePrecision('service_charge').notNull().default(15),
  platformFeePercent: doublePrecision('platform_fee_percent').notNull().default(2),
  taxPercent: doublePrecision('tax_percent').notNull().default(5),
  defaultDeliveryRadiusKm: doublePrecision('default_delivery_radius_km').notNull().default(6),
  enabledPaymentMethodsJson: jsonb('enabled_payment_methods_json')
    .$type<string[]>()
    .notNull()
    .default(['cod', 'bkash', 'nagad', 'card', 'wallet']),
  featuresJson: jsonb('features_json')
    .$type<{
      aiConcierge: boolean;
      scheduledDelivery: boolean;
      walletEnabled: boolean;
      reviewsEnabled: boolean;
      locationPromptEnabled: boolean;
      twoFactorRequiredForAdmins: boolean;
    }>()
    .notNull()
    .default({
      aiConcierge: true,
      scheduledDelivery: true,
      walletEnabled: true,
      reviewsEnabled: true,
      locationPromptEnabled: true,
      twoFactorRequiredForAdmins: false,
    }),
  sessionTimeoutMinutes: integer('session_timeout_minutes').notNull().default(480),
  maxLoginAttempts: integer('max_login_attempts').notNull().default(5),
  lockoutMinutes: integer('lockout_minutes').notNull().default(15),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const riderPayouts = pgTable('rider_payouts', {
  id: serial('id').primaryKey(),
  riderId: integer('rider_id')
    .references(() => riders.id, { onDelete: 'cascade' })
    .notNull(),
  periodLabel: text('period_label').notNull(),
  deliveriesCount: integer('deliveries_count').notNull().default(0),
  grossEarnings: doublePrecision('gross_earnings').notNull().default(0),
  commissionDeducted: doublePrecision('commission_deducted').notNull().default(0),
  netPayout: doublePrecision('net_payout').notNull().default(0),
  status: text('status').notNull().default('scheduled'), // scheduled | processing | paid
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  adminId: integer('admin_id').references(() => adminAccounts.id, { onDelete: 'set null' }),
  actorUid: text('actor_uid').notNull(),
  actorRole: text('actor_role').notNull(),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').notNull(),
  previousValueJson: jsonb('previous_value_json').$type<Record<string, unknown> | null>(),
  newValueJson: jsonb('new_value_json').$type<Record<string, unknown> | null>(),
  ipAddress: text('ip_address').default(''),
  detailsJson: jsonb('details_json').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ============================================================================
// FOOD EXPRESS V2 – 23 ADVANCED ECOSYSTEM TABLES
// ============================================================================

export const groupOrders = pgTable('group_orders', {
  id: serial('id').primaryKey(),
  shareCode: text('share_code').notNull().unique(),
  hostUserId: integer('host_user_id').references(() => users.id, { onDelete: 'set null' }),
  hostName: text('host_name').notNull(),
  restaurantId: integer('restaurant_id')
    .references(() => restaurants.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  budgetLimit: doublePrecision('budget_limit').notNull().default(3000),
  deadlineAt: text('deadline_at').notNull().default('Today, 8:00 PM'),
  paymentResponsibility: text('payment_responsibility').notNull().default('host_pays'), // host_pays | split_equal | pay_own
  status: text('status').notNull().default('open'), // open | locked | ordered | cancelled
  orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const groupOrderMembers = pgTable('group_order_members', {
  id: serial('id').primaryKey(),
  groupOrderId: integer('group_order_id')
    .references(() => groupOrders.id, { onDelete: 'cascade' })
    .notNull(),
  memberName: text('member_name').notNull(),
  memberEmail: text('member_email').default(''),
  itemsJson: jsonb('items_json')
    .$type<{ foodItemId: number; name: string; price: number; quantity: number }[]>()
    .notNull()
    .default([]),
  subtotal: doublePrecision('subtotal').notNull().default(0),
  isReady: boolean('is_ready').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const rewardRules = pgTable('reward_rules', {
  id: serial('id').primaryKey(),
  pointsPer100Bdt: integer('points_per_100_bdt').notNull().default(10),
  bdtPer100Points: doublePrecision('bdt_per_100_points').notNull().default(25),
  referralBonusPoints: integer('referral_bonus_points').notNull().default(150),
  bronzeMin: integer('bronze_min').notNull().default(0),
  silverMin: integer('silver_min').notNull().default(500),
  goldMin: integer('gold_min').notNull().default(1500),
  platinumMin: integer('platinum_min').notNull().default(4000),
  goldFreeDeliveryMin: doublePrecision('gold_free_delivery_min').notNull().default(400),
  platinumCashbackPercent: doublePrecision('platinum_cashback_percent').notNull().default(5),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const dynamicPricingRules = pgTable('dynamic_pricing_rules', {
  id: serial('id').primaryKey(),
  restaurantId: integer('restaurant_id')
    .references(() => restaurants.id, { onDelete: 'cascade' })
    .notNull(),
  foodItemId: integer('food_item_id').references(() => foodItems.id, { onDelete: 'cascade' }),
  ruleName: text('rule_name').notNull(),
  ruleType: text('rule_type').notNull().default('time_of_day'), // time_of_day | demand | promo | availability
  adjustmentPercent: doublePrecision('adjustment_percent').notNull().default(-10),
  minAllowedPercent: doublePrecision('min_allowed_percent').notNull().default(-30),
  maxAllowedPercent: doublePrecision('max_allowed_percent').notNull().default(15),
  activeHours: text('active_hours').notNull().default('12:00 PM – 3:00 PM'),
  isApprovedByAdmin: boolean('is_approved_by_admin').notNull().default(true),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const priceHistory = pgTable('price_history', {
  id: serial('id').primaryKey(),
  foodItemId: integer('food_item_id')
    .references(() => foodItems.id, { onDelete: 'cascade' })
    .notNull(),
  previousPrice: doublePrecision('previous_price').notNull(),
  newPrice: doublePrecision('new_price').notNull(),
  reason: text('reason').notNull(),
  changedBy: text('changed_by').notNull().default('partner'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const inventoryItems = pgTable('inventory_items', {
  id: serial('id').primaryKey(),
  restaurantId: integer('restaurant_id').references(() => restaurants.id, { onDelete: 'cascade' }),
  ownerScope: text('owner_scope').notNull().default('restaurant'), // restaurant | mart
  ingredientName: text('ingredient_name').notNull(),
  category: text('category').notNull().default('Fresh Produce'),
  stockQuantity: doublePrecision('stock_quantity').notNull().default(0),
  unit: text('unit').notNull().default('kg'),
  purchasePrice: doublePrecision('purchase_price').notNull().default(0),
  supplierName: text('supplier_name').notNull().default('Dhaka Fresh Wholesale'),
  expiryDate: text('expiry_date').notNull().default('2026-12-30'),
  minStockLevel: doublePrecision('min_stock_level').notNull().default(5),
  wastageQuantity: doublePrecision('wastage_quantity').notNull().default(0),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const inventoryMovements = pgTable('inventory_movements', {
  id: serial('id').primaryKey(),
  inventoryItemId: integer('inventory_item_id')
    .references(() => inventoryItems.id, { onDelete: 'cascade' })
    .notNull(),
  movementType: text('movement_type').notNull(), // purchase | consumption | wastage | adjustment
  quantityDelta: doublePrecision('quantity_delta').notNull(),
  note: text('note').default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const recipes = pgTable('recipes', {
  id: serial('id').primaryKey(),
  foodItemId: integer('food_item_id')
    .references(() => foodItems.id, { onDelete: 'cascade' })
    .notNull(),
  inventoryItemId: integer('inventory_item_id')
    .references(() => inventoryItems.id, { onDelete: 'cascade' })
    .notNull(),
  quantityRequired: doublePrecision('quantity_required').notNull().default(0.25),
});

export const fraudAlerts = pgTable('fraud_alerts', {
  id: serial('id').primaryKey(),
  orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  alertType: text('alert_type').notNull(), // high_value_cod | repeated_cancel | coupon_abuse | refund_spike | fake_review
  riskScore: integer('risk_score').notNull().default(55),
  riskLevel: text('risk_level').notNull().default('medium'), // low | medium | high
  indicatorsJson: jsonb('indicators_json').$type<string[]>().notNull().default([]),
  explanation: text('explanation').notNull(),
  status: text('status').notNull().default('open'), // open | investigating | resolved | dismissed
  adminNote: text('admin_note').default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const aiUsageLogs = pgTable('ai_usage_logs', {
  id: serial('id').primaryKey(),
  serviceName: text('service_name').notNull(),
  actorRole: text('actor_role').notNull().default('customer'),
  promptSummary: text('prompt_summary').notNull(),
  status: text('status').notNull().default('success'),
  latencyMs: integer('latency_ms').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const martProducts = pgTable('mart_products', {
  id: serial('id').primaryKey(),
  vendorName: text('vendor_name').notNull().default('Food Express Mart Gulshan'),
  category: text('category').notNull(), // Fresh vegetables | Fruits | Meat | Fish | Dairy | Snacks | Beverages | Bakery | Household essentials | Daily groceries
  name: text('name').notNull(),
  description: text('description').notNull(),
  imageUrl: text('image_url').notNull(),
  price: doublePrecision('price').notNull(),
  discountPercent: doublePrecision('discount_percent').notNull().default(0),
  unit: text('unit').notNull().default('1 kg'),
  variationsJson: jsonb('variations_json')
    .$type<{ label: string; price: number }[]>()
    .notNull()
    .default([]),
  stockQuantity: integer('stock_quantity').notNull().default(40),
  isAvailable: boolean('is_available').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const martOrders = pgTable('mart_orders', {
  id: serial('id').primaryKey(),
  orderNumber: text('order_number').notNull().unique(),
  customerId: integer('customer_id').references(() => users.id, { onDelete: 'set null' }),
  customerName: text('customer_name').notNull().default('Customer'),
  itemsJson: jsonb('items_json')
    .$type<{ productId: number; name: string; variation: string; price: number; quantity: number }[]>()
    .notNull()
    .default([]),
  deliveryAddress: text('delivery_address').notNull(),
  deliveryArea: text('delivery_area').notNull().default('Gulshan'),
  scheduledSlot: text('scheduled_slot').notNull().default('Express 30–45 min'),
  paymentMethod: text('payment_method').notNull().default('cod'),
  subtotal: doublePrecision('subtotal').notNull(),
  deliveryFee: doublePrecision('delivery_fee').notNull().default(40),
  totalAmount: doublePrecision('total_amount').notNull(),
  status: text('status').notNull().default('placed'), // placed | packing | out_for_delivery | delivered | cancelled
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const corporateAccounts = pgTable('corporate_accounts', {
  id: serial('id').primaryKey(),
  companyName: text('company_name').notNull(),
  contactName: text('contact_name').notNull(),
  contactEmail: text('contact_email').notNull(),
  contactPhone: text('contact_phone').notNull(),
  billingType: text('billing_type').notNull().default('monthly_invoice'), // prepaid | monthly_invoice
  monthlyBudget: doublePrecision('monthly_budget').notNull().default(150000),
  departmentsJson: jsonb('departments_json').$type<string[]>().notNull().default(['Engineering', 'Operations', 'Sales']),
  employeesJson: jsonb('employees_json')
    .$type<{ name: string; email: string; department: string; dailyLimit: number }[]>()
    .notNull()
    .default([]),
  status: text('status').notNull().default('approved'), // pending | approved
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const cateringOrders = pgTable('catering_orders', {
  id: serial('id').primaryKey(),
  corporateAccountId: integer('corporate_account_id').references(() => corporateAccounts.id, {
    onDelete: 'cascade',
  }),
  companyName: text('company_name').notNull(),
  restaurantId: integer('restaurant_id').references(() => restaurants.id, { onDelete: 'set null' }),
  restaurantName: text('restaurant_name').notNull(),
  department: text('department').notNull().default('All Staff'),
  headcount: integer('headcount').notNull().default(25),
  mealPlan: text('meal_plan').notNull(),
  recurringSchedule: text('recurring_schedule').notNull().default('Mon–Thu Lunch (1:00 PM)'),
  budgetPerHead: doublePrecision('budget_per_head').notNull().default(320),
  totalAmount: doublePrecision('total_amount').notNull(),
  status: text('status').notNull().default('quoted'), // quoted | approved | scheduled | delivered
  invoiceNumber: text('invoice_number').notNull(),
  paymentStatus: text('payment_status').notNull().default('invoiced'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const eventBookings = pgTable('event_bookings', {
  id: serial('id').primaryKey(),
  bookingNumber: text('booking_number').notNull().unique(),
  customerId: integer('customer_id').references(() => users.id, { onDelete: 'set null' }),
  customerName: text('customer_name').notNull(),
  contactPhone: text('contact_phone').notNull(),
  eventType: text('event_type').notNull(), // Wedding | Birthday | Corporate Event | Meeting | Party | Family Gathering
  eventDate: text('event_date').notNull(),
  eventTime: text('event_time').notNull(),
  location: text('location').notNull(),
  guestCount: integer('guest_count').notNull().default(80),
  foodPreferences: text('food_preferences').notNull(),
  budget: doublePrecision('budget').notNull(),
  requirements: text('requirements').default(''),
  quotationsJson: jsonb('quotations_json')
    .$type<{ providerName: string; pricePerGuest: number; totalPrice: number; menuSummary: string; createdAt: string }[]>()
    .notNull()
    .default([]),
  selectedQuoteIndex: integer('selected_quote_index'),
  depositAmount: doublePrecision('deposit_amount').notNull().default(0),
  paymentStatus: text('payment_status').notNull().default('unpaid'), // unpaid | deposit_paid | paid
  status: text('status').notNull().default('requested'), // requested | quoted | confirmed | completed
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const platformExpenses = pgTable('platform_expenses', {
  id: serial('id').primaryKey(),
  category: text('category').notNull(), // rider_subsidy | marketing | payment_gateway | support_ops | cloud_infra
  description: text('description').notNull(),
  amount: doublePrecision('amount').notNull(),
  periodDate: text('period_date').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const foodRescueListings = pgTable('food_rescue_listings', {
  id: serial('id').primaryKey(),
  restaurantId: integer('restaurant_id')
    .references(() => restaurants.id, { onDelete: 'cascade' })
    .notNull(),
  restaurantName: text('restaurant_name').notNull(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  imageUrl: text('image_url').notNull(),
  originalPrice: doublePrecision('original_price').notNull(),
  discountedPrice: doublePrecision('discounted_price').notNull(),
  availableQuantity: integer('available_quantity').notNull().default(5),
  fulfillmentType: text('fulfillment_type').notNull().default('both'), // pickup | delivery | both
  allergens: text('allergens').notNull().default('Contains dairy, gluten'),
  safetyChecked: boolean('safety_checked').notNull().default(true),
  expiresAt: timestamp('expires_at').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const foodRescueOrders = pgTable('food_rescue_orders', {
  id: serial('id').primaryKey(),
  orderNumber: text('order_number').notNull().unique(),
  listingId: integer('listing_id')
    .references(() => foodRescueListings.id, { onDelete: 'cascade' })
    .notNull(),
  customerId: integer('customer_id').references(() => users.id, { onDelete: 'set null' }),
  customerName: text('customer_name').notNull(),
  quantity: integer('quantity').notNull().default(1),
  fulfillmentType: text('fulfillment_type').notNull().default('pickup'),
  totalAmount: doublePrecision('total_amount').notNull(),
  status: text('status').notNull().default('confirmed'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ============================================================================
// REAL-WORLD PLACES, ROUTING, PRICING & DECIMAL FINANCIAL LEDGER TABLES
// ============================================================================

export const restaurantLocations = pgTable(
  'restaurant_locations',
  {
    id: serial('id').primaryKey(),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull(),
    googlePlaceId: text('google_place_id'),
    formattedAddress: text('formatted_address').notNull(),
    division: text('division').default(''),
    district: text('district').default(''),
    thana: text('thana').default(''),
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
    mapsUri: text('maps_uri').default(''),
    openingHoursJson: jsonb('opening_hours_json').$type<string[]>().notNull().default([]),
    isVerified: boolean('is_verified').notNull().default(false),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('rest_loc_restaurant_idx').on(table.restaurantId)]
);

export const restaurantVerification = pgTable(
  'restaurant_verification',
  {
    id: serial('id').primaryKey(),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    contactedAt: timestamp('contacted_at'),
    ownerConsentObtained: boolean('owner_consent_obtained').notNull().default(false),
    consentNotes: text('consent_notes').default(''),
    tradeLicenseNumber: text('trade_license_number').default(''),
    menuVerified: boolean('menu_verified').notNull().default(false),
    pricesVerified: boolean('prices_verified').notNull().default(false),
    verificationStatus: text('verification_status').notNull().default('pending'), // pending | in_review | verified | rejected
    verifiedByAdminId: integer('verified_by_admin_id').references(() => adminAccounts.id, {
      onDelete: 'set null',
    }),
    verifiedAt: timestamp('verified_at'),
    notes: text('notes').default(''),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('rest_ver_status_idx').on(table.verificationStatus)]
);

export const restaurantPartnerships = pgTable('restaurant_partnerships', {
  id: serial('id').primaryKey(),
  restaurantId: integer('restaurant_id')
    .references(() => restaurants.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  commissionPercent: numeric('commission_percent', { precision: 5, scale: 2 }).notNull().default('18.00'),
  contractualDeductionPercent: numeric('contractual_deduction_percent', { precision: 5, scale: 2 })
    .notNull()
    .default('0.00'),
  settlementCycle: text('settlement_cycle').notNull().default('weekly'), // weekly | biweekly | monthly
  allowOwnerMenuEdit: boolean('allow_owner_menu_edit').notNull().default(true),
  allowOwnerPriceEdit: boolean('allow_owner_price_edit').notNull().default(false),
  status: text('status').notNull().default('pending'), // pending | active | paused | terminated
  approvedByAdminId: integer('approved_by_admin_id').references(() => adminAccounts.id, {
    onDelete: 'set null',
  }),
  approvedAt: timestamp('approved_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const deliveryPricingRules = pgTable('delivery_pricing_rules', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().default('Standard Delivery Tariff'),
  zoneId: integer('zone_id').references(() => deliveryZones.id, { onDelete: 'set null' }),
  baseDeliveryFee: numeric('base_delivery_fee', { precision: 10, scale: 2 }).notNull().default('40.00'),
  perKmRate: numeric('per_km_rate', { precision: 10, scale: 2 }).notNull().default('12.00'),
  minDeliveryFee: numeric('min_delivery_fee', { precision: 10, scale: 2 }).notNull().default('30.00'),
  maxDeliveryFee: numeric('max_delivery_fee', { precision: 10, scale: 2 }).notNull().default('180.00'),
  freeDeliveryThreshold: numeric('free_delivery_threshold', { precision: 10, scale: 2 })
    .notNull()
    .default('1200.00'),
  zoneSurcharge: numeric('zone_surcharge', { precision: 10, scale: 2 }).notNull().default('0.00'),
  riderBasePay: numeric('rider_base_pay', { precision: 10, scale: 2 }).notNull().default('35.00'),
  riderPerKmRate: numeric('rider_per_km_rate', { precision: 10, scale: 2 }).notNull().default('8.00'),
  isActive: boolean('is_active').notNull().default(true),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const locationRecords = pgTable(
  'location_records',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    actorRole: text('actor_role').notNull().default('customer'), // customer | rider | admin
    source: text('source').notNull().default('browser_gps'), // browser_gps | manual_search | map_pin | saved_address
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
    accuracyMeters: doublePrecision('accuracy_meters'),
    formattedAddress: text('formatted_address').default(''),
    googlePlaceId: text('google_place_id'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('location_records_user_idx').on(table.userId)]
);

export const routeCalculations = pgTable(
  'route_calculations',
  {
    id: serial('id').primaryKey(),
    orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
    routeType: text('route_type').notNull().default('restaurant_to_customer'), // restaurant_to_customer | rider_to_restaurant | rider_to_customer
    originLat: doublePrecision('origin_lat').notNull(),
    originLng: doublePrecision('origin_lng').notNull(),
    destLat: doublePrecision('dest_lat').notNull(),
    destLng: doublePrecision('dest_lng').notNull(),
    distanceMeters: integer('distance_meters').notNull(),
    distanceKm: numeric('distance_km', { precision: 10, scale: 3 }).notNull(),
    durationSeconds: integer('duration_seconds').notNull(),
    durationMins: integer('duration_mins').notNull(),
    trafficAware: boolean('traffic_aware').notNull().default(true),
    encodedPolyline: text('encoded_polyline').default(''),
    provider: text('provider').notNull().default('google_routes_api'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('route_calc_order_idx').on(table.orderId)]
);

export const commissionRecords = pgTable(
  'commission_records',
  {
    id: serial('id').primaryKey(),
    orderId: integer('order_id')
      .references(() => orders.id, { onDelete: 'cascade' })
      .notNull(),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull(),
    foodSubtotal: numeric('food_subtotal', { precision: 12, scale: 2 }).notNull(),
    restaurantFundedDiscount: numeric('restaurant_funded_discount', { precision: 12, scale: 2 })
      .notNull()
      .default('0.00'),
    platformFundedDiscount: numeric('platform_funded_discount', { precision: 12, scale: 2 })
      .notNull()
      .default('0.00'),
    commissionableSales: numeric('commissionable_sales', { precision: 12, scale: 2 }).notNull(),
    commissionPercent: numeric('commission_percent', { precision: 5, scale: 2 }).notNull(),
    commissionAmount: numeric('commission_amount', { precision: 12, scale: 2 }).notNull(),
    contractualDeductions: numeric('contractual_deductions', { precision: 12, scale: 2 })
      .notNull()
      .default('0.00'),
    netRestaurantSettlement: numeric('net_restaurant_settlement', { precision: 12, scale: 2 }).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('comm_rec_order_idx').on(table.orderId),
    index('comm_rec_rest_idx').on(table.restaurantId),
  ]
);

export const financialTransactions = pgTable(
  'financial_transactions',
  {
    id: serial('id').primaryKey(),
    transactionRef: text('transaction_ref').notNull().unique(),
    orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
    checkoutSessionId: integer('checkout_session_id').references(() => checkoutSessions.id, {
      onDelete: 'set null',
    }),
    restaurantId: integer('restaurant_id').references(() => restaurants.id, { onDelete: 'set null' }),
    riderId: integer('rider_id').references(() => riders.id, { onDelete: 'set null' }),
    refundId: integer('refund_id').references(() => refunds.id, { onDelete: 'set null' }),
    entryType: text('entry_type').notNull(), // customer_payment | restaurant_commission | restaurant_settlement | rider_earning | delivery_fee_revenue | service_fee_revenue | gateway_fee | platform_discount | refund_platform | refund_restaurant | operating_expense
    direction: text('direction').notNull().default('credit'), // credit | debit
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    currency: text('currency').notNull().default('BDT'),
    fundingSource: text('funding_source').notNull().default('platform'), // customer | platform | restaurant
    description: text('description').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('fin_tx_order_idx').on(table.orderId),
    index('fin_tx_type_idx').on(table.entryType),
  ]
);

export const dataMigrationBackups = pgTable('data_migration_backups', {
  id: serial('id').primaryKey(),
  migrationKey: text('migration_key').notNull(),
  tableName: text('table_name').notNull(),
  rowCount: integer('row_count').notNull().default(0),
  snapshotJson: jsonb('snapshot_json').$type<unknown[]>().notNull().default([]),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ============================================================================
// CONSOLIDATED SUPER ADMIN CONTROL CENTER TABLES (ORDERS, RIDERS, VOUCHERS, PARTNERS)
// ============================================================================

export const adminNotifications = pgTable(
  'admin_notifications',
  {
    id: serial('id').primaryKey(),
    category: text('category').notNull().default('new_order'), // new_order | rider_alert | partner_application | refund_request | system
    title: text('title').notNull(),
    body: text('body').notNull(),
    orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
    orderNumber: text('order_number'),
    entityType: text('entity_type').default('order'),
    entityId: text('entity_id').default(''),
    payloadJson: jsonb('payload_json').$type<Record<string, unknown>>().notNull().default({}),
    isRead: boolean('is_read').notNull().default(false),
    readAt: timestamp('read_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('admin_notif_read_idx').on(table.isRead),
    index('admin_notif_cat_idx').on(table.category),
  ]
);

export const riderAssignments = pgTable(
  'rider_assignments',
  {
    id: serial('id').primaryKey(),
    orderId: integer('order_id')
      .references(() => orders.id, { onDelete: 'cascade' })
      .notNull(),
    riderId: integer('rider_id')
      .references(() => riders.id, { onDelete: 'cascade' })
      .notNull(),
    assignedByAdminId: integer('assigned_by_admin_id').references(() => adminAccounts.id, {
      onDelete: 'set null',
    }),
    action: text('action').notNull().default('assigned'), // assigned | reassigned | accepted | rejected | unassigned | cancelled
    status: text('status').notNull().default('pending_acceptance'), // pending_acceptance | accepted | rejected | cancelled | completed
    overrideReason: text('override_reason').default(''),
    distanceToPickupKm: numeric('distance_to_pickup_km', { precision: 10, scale: 3 }),
    estimatedTravelMins: integer('estimated_travel_mins'),
    respondedAt: timestamp('responded_at'),
    expiresAt: timestamp('expires_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('rider_assign_order_idx').on(table.orderId),
    index('rider_assign_rider_idx').on(table.riderId),
  ]
);

export const riderAttendance = pgTable(
  'rider_attendance',
  {
    id: serial('id').primaryKey(),
    riderId: integer('rider_id')
      .references(() => riders.id, { onDelete: 'cascade' })
      .notNull(),
    shiftDate: text('shift_date').notNull(), // YYYY-MM-DD
    shiftName: text('shift_name').notNull().default('Full Day Shift'),
    checkInAt: timestamp('check_in_at'),
    checkOutAt: timestamp('check_out_at'),
    status: text('status').notNull().default('scheduled'), // scheduled | present | absent | late | on_leave
    notes: text('notes').default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('rider_att_rider_idx').on(table.riderId)]
);

export const paymentVouchers = pgTable(
  'payment_vouchers',
  {
    id: serial('id').primaryKey(),
    voucherNumber: text('voucher_number').notNull().unique(),
    partnerType: text('partner_type').notNull(), // rider | restaurant | mart_vendor | business_partner
    partnerId: integer('partner_id').notNull(),
    partnerName: text('partner_name').notNull(),
    periodLabel: text('period_label').notNull(),
    grossAmount: numeric('gross_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    deliveryPayments: numeric('delivery_payments', { precision: 12, scale: 2 }).notNull().default('0.00'),
    incentivesAndBonuses: numeric('incentives_and_bonuses', { precision: 12, scale: 2 }).notNull().default('0.00'),
    tipsAmount: numeric('tips_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    adjustmentsAmount: numeric('adjustments_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    deductionsAndPenalties: numeric('deductions_and_penalties', { precision: 12, scale: 2 }).notNull().default('0.00'),
    commissionAmount: numeric('commission_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    netPayableAmount: numeric('net_payable_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    paymentMethod: text('payment_method').notNull().default('bank_transfer'), // bank_transfer | bkash | nagad | cash
    payoutDestination: text('payout_destination').default(''),
    paymentReference: text('payment_reference').notNull().unique(),
    status: text('status').notNull().default('pending'), // pending | approved | paid | failed | void
    sourceRecordIdsJson: jsonb('source_record_ids_json').$type<number[]>().notNull().default([]),
    approvedByAdminId: integer('approved_by_admin_id').references(() => adminAccounts.id, { onDelete: 'set null' }),
    approvedAt: timestamp('approved_at'),
    paidByAdminId: integer('paid_by_admin_id').references(() => adminAccounts.id, { onDelete: 'set null' }),
    paidAt: timestamp('paid_at'),
    notes: text('notes').default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('vouchers_partner_idx').on(table.partnerType, table.partnerId),
    index('vouchers_status_idx').on(table.status),
  ]
);

export const partnerCategories = pgTable('partner_categories', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  description: text('description').default(''),
  isEnabled: boolean('is_enabled').notNull().default(true),
  regulatoryNote: text('regulatory_note').default(''),
  defaultCommissionPercent: numeric('default_commission_percent', { precision: 5, scale: 2 })
    .notNull()
    .default('15.00'),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const partnerApplications = pgTable(
  'partner_applications',
  {
    id: serial('id').primaryKey(),
    applicationNumber: text('application_number').notNull().unique(),
    partnerType: text('partner_type').notNull(), // restaurant | rider | mart_vendor | grocery | pharmacy | bakery | flower_shop | electronics | other
    applicantName: text('applicant_name').notNull(),
    businessName: text('business_name').default(''),
    phone: text('phone').notNull(),
    email: text('email').default(''),
    address: text('address').notNull(),
    zoneName: text('zone_name').default(''),
    documentsJson: jsonb('documents_json')
      .$type<{ docType: string; docNumber: string; url?: string; verified?: boolean }[]>()
      .notNull()
      .default([]),
    vehicleInfoJson: jsonb('vehicle_info_json')
      .$type<{ vehicleType?: string; vehicleNumber?: string; nationalId?: string; emergencyContact?: string } | null>(),
    verificationStatus: text('verification_status').notNull().default('unverified'), // unverified | under_review | verified | rejected
    status: text('status').notNull().default('pending'), // pending | info_requested | approved | rejected | suspended
    adminNotes: text('admin_notes').default(''),
    reviewedByAdminId: integer('reviewed_by_admin_id').references(() => adminAccounts.id, { onDelete: 'set null' }),
    reviewedAt: timestamp('reviewed_at'),
    linkedEntityId: integer('linked_entity_id'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('partner_app_type_idx').on(table.partnerType),
    index('partner_app_status_idx').on(table.status),
  ]
);

export const martVendors = pgTable('mart_vendors', {
  id: serial('id').primaryKey(),
  vendorCode: text('vendor_code').notNull().unique(),
  categorySlug: text('category_slug').notNull().default('mart_vendor'), // mart_vendor | grocery | pharmacy | bakery | flower_shop | electronics | other
  storeName: text('store_name').notNull(),
  ownerName: text('owner_name').notNull(),
  phone: text('phone').notNull(),
  email: text('email').default(''),
  address: text('address').notNull(),
  area: text('area').notNull().default(''),
  operatingHours: text('operating_hours').notNull().default('8:00 AM – 10:00 PM'),
  commissionPercent: numeric('commission_percent', { precision: 5, scale: 2 }).notNull().default('12.00'),
  status: text('status').notNull().default('pending'), // pending | approved | active | suspended | rejected
  isVerified: boolean('is_verified').notNull().default(false),
  rating: doublePrecision('rating').notNull().default(0),
  reviewCount: integer('review_count').notNull().default(0),
  bankName: text('bank_name').default(''),
  mfsProvider: text('mfs_provider').default(''),
  payoutAccountNumber: text('payout_account_number').default(''),
  documentsJson: jsonb('documents_json')
    .$type<{ docType: string; docNumber: string; verified?: boolean }[]>()
    .notNull()
    .default([]),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const partnerDocuments = pgTable(
  'partner_documents',
  {
    id: serial('id').primaryKey(),
    partnerType: text('partner_type').notNull(), // restaurant | rider | mart_vendor | business_partner
    partnerId: integer('partner_id').notNull(),
    documentType: text('document_type').notNull(), // trade_license | nid | driving_license | food_safety | tin | pharmacy_license | other
    documentNumber: text('document_number').notNull(),
    fileUrl: text('file_url').default(''),
    status: text('status').notNull().default('pending'), // pending | verified | rejected
    verifiedByAdminId: integer('verified_by_admin_id').references(() => adminAccounts.id, { onDelete: 'set null' }),
    verifiedAt: timestamp('verified_at'),
    notes: text('notes').default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('partner_doc_partner_idx').on(table.partnerType, table.partnerId)]
);

export const restaurantsRelations = relations(restaurants, ({ many }) => ({
  items: many(foodItems),
  reviews: many(reviews),
  orders: many(orders),
}));

export const foodItemsRelations = relations(foodItems, ({ one, many }) => ({
  restaurant: one(restaurants, {
    fields: [foodItems.restaurantId],
    references: [restaurants.id],
  }),
  variants: many(foodVariants),
  addons: many(foodAddons),
}));

export const ordersRelations = relations(orders, ({ one, many }) => ({
  restaurant: one(restaurants, {
    fields: [orders.restaurantId],
    references: [restaurants.id],
  }),
  rider: one(riders, {
    fields: [orders.riderId],
    references: [riders.id],
  }),
  items: many(orderItems),
  statusHistory: many(orderStatusHistory),
}));
