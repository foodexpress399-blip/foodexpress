import React, { useCallback, useEffect, useState } from 'react';
import {
  Bike,
  CheckCircle2,
  LocateFixed,
  MapPin,
  Phone,
  ShieldCheck,
  Star,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { OrderRecord, Rider } from '../../types';
import { DeliveryMap, MapMarkerPoint } from '../shared/DeliveryMap';
import { RiderV2Panel } from './RiderV2Panel';

interface RiderPortalProps {
  orders: OrderRecord[];
  onRefreshOrders: () => Promise<void>;
  isAuthenticated: boolean;
  onRequireAuth: () => Promise<boolean>;
}

export const RiderPortal: React.FC<RiderPortalProps> = ({
  orders,
  onRefreshOrders,
  isAuthenticated,
  onRequireAuth,
}) => {
  const [riders, setRiders] = useState<Rider[]>([]);
  const [selectedRiderId, setSelectedRiderId] = useState<number>(1);
  const [otpInput, setOtpInput] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showRegister, setShowRegister] = useState(false);

  // Registration state
  const [regName, setRegName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regVehicle, setRegVehicle] = useState('Motorbike');
  const [regPlate, setRegPlate] = useState('');

  const loadRiders = useCallback(async () => {
    try {
      const list = await apiFetch<Rider[]>('/api/riders');
      setRiders(list);
      if (list.length > 0 && !list.some((r) => r.id === selectedRiderId)) {
        setSelectedRiderId(list[0].id);
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to load riders.');
    }
  }, [selectedRiderId]);

  useEffect(() => {
    loadRiders();
  }, [loadRiders]);

  const activeRider = riders.find((r) => r.id === selectedRiderId) ?? riders[0] ?? null;

  const availableDeliveries = orders.filter(
    (o) => !o.riderId && ['confirmed', 'preparing', 'ready'].includes(o.status)
  );
  const myActiveOrder = orders.find(
    (o) =>
      o.riderId === activeRider?.id &&
      !['delivered', 'cancelled'].includes(o.status)
  );
  const myCompletedOrders = orders.filter(
    (o) => o.riderId === activeRider?.id && o.status === 'delivered'
  );

  const ensureAuth = async () => {
    if (isAuthenticated) return true;
    return await onRequireAuth();
  };

  const toggleAvailability = async () => {
    if (!activeRider || !(await ensureAuth())) return;
    const nextStatus = activeRider.status === 'offline' ? 'available' : 'offline';
    await apiFetch(`/api/riders/${activeRider.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: nextStatus }),
    });
    setNotice(`Rider status updated to ${nextStatus}.`);
    await loadRiders();
  };

  const respondToAdminAssignment = async (
    orderId: number,
    decision: 'accept' | 'reject',
    reason = ''
  ) => {
    if (!activeRider || !(await ensureAuth())) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/riders/${activeRider.id}/assignments/${orderId}/respond`, {
        method: 'POST',
        body: JSON.stringify({ decision, reason }),
      });
      setNotice(
        decision === 'accept'
          ? 'Assignment accepted! Proceed to restaurant for pickup.'
          : 'Assignment declined. Order returned to Super Admin dispatch queue.'
      );
      await Promise.all([loadRiders(), onRefreshOrders()]);
    } catch (err: any) {
      setError(err?.message || 'Unable to respond to delivery assignment.');
    } finally {
      setBusy(false);
    }
  };

  const acceptDelivery = async (orderId: number) => {
    if (!activeRider || !(await ensureAuth())) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/riders/${activeRider.id}/accept-order`, {
        method: 'POST',
        body: JSON.stringify({ orderId }),
      });
      setNotice('Delivery assigned! Navigate to restaurant for pickup.');
      await Promise.all([loadRiders(), onRefreshOrders()]);
    } catch (err: any) {
      setError(err?.message || 'Could not accept delivery.');
    } finally {
      setBusy(false);
    }
  };

  const advanceOrder = async (
    order: OrderRecord,
    status: 'picked_up' | 'on_the_way' | 'delivered',
    note: string
  ) => {
    if (!(await ensureAuth())) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/orders/${order.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({
          status,
          note,
          riderId: activeRider?.id,
          otp: status === 'delivered' ? otpInput : undefined,
        }),
      });
      if (status === 'delivered') setOtpInput('');
      setNotice(`Order ${order.orderNumber} updated to ${status.replace(/_/g, ' ')}.`);
      await Promise.all([loadRiders(), onRefreshOrders()]);
    } catch (err: any) {
      setError(err?.message || 'Status update failed.');
    } finally {
      setBusy(false);
    }
  };

  const pushRealGPS = () => {
    if (!activeRider || !navigator.geolocation) {
      setError('Device GPS is unavailable on this browser.');
      return;
    }
    setError(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        if (!(await ensureAuth())) return;
        await apiFetch(`/api/riders/${activeRider.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            currentLat: pos.coords.latitude,
            currentLng: pos.coords.longitude,
            orderId: myActiveOrder?.id,
          }),
        });
        setNotice(
          `Verified device GPS broadcasted (${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}).`
        );
        await Promise.all([loadRiders(), onRefreshOrders()]);
      },
      (err) =>
        setError(
          err.code === err.PERMISSION_DENIED
            ? 'Device GPS permission was denied. Enable browser location to broadcast real rider coordinates.'
            : 'Unable to read real device GPS right now.'
        ),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleRegisterRider = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!(await ensureAuth())) return;
    const created = await apiFetch<Rider>('/api/riders', {
      method: 'POST',
      body: JSON.stringify({
        fullName: regName.trim(),
        phone: regPhone.trim(),
        vehicleType: regVehicle,
        vehicleNumber: regPlate.trim(),
      }),
    });
    setRegName('');
    setShowRegister(false);
    setNotice(`${created.fullName} registered as Food Express Rider (pending admin verification).`);
    await loadRiders();
    setSelectedRiderId(created.id);
  };

  const mapMarkers: MapMarkerPoint[] = activeRider
    ? [
        {
          id: 'me-rider',
          lat: activeRider.currentLat,
          lng: activeRider.currentLng,
          label: `${activeRider.fullName} (You)`,
          sublabel: activeRider.status.replace(/_/g, ' '),
          kind: 'rider',
        },
        ...(myActiveOrder &&
        typeof myActiveOrder.restaurantLat === 'number' &&
        typeof myActiveOrder.restaurantLng === 'number'
          ? [
              {
                id: 'pickup',
                lat: myActiveOrder.restaurantLat,
                lng: myActiveOrder.restaurantLng,
                label: `Pickup: ${myActiveOrder.restaurantName}`,
                sublabel: myActiveOrder.restaurantAddress,
                kind: 'restaurant' as const,
              },
              {
                id: 'dropoff',
                lat: myActiveOrder.deliveryLat,
                lng: myActiveOrder.deliveryLng,
                label: `Dropoff: ${myActiveOrder.customerName}`,
                sublabel: myActiveOrder.deliveryAddress,
                kind: 'customer' as const,
              },
            ]
          : []),
      ]
    : [];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 pb-24 md:pb-12 space-y-6">
      {/* Rider Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-200 pb-5">
        <div>
          <p className="text-xs font-medium text-zinc-500">Delivery Rider Application</p>
          <h1 className="text-2xl font-extrabold text-zinc-900 mt-0.5 flex items-center gap-2">
            <Bike className="w-6 h-6 text-rose-600" />
            {activeRider ? activeRider.fullName : 'Rider Dispatch'}
          </h1>
          {activeRider && (
            <p className="text-xs text-zinc-500 mt-1">
              {activeRider.vehicleType} ({activeRider.vehicleNumber}) ·{' '}
              <span className="font-mono font-semibold text-zinc-800">{activeRider.rating} ★</span> ·{' '}
              {activeRider.totalDeliveries} deliveries
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={selectedRiderId}
            onChange={(e) => setSelectedRiderId(Number(e.target.value))}
            aria-label="Select rider profile"
            className="h-10 px-3 rounded-xl bg-white border border-zinc-300 text-sm font-medium"
          >
            {riders.map((r) => (
              <option key={r.id} value={r.id}>
                {r.fullName} ({r.status})
              </option>
            ))}
          </select>

          {activeRider && (
            <button
              type="button"
              onClick={toggleAvailability}
              className={`h-10 px-4 rounded-xl text-xs font-semibold border transition-colors ${
                activeRider.status === 'offline'
                  ? 'bg-zinc-100 border-zinc-300 text-zinc-700'
                  : 'bg-emerald-600 border-emerald-600 text-white'
              }`}
            >
              {activeRider.status === 'offline' ? 'Offline — Go Online' : 'Online & Available'}
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowRegister(!showRegister)}
            className="h-10 px-4 rounded-xl border border-zinc-200 bg-white hover:border-zinc-400 text-xs font-semibold text-zinc-800"
          >
            {showRegister ? 'Close Form' : 'Register Rider'}
          </button>
        </div>
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
          {error}
        </div>
      )}

      {/* Earnings Summary (Strictly Real Database Totals — Zero Fabricated Fallbacks) */}
      {activeRider ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { label: "Today's Earnings", value: `৳${(activeRider.todayEarnings ?? 0).toLocaleString()}` },
            { label: 'Weekly Earnings', value: `৳${(activeRider.weeklyEarnings ?? 0).toLocaleString()}` },
            { label: 'Monthly Earnings', value: `৳${(activeRider.monthlyEarnings ?? 0).toLocaleString()}` },
            {
              label: 'Rider Rating',
              value: activeRider.totalDeliveries > 0 ? `${activeRider.rating} / 5.0` : 'No ratings yet',
            },
          ].map((m) => (
            <div key={m.label} className="bg-white rounded-xl border border-zinc-200 p-4">
              <p className="text-xs text-zinc-500">{m.label}</p>
              <p className="text-xl font-bold font-mono tabular-nums text-zinc-900 mt-1">{m.value}</p>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-2xl border border-zinc-200 bg-white p-8 text-center space-y-2">
          <Bike className="w-8 h-8 text-zinc-400 mx-auto" />
          <p className="text-base font-bold text-zinc-900">No Registered Riders Yet</p>
          <p className="text-xs text-zinc-500 max-w-md mx-auto">
            All fictional demonstration riders have been removed. Register a real delivery rider above or approve a rider application in Master Admin.
          </p>
        </div>
      )}

      {showRegister && (
        <form
          onSubmit={handleRegisterRider}
          className="bg-white rounded-2xl border border-zinc-200 p-5 max-w-xl space-y-3"
        >
          <h3 className="text-sm font-bold text-zinc-900">Rider Registration</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              required
              value={regName}
              onChange={(e) => setRegName(e.target.value)}
              placeholder="Full name"
              className="h-10 px-3 rounded-lg border border-zinc-300 text-sm"
            />
            <input
              type="tel"
              required
              value={regPhone}
              onChange={(e) => setRegPhone(e.target.value)}
              placeholder="Phone number"
              className="h-10 px-3 rounded-lg border border-zinc-300 text-sm"
            />
            <select
              value={regVehicle}
              onChange={(e) => setRegVehicle(e.target.value)}
              className="h-10 px-3 rounded-lg border border-zinc-300 text-sm bg-white"
            >
              <option>Motorbike</option>
              <option>E-Bike</option>
              <option>Bicycle</option>
            </select>
            <input
              type="text"
              required
              value={regPlate}
              onChange={(e) => setRegPlate(e.target.value)}
              placeholder="Vehicle plate / ID"
              className="h-10 px-3 rounded-lg border border-zinc-300 text-sm font-mono"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold"
          >
            Submit Rider Application
          </button>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Active Delivery & Live Map */}
        <div className="lg:col-span-7 space-y-4">
          <div className="bg-white rounded-2xl border border-zinc-200 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-zinc-900">
                {myActiveOrder ? `Active Job · ${myActiveOrder.orderNumber}` : 'Live Dispatch Map'}
              </h2>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={pushRealGPS}
                  disabled={!activeRider}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 hover:border-zinc-400 disabled:opacity-50 text-xs font-medium text-zinc-700"
                >
                  <LocateFixed className="w-3.5 h-3.5 text-rose-600" />
                  Broadcast Real Device GPS
                </button>
              </div>
            </div>

            {activeRider && (
              <DeliveryMap
                center={{ lat: activeRider.currentLat, lng: activeRider.currentLng }}
                zoom={14}
                markers={mapMarkers}
                heightClass="h-64"
              />
            )}

            {myActiveOrder ? (
              <div className="space-y-4 pt-2 border-t border-zinc-100">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-3.5 rounded-xl bg-zinc-50 border border-zinc-200">
                    <p className="text-zinc-500">Pickup Kitchen</p>
                    <p className="text-sm font-bold text-zinc-900 mt-0.5">
                      {myActiveOrder.restaurantName}
                    </p>
                    <p className="text-zinc-600 mt-0.5">{myActiveOrder.restaurantAddress}</p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-zinc-50 border border-zinc-200">
                    <p className="text-zinc-500">Customer Dropoff</p>
                    <p className="text-sm font-bold text-zinc-900 mt-0.5">
                      {myActiveOrder.customerName}
                    </p>
                    <p className="text-zinc-600 mt-0.5">{myActiveOrder.deliveryAddress}</p>
                    <a
                      href={`tel:${myActiveOrder.contactPhone}`}
                      className="inline-flex items-center gap-1 text-rose-600 font-semibold mt-1"
                    >
                      <Phone className="w-3 h-3" /> {myActiveOrder.contactPhone}
                    </a>
                  </div>
                </div>

                {/* Admin-Assigned Delivery Accept / Reject Gate */}
                {myActiveOrder.riderAssignmentStatus === 'pending_acceptance' && (
                  <div className="p-4 rounded-xl border border-amber-300 bg-amber-50 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-wider text-amber-800">
                          Super Admin Delivery Assignment — Action Required
                        </p>
                        <p className="text-sm font-bold text-zinc-900 mt-0.5">
                          Order {myActiveOrder.orderNumber} · {myActiveOrder.paymentMethod.toUpperCase()} (৳{myActiveOrder.totalAmount})
                        </p>
                        <p className="text-xs text-zinc-600 mt-0.5">
                          {myActiveOrder.roadDistanceKm ? `${Number(myActiveOrder.roadDistanceKm).toFixed(2)} km road route · ` : ''}
                          {myActiveOrder.deliveryInstructions || 'Standard doorstep delivery'}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => respondToAdminAssignment(myActiveOrder.id, 'accept')}
                          className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
                        >
                          Accept Delivery
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            respondToAdminAssignment(myActiveOrder.id, 'reject', 'Unavailable for pickup')
                          }
                          className="px-4 py-2 rounded-lg border border-rose-300 bg-white text-rose-700 hover:bg-rose-50 text-xs font-semibold disabled:opacity-50"
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2.5">
                  {(myActiveOrder.status === 'rider_accepted' ||
                    (myActiveOrder.status === 'rider_assigned' &&
                      myActiveOrder.riderAssignmentStatus !== 'pending_acceptance')) && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        advanceOrder(myActiveOrder, 'picked_up', 'Rider picked up sealed order')
                      }
                      className="px-4 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold"
                    >
                      Confirm Order Picked Up
                    </button>
                  )}
                  {myActiveOrder.status === 'picked_up' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        advanceOrder(myActiveOrder, 'on_the_way', 'Rider en route to customer')
                      }
                      className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold"
                    >
                      Start Navigation (On the Way)
                    </button>
                  )}
                  {(myActiveOrder.status === 'on_the_way' || myActiveOrder.status === 'picked_up') && (
                    <div className="flex flex-wrap items-center gap-2 w-full pt-2 border-t border-zinc-100">
                      <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                      <input
                        type="text"
                        maxLength={4}
                        value={otpInput}
                        onChange={(e) => setOtpInput(e.target.value)}
                        placeholder={`Enter 4-digit OTP (hint: ${myActiveOrder.deliveryOtp})`}
                        className="flex-1 min-w-[200px] h-10 px-3 rounded-lg border border-zinc-300 text-sm font-mono"
                      />
                      <button
                        type="button"
                        disabled={busy || otpInput.length !== 4}
                        onClick={() =>
                          advanceOrder(
                            myActiveOrder,
                            'delivered',
                            `Delivered and verified via OTP ${otpInput}`
                          )
                        }
                        className="h-10 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold"
                      >
                        Verify OTP & Complete Delivery
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <p className="text-sm text-zinc-500">
                No active delivery assigned. Accept an incoming delivery request on the right to start.
              </p>
            )}
          </div>
        </div>

        {/* Right Column: Available Requests + Completed History */}
        <div className="lg:col-span-5 space-y-5">
          <div className="bg-white rounded-2xl border border-zinc-200 p-5 space-y-3">
            <h2 className="text-base font-bold text-zinc-900">
              Incoming Delivery Requests ({availableDeliveries.length})
            </h2>
            {availableDeliveries.length === 0 ? (
              <p className="text-xs text-zinc-500">
                All ready orders currently have assigned riders.
              </p>
            ) : (
              <div className="space-y-3">
                {availableDeliveries.map((ord) => (
                  <div
                    key={ord.id}
                    className="p-4 rounded-xl border border-zinc-200 bg-zinc-50/70 space-y-2"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono font-bold text-zinc-900">{ord.orderNumber}</span>
                      <span className="font-mono font-semibold text-emerald-700">
                        Est. Pay ৳{Math.max(55, Math.round(ord.deliveryFee + 25))}
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-zinc-900">{ord.restaurantName}</p>
                    <p className="text-xs text-zinc-600 flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                      {ord.deliveryAddress}
                    </p>
                    <button
                      type="button"
                      disabled={busy || !activeRider || activeRider.status === 'offline'}
                      onClick={() => acceptDelivery(ord.id)}
                      className="w-full h-9 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-semibold"
                    >
                      Accept Delivery
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white rounded-2xl border border-zinc-200 p-5 space-y-3">
            <h2 className="text-sm font-bold text-zinc-900 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              Recent Completed Deliveries ({myCompletedOrders.length})
            </h2>
            {myCompletedOrders.length === 0 ? (
              <p className="text-xs text-zinc-500">Completed deliveries appear here.</p>
            ) : (
              <div className="divide-y divide-zinc-100">
                {myCompletedOrders.slice(0, 5).map((o) => (
                  <div key={o.id} className="py-2.5 flex items-center justify-between text-xs">
                    <div>
                      <p className="font-semibold text-zinc-900">{o.restaurantName}</p>
                      <p className="text-zinc-500 font-mono">{o.orderNumber}</p>
                    </div>
                    <span className="font-mono font-semibold text-zinc-800 inline-flex items-center gap-1">
                      <Star className="w-3 h-3 text-amber-500 fill-amber-500" />
                      ৳{Math.round(o.totalAmount)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {activeRider && <RiderV2Panel riderId={activeRider.id} orders={orders} />}
    </div>
  );
};
