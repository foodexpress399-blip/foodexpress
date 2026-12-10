export type UserRole = 'customer' | 'restaurant_owner' | 'rider' | 'admin' | 'support';

export type OrderStatus =
  | 'placed'
  | 'confirmed'
  | 'preparing'
  | 'ready'
  | 'rider_assigned'
  | 'rider_accepted'
  | 'picked_up'
  | 'on_the_way'
  | 'delivered'
  | 'restaurant_rejected'
  | 'customer_cancelled'
  | 'admin_cancelled'
  | 'rider_rejected'
  | 'delivery_failed'
  | 'refund_requested'
  | 'refund_processing'
  | 'refunded'
  | 'cancelled';

export type RiderStatus =
  | 'available'
  | 'assigned'
  | 'arrived_at_restaurant'
  | 'picked_up'
  | 'delivering'
  | 'delivered'
  | 'offline';

export type PaymentMethod = 'cod' | 'bkash' | 'nagad' | 'card' | 'wallet';
export type PaymentStatus = 'pending' | 'processing' | 'paid' | 'failed' | 'refunded';

export interface FoodCategory {
  id: number;
  name: string;
  slug: string;
  imageUrl: string | null;
  sortOrder: number;
}

export interface FoodVariant {
  id: number;
  foodItemId: number;
  name: string;
  priceDelta: number;
  isDefault: boolean;
}

export interface FoodAddon {
  id: number;
  foodItemId: number;
  name: string;
  price: number;
  isAvailable: boolean;
}

export interface FoodItem {
  id: number;
  restaurantId: number;
  restaurantName?: string;
  categoryId: number | null;
  menuSection: string;
  name: string;
  description: string;
  imageUrl: string;
  basePrice: number;
  discountPercent?: number;
  isAvailable: boolean;
  isTrending: boolean;
  isFeatured?: boolean;
  prepTimeMins: number;
  calories: number | null;
  isVeg: boolean;
  variants?: FoodVariant[];
  addons?: FoodAddon[];
}

export interface Restaurant {
  id: number;
  ownerUserId: number | null;
  name: string;
  slug: string;
  description: string;
  logoText: string;
  logoUrl?: string | null;
  coverImageUrl: string;
  ownerName?: string;
  ownerPhone?: string;
  ownerEmail?: string;
  cuisineTypes: string[];
  address: string;
  division?: string;
  district?: string;
  area: string;
  lat: number;
  lng: number;
  phone: string;
  rating: number;
  reviewCount: number;
  avgPrepTimeMins: number;
  deliveryRadiusKm?: number;
  deliveryFee: number;
  minOrderAmount: number;
  discountLabel: string | null;
  freeDelivery: boolean;
  isOpen: boolean;
  isTemporarilyClosed: boolean;
  isVerified: boolean;
  approvalStatus?: 'approved' | 'pending' | 'rejected' | string;
  isFeatured?: boolean;
  openingHours: string;
  commissionRate: number;
  distanceKm?: number;
  withinCoverage?: boolean;
  googlePlaceId?: string | null;
  discoverySource?: 'google_places' | 'admin_manual' | string;
  partnershipStatus?: 'discovered' | 'verification_in_progress' | 'partner_active' | 'suspended' | string;
  googleRating?: number | null;
  googleReviewCount?: number;
  websiteUrl?: string | null;
  googleMapsUrl?: string | null;
  isDataVerified?: boolean;
  verification?: RestaurantVerification | null;
}

export interface RestaurantVerification {
  id: number;
  restaurantId: number;
  stepDiscovered: boolean;
  stepReviewed: boolean;
  stepContacted: boolean;
  stepOwnerConsent: boolean;
  stepBusinessVerified: boolean;
  stepPartnerAccountCreated: boolean;
  stepMenuAdded: boolean;
  stepPricesVerified: boolean;
  stepCommissionConfigured: boolean;
  stepActivated: boolean;
  tradeLicenseNumber?: string | null;
  ownerConsentName?: string | null;
  verificationNotes?: string | null;
  status: string;
}

export interface DiscoveredPlace {
  googlePlaceId: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  primaryType: string | null;
  types: string[];
  googleRating: number | null;
  googleReviewCount: number;
  isOpenNow: boolean | null;
  openingHoursText: string[];
  phone: string | null;
  websiteUrl: string | null;
  googleMapsUrl: string | null;
  photoName: string | null;
  photoUrl: string | null;
  linkedPartnerRestaurantId?: number | null;
  partnershipStatus?: 'discovered' | 'verification_in_progress' | 'partner_active' | 'suspended' | string;
}

export interface GeocodeResult {
  formattedAddress: string;
  lat: number;
  lng: number;
  placeId: string | null;
  area: string | null;
  city: string | null;
  country: string | null;
}

export interface DeliveryPricingRule {
  id: number;
  ruleName: string;
  baseFee: string | number;
  includedDistanceKm: number;
  perKmRate: string | number;
  minDeliveryFee: string | number;
  maxDeliveryFee: string | number;
  zoneSurcharge: string | number;
  freeDeliveryThreshold: string | number;
  maxDeliveryRadiusKm: number;
  riderBasePay: string | number;
  riderPerKmPay: string | number;
  isDefault?: boolean;
  isActive: boolean;
}

export interface RouteQuoteResponse {
  routeCalculationId: number;
  route: {
    distanceMeters: number;
    distanceKm: number;
    durationSeconds: number;
    durationMins: number;
    trafficAware: boolean;
    encodedPolyline: string | null;
    provider: string;
  };
  deliveryQuote: {
    roadDistanceKm: number;
    billableDistanceKm: number;
    withinMaxRadius: boolean;
    isFreeDelivery: boolean;
    rawFee: number;
    deliveryFee: number;
    freeDeliveryReason: string | null;
  };
  pricingRule: DeliveryPricingRule;
}

export interface DeliveryZone {
  id: number;
  name: string;
  city: string;
  centerLat: number;
  centerLng: number;
  radiusKm: number;
  baseDeliveryFee: number;
  perKmFee: number;
  minOrderAmount: number;
  taxRate: number;
  isActive: boolean;
}

export interface Coupon {
  id: number;
  code: string;
  title: string;
  description: string;
  discountType: 'percentage' | 'fixed' | 'free_delivery' | string;
  discountValue: number;
  minOrderAmount: number;
  maxDiscount: number;
  restaurantId: number | null;
  firstOrderOnly: boolean;
  isActive: boolean;
  usageCount: number;
}

export interface Promotion {
  id: number;
  title: string;
  subtitle: string;
  badgeText: string;
  couponCode: string | null;
  imageUrl: string;
  targetCategory: string | null;
  isActive: boolean;
}

export interface Review {
  id: number;
  orderId: number | null;
  reviewerName: string;
  restaurantId: number;
  riderId: number | null;
  rating: number;
  riderRating: number | null;
  comment: string;
  createdAt: string;
}

export interface CartItem {
  cartKey: string;
  foodItemId: number;
  restaurantId: number;
  restaurantName: string;
  name: string;
  imageUrl: string;
  basePrice: number;
  variantId?: number;
  variantName?: string;
  variantDelta: number;
  addons: { id: number; name: string; price: number }[];
  quantity: number;
  unitPrice: number;
  specialInstructions: string;
}

export interface OrderItemRecord {
  id: number;
  orderId: number;
  foodItemId: number | null;
  itemName: string;
  variantName: string | null;
  addonsJson: { name: string; price: number }[];
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  specialInstructions: string | null;
}

export interface OrderStatusStep {
  id: number;
  orderId: number;
  status: OrderStatus;
  note: string;
  actorRole: string;
  createdAt: string;
}

export interface Rider {
  id: number;
  userId: number | null;
  riderCode?: string | null;
  fullName: string;
  phone: string;
  email?: string | null;
  profilePhotoUrl?: string | null;
  nationalId?: string | null;
  address?: string | null;
  emergencyContact?: string | null;
  assignedZoneId?: number | null;
  zoneName?: string;
  vehicleType: string;
  vehicleNumber: string;
  status: RiderStatus;
  shiftStatus?: string;
  isVerified: boolean;
  isActive?: boolean;
  approvalStatus?: 'approved' | 'pending' | 'rejected' | 'suspended' | string;
  commissionRate?: number;
  rating: number;
  totalDeliveries: number;
  maxActiveOrders?: number;
  acceptanceRate?: number;
  onTimeRate?: number;
  cancellationRate?: number;
  deliveryAccuracy?: number;
  verifiedComplaints?: number;
  performanceScore?: number;
  bankName?: string | null;
  mfsProvider?: string | null;
  payoutAccountNumber?: string | null;
  joiningDate?: string;
  currentLat: number;
  currentLng: number;
  todayEarnings?: number;
  weeklyEarnings?: number;
  monthlyEarnings?: number;
  lifetimeEarnings?: number;
  pendingEarnings?: number;
  paidEarnings?: number;
}

export interface OrderRecord {
  id: number;
  orderNumber: string;
  customerId: number | null;
  customerName: string;
  restaurantId: number;
  restaurantName?: string;
  restaurantAddress?: string;
  restaurantPhone?: string;
  restaurantLat?: number;
  restaurantLng?: number;
  riderId: number | null;
  rider?: Rider | null;
  riderAssignmentStatus?: 'unassigned' | 'pending_acceptance' | 'accepted' | 'rejected' | 'reassigned' | string;
  status: OrderStatus;
  kitchenStage?: KitchenStage;
  checkoutSessionId?: number | null;
  roadDistanceKm?: string | number | null;
  routeDurationMins?: number | null;
  deliveryAddress: string;
  deliveryArea: string;
  deliveryLat: number;
  deliveryLng: number;
  contactPhone: string;
  deliveryInstructions: string | null;
  isAsap: boolean;
  scheduledFor: string | null;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  subtotal: number;
  deliveryFee: number;
  serviceFee: number;
  taxAmount: number;
  discountAmount: number;
  totalAmount: number;
  commissionAmount?: number;
  riderCostAmount?: number;
  couponCode: string | null;
  deliveryOtp: string;
  estimatedArrivalMins: number;
  fraudRiskFlag: string | null;
  cancelReason?: string | null;
  createdAt: string;
  updatedAt: string;
  items: OrderItemRecord[];
  statusHistory: OrderStatusStep[];
  review?: Review | null;
  payment?: {
    id: number;
    gateway: string;
    transactionRef: string;
    amount: number;
    status: string;
  } | null;
}

export interface SupportMessage {
  id: string;
  sender: string;
  role: string;
  text: string;
  createdAt: string;
}

export interface SupportTicket {
  id: number;
  ticketNumber: string;
  userId: number | null;
  customerName: string;
  orderId: number | null;
  orderNumber?: string | null;
  category: string;
  priority: 'low' | 'medium' | 'high' | 'urgent' | string;
  status: 'open' | 'in_progress' | 'resolved' | 'closed' | string;
  assignedTo: string | null;
  subject: string;
  description: string;
  messagesJson: SupportMessage[];
  createdAt: string;
  updatedAt: string;
}

export interface UserAddress {
  id: number;
  userId: number;
  label: string;
  streetAddress: string;
  division?: string;
  district?: string;
  thana?: string;
  area: string;
  road?: string | null;
  houseNumber?: string | null;
  apartment?: string | null;
  city: string;
  lat: number;
  lng: number;
  instructions: string | null;
  isDefault: boolean;
}

export interface MePayload {
  user: {
    id: number;
    uid: string;
    email: string;
    fullName: string;
    phone: string;
    role: UserRole;
    avatarUrl: string | null;
  };
  profile: {
    walletBalance: number;
    loyaltyPoints: number;
    lifetimePoints?: number;
    membershipTier?: 'Bronze' | 'Silver' | 'Gold' | 'Platinum' | string;
    cashbackEarned?: number;
    dietaryPreferences: string[];
    savedRestaurantIds: number[];
    favoriteItemIds: number[];
    referralCode: string;
  };
  addresses: UserAddress[];
  notifications: {
    id: number;
    title: string;
    body: string;
    type: string;
    isRead: boolean;
    createdAt: string;
  }[];
  loyaltyTransactions: {
    id: number;
    pointsDelta: number;
    description: string;
    createdAt: string;
  }[];
}

export interface PlatformSettings {
  id: number;
  platformName: string;
  logoUrl: string | null;
  primaryColor: string;
  accentColor: string;
  contactEmail: string;
  contactPhone: string;
  supportEmail: string;
  supportPhone: string;
  supportHours: string;
  businessAddress: string;
  currencySymbol: string;
  defaultMinOrder: number;
  defaultDeliveryFee: number;
  serviceCharge: number;
  platformFeePercent: number;
  taxPercent: number;
  defaultDeliveryRadiusKm: number;
  enabledPaymentMethodsJson: string[];
  featuresJson: {
    aiConcierge: boolean;
    scheduledDelivery: boolean;
    walletEnabled: boolean;
    reviewsEnabled: boolean;
    locationPromptEnabled: boolean;
    twoFactorRequiredForAdmins: boolean;
  };
  sessionTimeoutMinutes: number;
  maxLoginAttempts: number;
  lockoutMinutes: number;
}

export interface AdminPrincipal {
  id: number;
  email: string;
  username: string;
  fullName: string;
  role: 'super_admin' | 'admin' | 'operations' | 'finance' | 'support' | string;
  permissions: string[];
  twoFactorEnabled: boolean;
  isActive: boolean;
  mustChangePassword?: boolean;
  sessionId?: number;
  expiresAt?: string;
}

export interface AdminAuditLog {
  id: number;
  adminId: number | null;
  actorUid: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  previousValueJson: Record<string, unknown> | null;
  newValueJson: Record<string, unknown> | null;
  ipAddress: string | null;
  detailsJson: Record<string, unknown>;
  createdAt: string;
}

// ============================================================================
// FOOD EXPRESS V2 ECOSYSTEM TYPES
// ============================================================================

export type KitchenStage =
  | 'order_received'
  | 'order_accepted'
  | 'preparing_ingredients'
  | 'cooking'
  | 'packaging'
  | 'ready_for_pickup'
  | 'picked_up';

export interface GroupOrderMember {
  id: number;
  groupOrderId: number;
  memberName: string;
  memberEmail: string;
  itemsJson: { foodItemId: number; name: string; price: number; quantity: number }[];
  subtotal: number;
  isReady: boolean;
  createdAt: string;
}

export interface GroupOrder {
  id: number;
  shareCode: string;
  hostUserId: number | null;
  hostName: string;
  restaurantId: number;
  restaurantName?: string;
  title: string;
  budgetLimit: number;
  deadlineAt: string;
  paymentResponsibility: 'host_pays' | 'split_equal' | 'pay_own' | string;
  status: 'open' | 'locked' | 'ordered' | 'cancelled' | string;
  orderId: number | null;
  members: GroupOrderMember[];
  totalAmount: number;
  createdAt: string;
}

export interface RewardRule {
  id: number;
  pointsPer100Bdt: number;
  bdtPer100Points: number;
  referralBonusPoints: number;
  bronzeMin: number;
  silverMin: number;
  goldMin: number;
  platinumMin: number;
  goldFreeDeliveryMin: number;
  platinumCashbackPercent: number;
}

export interface DynamicPricingRule {
  id: number;
  restaurantId: number;
  foodItemId: number | null;
  ruleName: string;
  ruleType: string;
  adjustmentPercent: number;
  minAllowedPercent: number;
  maxAllowedPercent: number;
  activeHours: string;
  isApprovedByAdmin: boolean;
  isActive: boolean;
  createdAt: string;
}

export interface PriceHistoryEntry {
  id: number;
  foodItemId: number;
  previousPrice: number;
  newPrice: number;
  reason: string;
  changedBy: string;
  createdAt: string;
}

export interface InventoryItem {
  id: number;
  restaurantId: number | null;
  ownerScope: 'restaurant' | 'mart' | string;
  ingredientName: string;
  category: string;
  stockQuantity: number;
  unit: string;
  purchasePrice: number;
  supplierName: string;
  expiryDate: string;
  minStockLevel: number;
  wastageQuantity: number;
  isLowStock?: boolean;
  isExpiringSoon?: boolean;
}

export interface FraudAlertRecord {
  id: number;
  orderId: number | null;
  userId: number | null;
  alertType: string;
  riskScore: number;
  riskLevel: 'low' | 'medium' | 'high' | string;
  indicatorsJson: string[];
  explanation: string;
  status: 'open' | 'investigating' | 'resolved' | 'dismissed' | string;
  adminNote: string | null;
  createdAt: string;
}

export interface MartProduct {
  id: number;
  vendorName: string;
  category: string;
  name: string;
  description: string;
  imageUrl: string;
  price: number;
  discountPercent: number;
  unit: string;
  variationsJson: { label: string; price: number }[];
  stockQuantity: number;
  isAvailable: boolean;
}

export interface MartOrder {
  id: number;
  orderNumber: string;
  customerId: number | null;
  customerName: string;
  itemsJson: { productId: number; name: string; variation: string; price: number; quantity: number }[];
  deliveryAddress: string;
  deliveryArea: string;
  scheduledSlot: string;
  paymentMethod: string;
  subtotal: number;
  deliveryFee: number;
  totalAmount: number;
  status: 'placed' | 'packing' | 'out_for_delivery' | 'delivered' | 'cancelled' | string;
  createdAt: string;
}

export interface CorporateAccount {
  id: number;
  companyName: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  billingType: string;
  monthlyBudget: number;
  departmentsJson: string[];
  employeesJson: { name: string; email: string; department: string; dailyLimit: number }[];
  status: string;
  createdAt: string;
}

export interface CateringOrder {
  id: number;
  corporateAccountId: number | null;
  companyName: string;
  restaurantId: number | null;
  restaurantName: string;
  department: string;
  headcount: number;
  mealPlan: string;
  recurringSchedule: string;
  budgetPerHead: number;
  totalAmount: number;
  status: string;
  invoiceNumber: string;
  paymentStatus: string;
  createdAt: string;
}

export interface EventBooking {
  id: number;
  bookingNumber: string;
  customerName: string;
  contactPhone: string;
  eventType: string;
  eventDate: string;
  eventTime: string;
  location: string;
  guestCount: number;
  foodPreferences: string;
  budget: number;
  requirements: string | null;
  quotationsJson: {
    providerName: string;
    pricePerGuest: number;
    totalPrice: number;
    menuSummary: string;
    createdAt: string;
  }[];
  selectedQuoteIndex: number | null;
  depositAmount: number;
  paymentStatus: string;
  status: string;
  createdAt: string;
}

export interface FoodRescueListing {
  id: number;
  restaurantId: number;
  restaurantName: string;
  title: string;
  description: string;
  imageUrl: string;
  originalPrice: number;
  discountedPrice: number;
  availableQuantity: number;
  fulfillmentType: 'pickup' | 'delivery' | 'both' | string;
  allergens: string;
  safetyChecked: boolean;
  expiresAt: string;
  isActive: boolean;
}

export interface PlatformExpense {
  id: number;
  category: string;
  description: string;
  amount: number;
  periodDate: string;
  createdAt: string;
}

// ============================================================================
// CONSOLIDATED SUPER ADMIN CONTROL CENTER TYPES
// ============================================================================

export interface AdminNotification {
  id: number;
  category: 'new_order' | 'rider_alert' | 'partner_application' | 'refund_request' | 'system' | string;
  title: string;
  body: string;
  orderId: number | null;
  orderNumber: string | null;
  entityType: string | null;
  entityId: string | null;
  payloadJson: Record<string, any>;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface RiderEarningsSummary {
  deliveryCount: number;
  baseDeliveryPayments: number;
  distancePayments: number;
  incentives: number;
  bonuses: number;
  tips: number;
  adjustments: number;
  penalties: number;
  lifetimeGross: number;
  lifetimeNet: number;
  todayEarnings: number;
  weeklyEarnings: number;
  monthlyEarnings: number;
  pendingEarnings: number;
  approvedEarnings: number;
  paidEarnings: number;
  unvoucheredPayable: number;
}

export interface RiderEarningEntry {
  id: number;
  riderId: number;
  orderId: number | null;
  basePay: number;
  distanceBonus: number;
  incentive: number;
  bonusAmount: string | number;
  tipAmount: string | number;
  adjustmentAmount: string | number;
  penaltyAmount: string | number;
  totalAmount: number;
  netAmount: string | number;
  earningStatus: 'pending' | 'approved' | 'paid' | string;
  voucherId: number | null;
  note: string | null;
  createdAt: string;
}

export interface RiderAttendanceRecord {
  id: number;
  riderId: number;
  shiftDate: string;
  shiftName: string;
  checkInAt: string | null;
  checkOutAt: string | null;
  status: 'scheduled' | 'present' | 'absent' | 'late' | 'on_leave' | string;
  notes: string | null;
  createdAt: string;
}

export interface RiderFullRecord extends Rider {
  activeOrderCount: number;
  completedDeliveriesReal: number;
  earningsSummary: RiderEarningsSummary;
  recentEarnings: RiderEarningEntry[];
  recentAttendance: RiderAttendanceRecord[];
  vouchersCount: number;
}

export interface EligibleRiderOption extends Rider {
  activeOrderCount: number;
  todayCompletedDeliveries: number;
  distanceToPickupKm: number | null;
  estimatedTravelMins: number | null;
  eligible: boolean;
  ineligibilityReasons: string[];
  isCurrentlyAssigned: boolean;
}

export interface PaymentVoucher {
  id: number;
  voucherNumber: string;
  partnerType: 'rider' | 'restaurant' | 'mart_vendor' | 'business_partner' | string;
  partnerId: number;
  partnerName: string;
  periodLabel: string;
  grossAmount: string | number;
  deliveryPayments: string | number;
  incentivesAndBonuses: string | number;
  tipsAmount: string | number;
  adjustmentsAmount: string | number;
  deductionsAndPenalties: string | number;
  commissionAmount: string | number;
  netPayableAmount: string | number;
  paymentMethod: 'bank_transfer' | 'bkash' | 'nagad' | 'cash' | string;
  payoutDestination: string | null;
  paymentReference: string;
  status: 'pending' | 'approved' | 'paid' | 'failed' | 'void' | string;
  sourceRecordIdsJson: number[];
  approvedAt: string | null;
  paidAt: string | null;
  notes: string | null;
  createdAt: string;
}

export interface PartnerCategory {
  id: number;
  slug: string;
  name: string;
  description: string | null;
  isEnabled: boolean;
  regulatoryNote: string | null;
  defaultCommissionPercent: string | number;
  sortOrder: number;
}

export interface PartnerApplication {
  id: number;
  applicationNumber: string;
  partnerType: string;
  applicantName: string;
  businessName: string | null;
  phone: string;
  email: string | null;
  address: string;
  zoneName: string | null;
  documentsJson: { docType: string; docNumber: string; url?: string; verified?: boolean }[];
  vehicleInfoJson: {
    vehicleType?: string;
    vehicleNumber?: string;
    nationalId?: string;
    emergencyContact?: string;
  } | null;
  verificationStatus: string;
  status: 'pending' | 'info_requested' | 'approved' | 'rejected' | 'suspended' | string;
  adminNotes: string | null;
  linkedEntityId: number | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface MartVendor {
  id: number;
  vendorCode: string;
  categorySlug: string;
  storeName: string;
  ownerName: string;
  phone: string;
  email: string | null;
  address: string;
  area: string;
  operatingHours: string;
  commissionPercent: string | number;
  status: string;
  isVerified: boolean;
  rating: number;
  reviewCount: number;
  bankName: string | null;
  mfsProvider: string | null;
  payoutAccountNumber: string | null;
  createdAt: string;
}

export interface PartnerDocument {
  id: number;
  partnerType: string;
  partnerId: number;
  documentType: string;
  documentNumber: string;
  fileUrl: string | null;
  status: 'pending' | 'verified' | 'rejected' | string;
  verifiedAt: string | null;
  notes: string | null;
  createdAt: string;
}

export interface UnifiedPartnerEntry {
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
  createdAt: string;
}


