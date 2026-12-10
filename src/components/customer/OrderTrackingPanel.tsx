import React, { useState } from 'react';
import {
  CheckCircle2,
  Clock,
  CreditCard,
  MapPin,
  MessageSquare,
  Phone,
  RotateCcw,
  ShieldCheck,
  Star,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { OrderRecord, OrderStatus } from '../../types';
import { DeliveryMap, MapMarkerPoint } from '../shared/DeliveryMap';

const ORDER_STAGES: { key: OrderStatus; label: string }[] = [
  { key: 'placed', label: 'Order Placed' },
  { key: 'confirmed', label: 'Confirmed' },
  { key: 'preparing', label: 'Preparing' },
  { key: 'ready', label: 'Food Ready' },
  { key: 'rider_assigned', label: 'Rider Assigned' },
  { key: 'picked_up', label: 'Picked Up' },
  { key: 'on_the_way', label: 'On the Way' },
  { key: 'delivered', label: 'Delivered' },
];

interface OrderTrackingPanelProps {
  orders: OrderRecord[];
  selectedOrderId: number | null;
  onSelectOrder: (id: number) => void;
  onRefreshOrders: () => Promise<void>;
  onReorder: (order: OrderRecord) => void;
  onOpenSupportForOrder: (order: OrderRecord) => void;
  isAuthenticated: boolean;
  onRequireAuth: () => void;
}

export const OrderTrackingPanel: React.FC<OrderTrackingPanelProps> = ({
  orders,
  selectedOrderId,
  onSelectOrder,
  onRefreshOrders,
  onReorder,
  onOpenSupportForOrder,
  isAuthenticated,
  onRequireAuth,
}) => {
  const [reviewOrderId, setReviewOrderId] = useState<number | null>(null);
  const [rating, setRating] = useState(5);
  const [riderRating, setRiderRating] = useState(5);
  const [comment, setComment] = useState('');
  const [refundOrderId, setRefundOrderId] = useState<number | null>(null);
  const [refundReason, setRefundReason] = useState('');
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const activeOrder =
    orders.find((o) => o.id === selectedOrderId) ??
    orders.find((o) => !['delivered', 'cancelled'].includes(o.status)) ??
    orders[0] ??
    null;

  const verifyGatewayPayment = async (paymentId: number, outcome: 'paid' | 'failed') => {
    if (!isAuthenticated) return onRequireAuth();
    setBusy(true);
    setActionErr(null);
    try {
      await apiFetch(`/api/payments/${paymentId}/verify`, {
        method: 'POST',
        body: JSON.stringify({ outcome }),
      });
      setActionMsg(
        outcome === 'paid'
          ? 'Payment gateway callback verified and marked Paid.'
          : 'Payment marked Failed.'
      );
      await onRefreshOrders();
    } catch (err: any) {
      setActionErr(err?.message || 'Payment verification failed.');
    } finally {
      setBusy(false);
    }
  };

  const submitReview = async (order: OrderRecord) => {
    if (!isAuthenticated) return onRequireAuth();
    if (!comment.trim()) {
      setActionErr('Please enter a short review comment.');
      return;
    }
    setBusy(true);
    setActionErr(null);
    try {
      await apiFetch('/api/reviews', {
        method: 'POST',
        body: JSON.stringify({
          restaurantId: order.restaurantId,
          orderId: order.id,
          riderId: order.riderId ?? undefined,
          rating,
          riderRating: order.riderId ? riderRating : undefined,
          comment: comment.trim(),
        }),
      });
      setReviewOrderId(null);
      setComment('');
      setActionMsg('Thank you — your verified review has been published.');
      await onRefreshOrders();
    } catch (err: any) {
      setActionErr(err?.message || 'Could not submit review.');
    } finally {
      setBusy(false);
    }
  };

  const submitRefund = async (order: OrderRecord) => {
    if (!isAuthenticated) return onRequireAuth();
    if (!refundReason.trim()) {
      setActionErr('Please explain the issue for your refund request.');
      return;
    }
    setBusy(true);
    setActionErr(null);
    try {
      await apiFetch('/api/refunds', {
        method: 'POST',
        body: JSON.stringify({
          orderId: order.id,
          amount: order.totalAmount,
          reason: refundReason.trim(),
        }),
      });
      setRefundOrderId(null);
      setRefundReason('');
      setActionMsg('Refund request submitted to Food Express Support & Admin.');
    } catch (err: any) {
      setActionErr(err?.message || 'Could not submit refund request.');
    } finally {
      setBusy(false);
    }
  };

  if (orders.length === 0) {
    return (
      <div className="bg-white rounded-2xl border border-zinc-200 p-10 text-center">
        <Clock className="w-8 h-8 text-zinc-400 mx-auto mb-3" />
        <h3 className="text-lg font-bold text-zinc-900">No orders yet</h3>
        <p className="text-sm text-zinc-500 mt-1">
          Place an order from any Dhaka restaurant to track kitchen preparation and live rider GPS in real time.
        </p>
      </div>
    );
  }

  const stageIdx = activeOrder
    ? ORDER_STAGES.findIndex((s) => s.key === activeOrder.status)
    : -1;

  const mapMarkers: MapMarkerPoint[] = activeOrder
    ? [
        {
          id: 'rest',
          lat: activeOrder.restaurantLat ?? 23.7925,
          lng: activeOrder.restaurantLng ?? 90.4078,
          label: activeOrder.restaurantName || 'Restaurant',
          sublabel: activeOrder.restaurantAddress,
          kind: 'restaurant',
        },
        {
          id: 'cust',
          lat: activeOrder.deliveryLat,
          lng: activeOrder.deliveryLng,
          label: 'Delivery Location',
          sublabel: activeOrder.deliveryAddress,
          kind: 'customer',
        },
        ...(activeOrder.rider
          ? [
              {
                id: 'rider',
                lat: activeOrder.rider.currentLat,
                lng: activeOrder.rider.currentLng,
                label: `Rider: ${activeOrder.rider.fullName}`,
                sublabel: `${activeOrder.rider.vehicleType} · ${activeOrder.rider.status.replace(/_/g, ' ')}`,
                kind: 'rider' as const,
              },
            ]
          : []),
      ]
    : [];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left column: Order list */}
      <div className="lg:col-span-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-zinc-900">Your Orders</h2>
          <span className="text-xs text-zinc-500 font-mono tabular-nums">{orders.length} total</span>
        </div>

        <div className="space-y-2.5">
          {orders.map((ord) => {
            const isSelected = activeOrder?.id === ord.id;
            return (
              <button
                key={ord.id}
                type="button"
                onClick={() => onSelectOrder(ord.id)}
                className={`w-full text-left p-4 rounded-xl border transition-colors ${
                  isSelected
                    ? 'bg-white border-rose-600 shadow-sm'
                    : 'bg-white border-zinc-200 hover:border-zinc-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-zinc-900 truncate">
                    {ord.restaurantName}
                  </span>
                  <span className="text-xs font-mono tabular-nums font-semibold text-zinc-900">
                    ৳{Math.round(ord.totalAmount)}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-xs text-zinc-500 mt-1">
                  <span className="font-mono">{ord.orderNumber}</span>
                  <span>·</span>
                  <span className="capitalize font-medium text-zinc-800">
                    {ord.status.replace(/_/g, ' ')}
                  </span>
                </div>
                <p className="text-xs text-zinc-500 mt-1.5 truncate">
                  {ord.items.map((i) => `${i.quantity}× ${i.itemName}`).join(', ')}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Right column: Active live tracker */}
      {activeOrder && (
        <div className="lg:col-span-8 space-y-5">
          {actionMsg && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
              {actionMsg}
            </div>
          )}
          {actionErr && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {actionErr}
            </div>
          )}

          {/* Pending Online Payment Gateway Callback Verification */}
          {activeOrder.payment &&
            activeOrder.payment.status === 'processing' &&
            activeOrder.paymentMethod !== 'cod' && (
              <div className="rounded-2xl border border-amber-300 bg-amber-50 p-5 space-y-3">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-sm font-bold text-amber-950 flex items-center gap-2">
                      <CreditCard className="w-4 h-4" />
                      Awaiting {activeOrder.paymentMethod.toUpperCase()} Payment Verification
                    </p>
                    <p className="text-xs text-amber-800 mt-1">
                      Development Gateway Callback — Transaction{' '}
                      <span className="font-mono font-semibold">{activeOrder.payment.transactionRef}</span>{' '}
                      for <span className="font-mono font-semibold">৳{Math.round(activeOrder.totalAmount)}</span>.
                      Verify callback server-side before marking paid.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => verifyGatewayPayment(activeOrder.payment!.id, 'paid')}
                    className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors"
                  >
                    Verify Payment Callback (Paid)
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => verifyGatewayPayment(activeOrder.payment!.id, 'failed')}
                    className="px-4 py-2 rounded-lg bg-white border border-amber-300 hover:bg-amber-100 text-amber-900 text-xs font-semibold transition-colors"
                  >
                    Simulate Failed Callback
                  </button>
                </div>
              </div>
            )}

          <div className="bg-white rounded-2xl border border-zinc-200 p-6 space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs text-zinc-500 font-mono">
                  {activeOrder.orderNumber} · {activeOrder.paymentMethod.toUpperCase()} ({activeOrder.paymentStatus})
                </p>
                <h3 className="text-xl font-bold text-zinc-900 mt-0.5">
                  {activeOrder.restaurantName}
                </h3>
                <p className="text-sm text-zinc-600 mt-1 flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-rose-600 shrink-0" />
                  {activeOrder.deliveryAddress}
                </p>
              </div>
              <div className="text-right">
                <p className="text-xs text-zinc-500">
                  {activeOrder.status === 'delivered' ? 'Status' : 'Estimated Arrival'}
                </p>
                <p className="text-2xl font-bold text-zinc-900 font-mono tabular-nums">
                  {activeOrder.status === 'delivered'
                    ? 'Delivered'
                    : activeOrder.status === 'cancelled'
                    ? 'Cancelled'
                    : `${activeOrder.estimatedArrivalMins} min`}
                </p>
                {activeOrder.status !== 'delivered' && activeOrder.status !== 'cancelled' && (
                  <p className="text-xs text-zinc-600 mt-1 flex items-center justify-end gap-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                    Delivery OTP:{' '}
                    <span className="font-mono font-bold text-zinc-900">
                      {activeOrder.deliveryOtp}
                    </span>
                  </p>
                )}
              </div>
            </div>

            {/* F07: 7-Stage Live Kitchen Status (Transparent Chef Updates, No Fake Camera Claims) */}
            {activeOrder.status !== 'cancelled' && (
              <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-zinc-900">Live Kitchen Preparation Status</p>
                  <span className="text-[11px] font-medium text-zinc-500">
                    Updated directly by kitchen staff
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-1.5">
                  {(
                    [
                      { key: 'order_received', label: 'Received' },
                      { key: 'order_accepted', label: 'Accepted' },
                      { key: 'preparing_ingredients', label: 'Prep' },
                      { key: 'cooking', label: 'Cooking' },
                      { key: 'packaging', label: 'Packaging' },
                      { key: 'ready_for_pickup', label: 'Ready' },
                      { key: 'picked_up', label: 'Picked Up' },
                    ] as const
                  ).map((ks, idx) => {
                    const ksOrder = [
                      'order_received',
                      'order_accepted',
                      'preparing_ingredients',
                      'cooking',
                      'packaging',
                      'ready_for_pickup',
                      'picked_up',
                    ];
                    const inferredStage =
                      activeOrder.kitchenStage ||
                      (activeOrder.status === 'placed'
                        ? 'order_received'
                        : activeOrder.status === 'confirmed'
                        ? 'order_accepted'
                        : activeOrder.status === 'preparing'
                        ? 'cooking'
                        : activeOrder.status === 'ready' || activeOrder.status === 'rider_assigned'
                        ? 'ready_for_pickup'
                        : 'picked_up');
                    const curIdx = ksOrder.indexOf(inferredStage);
                    const done = curIdx >= idx;
                    const active = curIdx === idx;
                    return (
                      <div
                        key={ks.key}
                        className={`px-2 py-2 rounded-lg border text-[11px] text-center font-semibold transition-colors ${
                          active
                            ? 'border-[#E21B70] bg-rose-50 text-rose-800'
                            : done
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                            : 'border-zinc-200 bg-white text-zinc-400'
                        }`}
                      >
                        {ks.label}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 8-Stage Delivery Progress Stepper */}
            {activeOrder.status !== 'cancelled' && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
                {ORDER_STAGES.map((stage, i) => {
                  const completed = stageIdx >= i;
                  const current = stageIdx === i;
                  return (
                    <div
                      key={stage.key}
                      className={`p-3 rounded-xl border text-xs transition-colors ${
                        current
                          ? 'border-rose-600 bg-rose-50/70 text-rose-900 font-semibold'
                          : completed
                          ? 'border-zinc-200 bg-zinc-50 text-zinc-800 font-medium'
                          : 'border-zinc-100 bg-white text-zinc-400'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <CheckCircle2
                          className={`w-3.5 h-3.5 shrink-0 ${
                            current
                              ? 'text-rose-600'
                              : completed
                              ? 'text-emerald-600'
                              : 'text-zinc-300'
                          }`}
                        />
                        <span className="truncate">{stage.label}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Live Google Map */}
            <DeliveryMap
              center={
                activeOrder.rider
                  ? { lat: activeOrder.rider.currentLat, lng: activeOrder.rider.currentLng }
                  : { lat: activeOrder.deliveryLat, lng: activeOrder.deliveryLng }
              }
              zoom={14}
              markers={mapMarkers}
              heightClass="h-64"
            />

            {/* Rider & Restaurant Contact Bar */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              <div className="p-4 rounded-xl border border-zinc-200 bg-zinc-50/70">
                <p className="text-xs text-zinc-500">Assigned Rider</p>
                {activeOrder.rider ? (
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-zinc-900">
                        {activeOrder.rider.fullName}
                      </p>
                      <p className="text-xs text-zinc-600">
                        {activeOrder.rider.vehicleType} · {activeOrder.rider.rating} ★
                      </p>
                    </div>
                    <a
                      href={`tel:${activeOrder.rider.phone}`}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-zinc-200 text-xs font-medium text-zinc-800 hover:border-zinc-400"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      Call
                    </a>
                  </div>
                ) : (
                  <p className="text-sm text-zinc-600 mt-1">Waiting for nearby rider assignment</p>
                )}
              </div>

              <div className="p-4 rounded-xl border border-zinc-200 bg-zinc-50/70">
                <p className="text-xs text-zinc-500">Restaurant Contact</p>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-zinc-900 truncate">
                      {activeOrder.restaurantName}
                    </p>
                    <p className="text-xs text-zinc-600 truncate">
                      {activeOrder.restaurantPhone || '+880 1710-112233'}
                    </p>
                  </div>
                  <a
                    href={`tel:${activeOrder.restaurantPhone}`}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-zinc-200 text-xs font-medium text-zinc-800 hover:border-zinc-400 shrink-0"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    Call
                  </a>
                </div>
              </div>
            </div>

            {/* Itemized Receipt & Actions */}
            <div className="border-t border-zinc-200 pt-5 space-y-3">
              <p className="text-sm font-bold text-zinc-900">Order Receipt</p>
              <div className="space-y-2">
                {activeOrder.items.map((item) => (
                  <div key={item.id} className="flex items-start justify-between text-sm">
                    <div>
                      <span className="font-medium text-zinc-900">
                        {item.quantity}× {item.itemName}
                      </span>
                      {item.variantName && (
                        <span className="text-xs text-zinc-500 ml-1.5">({item.variantName})</span>
                      )}
                      {item.addonsJson?.length > 0 && (
                        <p className="text-xs text-zinc-500">
                          Extras: {item.addonsJson.map((a) => a.name).join(', ')}
                        </p>
                      )}
                    </div>
                    <span className="font-mono tabular-nums text-zinc-800">
                      ৳{Math.round(item.totalPrice)}
                    </span>
                  </div>
                ))}
              </div>
              <div className="border-t border-zinc-100 pt-3 space-y-1 text-xs text-zinc-600">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span className="font-mono tabular-nums">৳{Math.round(activeOrder.subtotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Delivery & Service Fee</span>
                  <span className="font-mono tabular-nums">
                    ৳{Math.round(activeOrder.deliveryFee + activeOrder.serviceFee)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>VAT / Tax</span>
                  <span className="font-mono tabular-nums">৳{Math.round(activeOrder.taxAmount)}</span>
                </div>
                {activeOrder.discountAmount > 0 && (
                  <div className="flex justify-between text-emerald-700 font-medium">
                    <span>Discount ({activeOrder.couponCode})</span>
                    <span className="font-mono tabular-nums">
                      -৳{Math.round(activeOrder.discountAmount)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-sm font-bold text-zinc-900 pt-1.5">
                  <span>Grand Total</span>
                  <span className="font-mono tabular-nums">
                    ৳{Math.round(activeOrder.totalAmount)}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap gap-2.5 pt-3">
                <button
                  type="button"
                  onClick={() => onReorder(activeOrder)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reorder Items
                </button>
                <button
                  type="button"
                  onClick={() => setReviewOrderId(reviewOrderId === activeOrder.id ? null : activeOrder.id)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-zinc-200 hover:border-zinc-400 text-zinc-800 text-xs font-semibold transition-colors"
                >
                  <Star className="w-3.5 h-3.5" />
                  Rate Order
                </button>
                <button
                  type="button"
                  onClick={() => setRefundOrderId(refundOrderId === activeOrder.id ? null : activeOrder.id)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-zinc-200 hover:border-zinc-400 text-zinc-800 text-xs font-semibold transition-colors"
                >
                  Request Refund
                </button>
                <button
                  type="button"
                  onClick={() => onOpenSupportForOrder(activeOrder)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-zinc-200 hover:border-zinc-400 text-zinc-800 text-xs font-semibold transition-colors"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  Get Support
                </button>
              </div>

              {/* Inline Review Form */}
              {reviewOrderId === activeOrder.id && (
                <div className="mt-4 p-4 rounded-xl bg-zinc-50 border border-zinc-200 space-y-3">
                  <p className="text-sm font-semibold text-zinc-900">
                    Review {activeOrder.restaurantName}
                  </p>
                  <div className="flex flex-wrap gap-4 text-xs">
                    <label className="flex items-center gap-2">
                      Food Rating:
                      <select
                        value={rating}
                        onChange={(e) => setRating(Number(e.target.value))}
                        className="rounded-lg border border-zinc-300 bg-white px-2 py-1"
                      >
                        {[5, 4, 3, 2, 1].map((n) => (
                          <option key={n} value={n}>
                            {n} Stars
                          </option>
                        ))}
                      </select>
                    </label>
                    {activeOrder.riderId && (
                      <label className="flex items-center gap-2">
                        Rider Rating:
                        <select
                          value={riderRating}
                          onChange={(e) => setRiderRating(Number(e.target.value))}
                          className="rounded-lg border border-zinc-300 bg-white px-2 py-1"
                        >
                          {[5, 4, 3, 2, 1].map((n) => (
                            <option key={n} value={n}>
                              {n} Stars
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>
                  <textarea
                    rows={2}
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    placeholder="How was the food quality and delivery speed?"
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm focus:outline-none focus:border-rose-600"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => submitReview(activeOrder)}
                    className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold"
                  >
                    Submit Review
                  </button>
                </div>
              )}

              {/* Inline Refund Form */}
              {refundOrderId === activeOrder.id && (
                <div className="mt-4 p-4 rounded-xl bg-zinc-50 border border-zinc-200 space-y-3">
                  <p className="text-sm font-semibold text-zinc-900">
                    Request Refund for {activeOrder.orderNumber} (৳{Math.round(activeOrder.totalAmount)})
                  </p>
                  <textarea
                    rows={2}
                    value={refundReason}
                    onChange={(e) => setRefundReason(e.target.value)}
                    placeholder="Describe the missing item, wrong dish, or delivery issue..."
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm focus:outline-none focus:border-rose-600"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => submitRefund(activeOrder)}
                    className="px-4 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold"
                  >
                    Submit Refund Request
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
