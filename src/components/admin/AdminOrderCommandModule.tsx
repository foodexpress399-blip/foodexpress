import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bike,
  CheckCircle2,
  Clock,
  MapPin,
  Phone,
  RefreshCw,
  Search,
  ShieldAlert,
  UserCheck,
  UserMinus,
  X,
} from 'lucide-react';
import { adminApiFetch } from '../../lib/api';
import { EligibleRiderOption, MartOrder, OrderRecord } from '../../types';
import { DeliveryMap, MapMarkerPoint } from '../shared/DeliveryMap';

interface AdminOrderCommandModuleProps {
  orders: OrderRecord[];
  martOrders?: MartOrder[];
  initialSubView?: 'all' | 'live' | 'unassigned' | 'mart';
  focusOrderId?: number | null;
  onClearFocusOrder?: () => void;
  onRefresh: () => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
  isSuperAdmin: boolean;
}

const STATUS_OPTIONS = [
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
  'rider_rejected',
  'delivery_failed',
  'admin_cancelled',
  'refund_requested',
  'refund_processing',
  'refunded',
];

const LIVE_COLUMNS: { key: string; label: string; statuses: string[] }[] = [
  { key: 'new', label: 'New / Confirmed', statuses: ['placed', 'confirmed'] },
  { key: 'kitchen', label: 'Preparing / Ready', statuses: ['preparing', 'ready', 'rider_rejected'] },
  { key: 'assigned', label: 'Rider Assigned / Accepted', statuses: ['rider_assigned', 'rider_accepted'] },
  { key: 'transit', label: 'Picked Up / On The Way', statuses: ['picked_up', 'on_the_way'] },
  { key: 'done', label: 'Delivered / Closed', statuses: ['delivered', 'admin_cancelled', 'cancelled', 'delivery_failed', 'refunded'] },
];

export const AdminOrderCommandModule: React.FC<AdminOrderCommandModuleProps> = ({
  orders,
  martOrders = [],
  initialSubView = 'all',
  focusOrderId,
  onClearFocusOrder,
  onRefresh,
  onNotice,
  onError,
  isSuperAdmin,
}) => {
  const [subView, setSubView] = useState<'all' | 'live' | 'unassigned' | 'mart'>(initialSubView);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(focusOrderId ?? null);

  // Eligible riders panel state
  const [eligibleLoading, setEligibleLoading] = useState(false);
  const [eligibleRiders, setEligibleRiders] = useState<EligibleRiderOption[]>([]);
  const [riderSearch, setRiderSearch] = useState('');
  const [showIneligible, setShowIneligible] = useState(true);
  const [overrideReason, setOverrideReason] = useState('');
  const [assignBusyId, setAssignBusyId] = useState<number | null>(null);

  // Cancel reason prompt
  const [cancelOrder, setCancelOrder] = useState<OrderRecord | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  useEffect(() => {
    setSubView(initialSubView);
  }, [initialSubView]);

  useEffect(() => {
    if (focusOrderId) {
      setSelectedOrderId(focusOrderId);
    }
  }, [focusOrderId]);

  const selectedOrder = useMemo(
    () => orders.find((o) => o.id === selectedOrderId) ?? null,
    [orders, selectedOrderId]
  );

  const loadEligibleRiders = useCallback(
    async (orderId: number) => {
      setEligibleLoading(true);
      try {
        const res = await adminApiFetch<{ riders: EligibleRiderOption[] }>(
          `/api/admin/orders/${orderId}/eligible-riders`
        );
        setEligibleRiders(res.riders || []);
      } catch (err: any) {
        onError(err?.message || 'Unable to load eligible riders.');
      } finally {
        setEligibleLoading(false);
      }
    },
    [onError]
  );

  useEffect(() => {
    if (selectedOrderId) {
      loadEligibleRiders(selectedOrderId);
    }
  }, [selectedOrderId, loadEligibleRiders]);

  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      if (subView === 'unassigned') {
        const needsRider =
          !o.riderId &&
          !['delivered', 'cancelled', 'admin_cancelled', 'customer_cancelled', 'restaurant_rejected', 'refunded'].includes(
            o.status
          );
        if (!needsRider) return false;
      }
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const hay = `${o.orderNumber} ${o.customerName} ${o.contactPhone} ${o.restaurantName || ''} ${o.deliveryAddress} ${o.rider?.fullName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [orders, subView, statusFilter, search]);

  const filteredRiders = useMemo(() => {
    return eligibleRiders.filter((r) => {
      if (!showIneligible && !r.eligible) return false;
      if (riderSearch.trim()) {
        const q = riderSearch.toLowerCase();
        const hay = `${r.fullName} ${r.riderCode || ''} ${r.phone} ${r.vehicleType} ${r.zoneName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [eligibleRiders, riderSearch, showIneligible]);

  const handleStatusUpdate = async (order: OrderRecord, nextStatus: string) => {
    if (nextStatus === 'cancelled' || nextStatus === 'admin_cancelled') {
      setCancelOrder(order);
      setCancelReason('');
      return;
    }
    try {
      await adminApiFetch(`/api/admin/orders/${order.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      onNotice(`Order ${order.orderNumber} updated to ${nextStatus.replace(/_/g, ' ')}.`);
      await onRefresh();
    } catch (err: any) {
      onError(err?.message || 'Unable to update order status.');
    }
  };

  const handleConfirmCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelOrder || !cancelReason.trim()) return;
    try {
      await adminApiFetch(`/api/admin/orders/${cancelOrder.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'admin_cancelled', cancelReason: cancelReason.trim() }),
      });
      onNotice(`Order ${cancelOrder.orderNumber} cancelled by Admin.`);
      setCancelOrder(null);
      setCancelReason('');
      await onRefresh();
    } catch (err: any) {
      onError(err?.message || 'Unable to cancel order.');
    }
  };

  const handleRiderAction = async (
    order: OrderRecord,
    action: 'assign' | 'reassign' | 'unassign' | 'cancel_assignment',
    riderId?: number,
    forceOverride = false
  ) => {
    setAssignBusyId(riderId ?? -1);
    try {
      await adminApiFetch(`/api/admin/orders/${order.id}/assign-rider`, {
        method: 'POST',
        body: JSON.stringify({
          action,
          riderId: riderId ?? null,
          forceOverride,
          overrideReason: forceOverride ? overrideReason.trim() : '',
        }),
      });
      const label =
        action === 'assign'
          ? 'Rider assigned — awaiting rider acceptance'
          : action === 'reassign'
          ? 'Order reassigned to new rider'
          : 'Rider unassigned from order';
      onNotice(`${order.orderNumber}: ${label}.`);
      setOverrideReason('');
      await onRefresh();
      await loadEligibleRiders(order.id);
    } catch (err: any) {
      onError(err?.message || 'Rider assignment failed.');
    } finally {
      setAssignBusyId(null);
    }
  };

  const unassignedCount = orders.filter(
    (o) =>
      !o.riderId &&
      !['delivered', 'cancelled', 'admin_cancelled', 'customer_cancelled', 'restaurant_rejected', 'refunded'].includes(
        o.status
      )
  ).length;

  const selectedMapMarkers: MapMarkerPoint[] = useMemo(() => {
    if (!selectedOrder) return [];
    const pts: MapMarkerPoint[] = [];
    if (selectedOrder.restaurantLat && selectedOrder.restaurantLng) {
      pts.push({
        id: 'rest',
        lat: selectedOrder.restaurantLat,
        lng: selectedOrder.restaurantLng,
        label: selectedOrder.restaurantName || 'Pickup',
        sublabel: selectedOrder.restaurantAddress || '',
        kind: 'restaurant',
      });
    }
    if (selectedOrder.deliveryLat && selectedOrder.deliveryLng) {
      pts.push({
        id: 'cust',
        lat: selectedOrder.deliveryLat,
        lng: selectedOrder.deliveryLng,
        label: selectedOrder.customerName,
        sublabel: selectedOrder.deliveryAddress,
        kind: 'customer',
      });
    }
    if (selectedOrder.rider && (selectedOrder.rider.currentLat !== 0 || selectedOrder.rider.currentLng !== 0)) {
      pts.push({
        id: 'rider',
        lat: selectedOrder.rider.currentLat,
        lng: selectedOrder.rider.currentLng,
        label: `Rider: ${selectedOrder.rider.fullName}`,
        sublabel: selectedOrder.rider.status,
        kind: 'rider',
      });
    }
    return pts;
  }, [selectedOrder]);

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 border border-zinc-200 dark:border-zinc-800 rounded-xl p-1 bg-white dark:bg-zinc-950">
          {[
            { key: 'all', label: `All Orders (${orders.length})` },
            { key: 'live', label: 'Live Board' },
            { key: 'unassigned', label: `Needs Rider (${unassignedCount})` },
            { key: 'mart', label: `Mart Orders (${martOrders.length})` },
          ].map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setSubView(item.key as any)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                subView === item.key
                  ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search order #, customer, phone..."
              className="h-9 pl-8 pr-3 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-900 dark:text-zinc-100 w-60"
            />
          </div>
          {subView !== 'mart' && (
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-9 px-3 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-900 dark:text-zinc-100"
            >
              <option value="all">All Statuses</option>
              {STATUS_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  {s.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={onRefresh}
            className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs font-semibold text-zinc-700 dark:text-zinc-200 inline-flex items-center gap-1.5 hover:bg-zinc-50 dark:hover:bg-zinc-900"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>
      </div>

      {/* MART ORDERS VIEW */}
      {subView === 'mart' ? (
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-hidden">
          {martOrders.length === 0 ? (
            <div className="p-10 text-center text-sm text-zinc-500">
              No Food Express Mart orders recorded yet. Real customer Mart orders will appear here automatically.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Order #</th>
                    <th className="py-3 px-4 font-semibold">Customer & Address</th>
                    <th className="py-3 px-4 font-semibold">Items</th>
                    <th className="py-3 px-4 font-semibold">Total</th>
                    <th className="py-3 px-4 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                  {martOrders.map((mo) => (
                    <tr key={mo.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/50">
                      <td className="py-3 px-4 font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                        {mo.orderNumber}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-zinc-900 dark:text-zinc-100">{mo.customerName}</div>
                        <div className="text-zinc-500">{mo.deliveryAddress} · {mo.scheduledSlot}</div>
                      </td>
                      <td className="py-3 px-4 text-zinc-600 dark:text-zinc-400">
                        {(mo.itemsJson || []).map((i) => `${i.quantity}x ${i.name}`).join(', ')}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums font-semibold text-zinc-900 dark:text-zinc-100">
                        ৳{mo.totalAmount}
                      </td>
                      <td className="py-3 px-4 font-medium uppercase text-zinc-700 dark:text-zinc-300">
                        {mo.status.replace(/_/g, ' ')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : subView === 'live' ? (
        /* LIVE ORDER MONITORING BOARD */
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3">
          {LIVE_COLUMNS.map((col) => {
            const colOrders = filteredOrders.filter((o) => col.statuses.includes(o.status));
            return (
              <div
                key={col.key}
                className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 flex flex-col min-h-[380px]"
              >
                <div className="px-3.5 py-2.5 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
                  <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100">{col.label}</span>
                  <span className="font-mono text-xs font-semibold text-zinc-500">{colOrders.length}</span>
                </div>
                <div className="p-2.5 space-y-2 flex-1 overflow-y-auto max-h-[540px]">
                  {colOrders.length === 0 ? (
                    <p className="text-xs text-zinc-400 text-center py-8">No orders in stage</p>
                  ) : (
                    colOrders.map((o) => (
                      <button
                        key={o.id}
                        type="button"
                        onClick={() => setSelectedOrderId(o.id)}
                        className={`w-full text-left p-3 rounded-lg border transition-colors ${
                          selectedOrderId === o.id
                            ? 'border-rose-500 bg-rose-50/40 dark:bg-rose-950/20'
                            : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-400 dark:hover:border-zinc-600'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-bold text-zinc-900 dark:text-zinc-100">
                            {o.orderNumber}
                          </span>
                          <span className="font-mono text-xs font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                            ৳{o.totalAmount}
                          </span>
                        </div>
                        <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300 mt-1 truncate">
                          {o.restaurantName}
                        </p>
                        <p className="text-[11px] text-zinc-500 truncate">
                          {o.customerName} · {o.deliveryArea}
                        </p>
                        <div className="mt-2 pt-2 border-t border-zinc-100 dark:border-zinc-900 flex items-center justify-between text-[11px]">
                          <span className={o.rider ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-amber-600 dark:text-amber-400 font-semibold'}>
                            {o.rider ? `${o.rider.fullName}` : 'Unassigned'}
                          </span>
                          <span className="text-zinc-400 uppercase">{o.status.replace(/_/g, ' ')}</span>
                        </div>
                      </button>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* ORDER TABLE + SPLIT INSPECTOR */
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          <div className={`${selectedOrder ? 'xl:col-span-7' : 'xl:col-span-12'} rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-hidden`}>
            {filteredOrders.length === 0 ? (
              <div className="p-12 text-center">
                <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">No orders match this view</p>
                <p className="text-xs text-zinc-500 mt-1">
                  Real customer orders placed on Food Express appear here immediately with instant Admin notifications.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Order</th>
                      <th className="py-3 px-4 font-semibold">Customer & Partner</th>
                      <th className="py-3 px-4 font-semibold">Amount</th>
                      <th className="py-3 px-4 font-semibold">Status</th>
                      <th className="py-3 px-4 font-semibold">Rider Assignment</th>
                      <th className="py-3 px-4 font-semibold text-right">Control</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                    {filteredOrders.map((o) => (
                      <tr
                        key={o.id}
                        className={`transition-colors ${
                          selectedOrderId === o.id
                            ? 'bg-rose-50/40 dark:bg-rose-950/15'
                            : 'hover:bg-zinc-50 dark:hover:bg-zinc-900/50'
                        }`}
                      >
                        <td className="py-3 px-4">
                          <div className="font-mono font-bold text-zinc-900 dark:text-zinc-100">{o.orderNumber}</div>
                          <div className="text-[11px] text-zinc-500">
                            {new Date(o.createdAt).toLocaleString()}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-zinc-900 dark:text-zinc-100">{o.customerName}</div>
                          <div className="text-zinc-500">
                            {o.restaurantName} · {o.deliveryArea} · {o.contactPhone}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums">
                          <div className="font-bold text-zinc-900 dark:text-zinc-100">৳{o.totalAmount}</div>
                          <div className="text-[11px] text-zinc-500 uppercase">
                            {o.paymentMethod} · {o.paymentStatus}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <select
                            value={o.status}
                            onChange={(e) => handleStatusUpdate(o, e.target.value)}
                            className="h-8 px-2 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-900 dark:text-zinc-100"
                          >
                            {STATUS_OPTIONS.map((s) => (
                              <option key={s} value={s}>
                                {s.replace(/_/g, ' ')}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-3 px-4">
                          {o.rider ? (
                            <div>
                              <div className="font-semibold text-zinc-900 dark:text-zinc-100">{o.rider.fullName}</div>
                              <div className="text-[11px] text-zinc-500">
                                {o.riderAssignmentStatus === 'pending_acceptance'
                                  ? 'Awaiting rider acceptance'
                                  : o.riderAssignmentStatus === 'accepted'
                                  ? 'Accepted'
                                  : o.rider.status}
                              </div>
                            </div>
                          ) : (
                            <span className="text-amber-600 dark:text-amber-400 font-semibold">
                              {o.status === 'rider_rejected' ? 'Rejected — Reassign' : 'Unassigned'}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => setSelectedOrderId(o.id)}
                            className="px-3 py-1.5 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 font-semibold hover:opacity-90"
                          >
                            {o.rider ? 'Manage / Reassign' : 'Assign Rider'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* RIGHT DRAWER: ORDER DETAILS + ELIGIBLE RIDER SELECTION */}
          {selectedOrder && (
            <div className="xl:col-span-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5 space-y-5 h-fit">
              <div className="flex items-start justify-between gap-3 pb-4 border-b border-zinc-200 dark:border-zinc-800">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    Order Command & Rider Assignment
                  </p>
                  <h3 className="text-lg font-extrabold font-mono text-zinc-900 dark:text-white mt-0.5">
                    {selectedOrder.orderNumber}
                  </h3>
                  <p className="text-xs text-zinc-500 mt-1">
                    {selectedOrder.restaurantName} → {selectedOrder.deliveryAddress}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedOrderId(null);
                    onClearFocusOrder?.();
                  }}
                  className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Customer & Financial Summary */}
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800">
                  <p className="text-zinc-500">Customer</p>
                  <p className="font-bold text-zinc-900 dark:text-zinc-100 mt-0.5">{selectedOrder.customerName}</p>
                  <p className="text-zinc-500 flex items-center gap-1 mt-1">
                    <Phone className="w-3 h-3" /> {selectedOrder.contactPhone}
                  </p>
                </div>
                <div className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800">
                  <p className="text-zinc-500">Totals & OTP</p>
                  <p className="font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-100 mt-0.5">
                    ৳{selectedOrder.totalAmount} · {selectedOrder.paymentMethod.toUpperCase()}
                  </p>
                  <p className="text-zinc-500 mt-1">
                    Delivery OTP: <span className="font-mono font-bold text-zinc-900 dark:text-zinc-100">{selectedOrder.deliveryOtp}</span>
                  </p>
                </div>
              </div>

              {/* Order Items */}
              <div className="text-xs space-y-1.5">
                <p className="font-semibold text-zinc-700 dark:text-zinc-300">Ordered Items</p>
                <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 divide-y divide-zinc-100 dark:divide-zinc-900">
                  {(selectedOrder.items || []).map((it) => (
                    <div key={it.id} className="px-3 py-2 flex items-center justify-between">
                      <span className="text-zinc-800 dark:text-zinc-200">
                        <span className="font-mono font-bold">{it.quantity}×</span> {it.itemName}
                        {it.variantName ? ` (${it.variantName})` : ''}
                      </span>
                      <span className="font-mono tabular-nums font-semibold text-zinc-900 dark:text-zinc-100">
                        ৳{it.totalPrice}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Live Route Map */}
              {selectedMapMarkers.length > 0 && (
                <div className="h-44 rounded-lg overflow-hidden border border-zinc-200 dark:border-zinc-800">
                  <DeliveryMap
                    center={{ lat: selectedMapMarkers[0].lat, lng: selectedMapMarkers[0].lng }}
                    markers={selectedMapMarkers}
                    heightClass="h-44"
                  />
                </div>
              )}

              {/* Current Rider Controls */}
              {selectedOrder.rider && (
                <div className="p-3.5 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <p className="font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5">
                      <Bike className="w-3.5 h-3.5 text-emerald-600" />
                      Assigned: {selectedOrder.rider.fullName} ({selectedOrder.rider.phone})
                    </p>
                    <p className="text-zinc-500 mt-0.5">
                      Assignment State: <span className="font-semibold">{selectedOrder.riderAssignmentStatus || 'assigned'}</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={assignBusyId !== null}
                    onClick={() => handleRiderAction(selectedOrder, 'unassign')}
                    className="px-2.5 py-1.5 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-semibold inline-flex items-center gap-1 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                  >
                    <UserMinus className="w-3.5 h-3.5" /> Unassign Rider
                  </button>
                </div>
              )}

              {/* Searchable Eligible Rider Selection Panel */}
              <div className="space-y-3 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5">
                    <UserCheck className="w-4 h-4 text-rose-600" />
                    Admin Rider Selection & Assignment
                  </h4>
                  <label className="text-[11px] text-zinc-500 inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showIneligible}
                      onChange={(e) => setShowIneligible(e.target.checked)}
                    />
                    Show ineligible
                  </label>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={riderSearch}
                    onChange={(e) => setRiderSearch(e.target.value)}
                    placeholder="Search rider name, code, phone, zone..."
                    className="w-full h-9 pl-8 pr-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-900 dark:text-zinc-100"
                  />
                </div>

                {isSuperAdmin && (
                  <input
                    value={overrideReason}
                    onChange={(e) => setOverrideReason(e.target.value)}
                    placeholder="Optional Super Admin override reason (only required if assigning an ineligible rider)"
                    className="w-full h-8 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[11px] text-zinc-900 dark:text-zinc-100"
                  />
                )}

                {eligibleLoading ? (
                  <p className="text-xs text-zinc-500 py-4 text-center">Evaluating rider availability & proximity...</p>
                ) : filteredRiders.length === 0 ? (
                  <div className="p-4 rounded-lg border border-dashed border-zinc-300 dark:border-zinc-700 text-center text-xs text-zinc-500">
                    No riders registered yet. Register and approve a Rider Partner under Rider Management to assign deliveries.
                  </div>
                ) : (
                  <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                    {filteredRiders.map((r) => (
                      <div
                        key={r.id}
                        className={`p-3 rounded-lg border text-xs ${
                          r.isCurrentlyAssigned
                            ? 'border-emerald-400 bg-emerald-50/30 dark:bg-emerald-950/20'
                            : r.eligible
                            ? 'border-zinc-200 dark:border-zinc-800'
                            : 'border-zinc-200/70 dark:border-zinc-800/70 opacity-75'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-bold text-zinc-900 dark:text-zinc-100">
                              {r.fullName}{' '}
                              <span className="font-mono text-[11px] font-normal text-zinc-500">
                                {r.riderCode || `#${r.id}`}
                              </span>
                            </div>
                            <div className="text-[11px] text-zinc-500 mt-0.5">
                              {r.vehicleType} · {r.zoneName} · Active {r.activeOrderCount}/{r.maxActiveOrders || 2} · Today {r.todayCompletedDeliveries}
                              {r.distanceToPickupKm !== null ? ` · ${r.distanceToPickupKm} km (~${r.estimatedTravelMins}m)` : ''}
                            </div>
                            {!r.eligible && (
                              <div className="text-[11px] text-amber-600 dark:text-amber-400 mt-1 flex items-center gap-1">
                                <AlertTriangle className="w-3 h-3 shrink-0" />
                                {r.ineligibilityReasons.join(' · ')}
                              </div>
                            )}
                          </div>
                          <div className="shrink-0">
                            {r.isCurrentlyAssigned ? (
                              <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1">
                                <CheckCircle2 className="w-3.5 h-3.5" /> Assigned
                              </span>
                            ) : r.eligible ? (
                              <button
                                type="button"
                                disabled={assignBusyId !== null}
                                onClick={() =>
                                  handleRiderAction(
                                    selectedOrder,
                                    selectedOrder.riderId ? 'reassign' : 'assign',
                                    r.id,
                                    false
                                  )
                                }
                                className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white font-semibold hover:bg-rose-700 disabled:opacity-50"
                              >
                                {selectedOrder.riderId ? 'Reassign' : 'Assign'}
                              </button>
                            ) : isSuperAdmin ? (
                              <button
                                type="button"
                                disabled={assignBusyId !== null || !overrideReason.trim()}
                                title={!overrideReason.trim() ? 'Enter an override reason above first' : 'Super Admin Override'}
                                onClick={() =>
                                  handleRiderAction(
                                    selectedOrder,
                                    selectedOrder.riderId ? 'reassign' : 'assign',
                                    r.id,
                                    true
                                  )
                                }
                                className="px-2.5 py-1.5 rounded-lg border border-amber-400 text-amber-700 dark:text-amber-300 font-semibold disabled:opacity-40 inline-flex items-center gap-1"
                              >
                                <ShieldAlert className="w-3 h-3" /> Override
                              </button>
                            ) : (
                              <span className="text-[11px] text-zinc-400">Ineligible</span>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Status Timeline */}
              {selectedOrder.statusHistory?.length > 0 && (
                <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 space-y-1.5">
                  <p className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5" /> Status Audit Timeline
                  </p>
                  <div className="space-y-1.5 max-h-40 overflow-y-auto">
                    {selectedOrder.statusHistory.map((h) => (
                      <div key={h.id} className="text-[11px] flex items-start justify-between gap-2 text-zinc-600 dark:text-zinc-400">
                        <span>
                          <strong className="uppercase text-zinc-900 dark:text-zinc-100">{h.status.replace(/_/g, ' ')}</strong> — {h.note}
                        </span>
                        <span className="font-mono text-zinc-400 shrink-0">
                          {new Date(h.createdAt).toLocaleTimeString()}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Cancel Reason Modal */}
      {cancelOrder && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmCancel}
            className="w-full max-w-md rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5 space-y-4"
          >
            <h3 className="text-base font-bold text-zinc-900 dark:text-white">
              Cancel Order {cancelOrder.orderNumber}
            </h3>
            <p className="text-xs text-zinc-500">
              Admin cancellation requires an audited reason recorded in the order timeline and audit log.
            </p>
            <textarea
              required
              rows={3}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Enter verified cancellation reason..."
              className="w-full p-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-900 dark:text-zinc-100"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCancelOrder(null)}
                className="px-3.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-semibold"
              >
                Back
              </button>
              <button
                type="submit"
                className="px-3.5 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700"
              >
                Confirm Cancellation
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
