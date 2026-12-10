// Server-side Order Status Transition Machine, Distance Utility & Notification Helpers

export const ALL_ORDER_STATUSES = [
  'placed',
  'confirmed',
  'preparing',
  'ready',
  'rider_assigned',
  'rider_accepted',
  'picked_up',
  'on_the_way',
  'delivered',
  'restaurant_rejected',
  'customer_cancelled',
  'admin_cancelled',
  'rider_rejected',
  'delivery_failed',
  'refund_requested',
  'refund_processing',
  'refunded',
  'cancelled',
] as const;

export type ExtendedOrderStatus = (typeof ALL_ORDER_STATUSES)[number];

const ALLOWED_TRANSITIONS: Record<string, string[]> = {
  placed: ['confirmed', 'preparing', 'restaurant_rejected', 'customer_cancelled', 'admin_cancelled', 'cancelled'],
  confirmed: ['preparing', 'ready', 'rider_assigned', 'admin_cancelled', 'customer_cancelled', 'cancelled'],
  preparing: ['ready', 'rider_assigned', 'admin_cancelled', 'cancelled'],
  ready: ['rider_assigned', 'admin_cancelled', 'cancelled'],
  rider_assigned: ['rider_accepted', 'rider_rejected', 'picked_up', 'ready', 'admin_cancelled', 'cancelled'],
  rider_accepted: ['picked_up', 'rider_rejected', 'ready', 'admin_cancelled', 'cancelled'],
  rider_rejected: ['ready', 'rider_assigned', 'admin_cancelled', 'cancelled'],
  picked_up: ['on_the_way', 'delivered', 'delivery_failed', 'admin_cancelled'],
  on_the_way: ['delivered', 'delivery_failed', 'admin_cancelled'],
  delivered: ['refund_requested', 'refund_processing', 'refunded'],
  delivery_failed: ['rider_assigned', 'refund_requested', 'refund_processing', 'refunded', 'admin_cancelled'],
  restaurant_rejected: ['refund_requested', 'refund_processing', 'refunded'],
  customer_cancelled: ['refund_requested', 'refund_processing', 'refunded'],
  admin_cancelled: ['refund_requested', 'refund_processing', 'refunded'],
  cancelled: ['refund_requested', 'refund_processing', 'refunded'],
  refund_requested: ['refund_processing', 'refunded'],
  refund_processing: ['refunded'],
  refunded: [],
};

export function validateOrderStatusTransition(
  currentStatus: string,
  nextStatus: string,
  isAdminOverride = false
): { valid: boolean; reason?: string } {
  if (currentStatus === nextStatus) return { valid: true };
  if (!(ALL_ORDER_STATUSES as readonly string[]).includes(nextStatus)) {
    return { valid: false, reason: `Unknown order status "${nextStatus}".` };
  }
  const allowed = ALLOWED_TRANSITIONS[currentStatus] ?? [];
  if (allowed.includes(nextStatus)) return { valid: true };
  // Never allow jumping back to active states from delivered/refunded even for admin without refund path
  if (isAdminOverride && !['delivered', 'refunded'].includes(currentStatus)) {
    return { valid: true };
  }
  return {
    valid: false,
    reason: `Invalid transition from "${currentStatus}" to "${nextStatus}". Allowed next states: ${
      allowed.length > 0 ? allowed.join(', ') : 'none (terminal state)'
    }.`,
  };
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  if (!lat1 || !lng1 || !lat2 || !lng2) return 0;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}
