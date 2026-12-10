import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarClock,
  Loader2,
  LocateFixed,
  MapPin,
  Minus,
  Plus,
  Route,
  ShoppingBag,
  Store,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import {
  CartItem,
  Coupon,
  DeliveryZone,
  OrderRecord,
  PaymentMethod,
  PlatformSettings,
  Restaurant,
  RouteQuoteResponse,
  UserAddress,
} from '../../types';
import { FoodImage } from '../shared/FoodImage';

interface CartCheckoutDrawerProps {
  open: boolean;
  onClose: () => void;
  cart: CartItem[];
  restaurants: Restaurant[];
  selectedZone: DeliveryZone | null;
  deliveryAddress: string;
  deliveryCoords: { lat: number; lng: number } | null;
  savedAddresses: UserAddress[];
  availableCoupons: Coupon[];
  walletBalance: number;
  defaultPhone: string;
  appliedCouponCode: string;
  onChangeCouponCode: (code: string) => void;
  onUpdateQty: (cartKey: string, delta: number) => void;
  onRemoveItem: (cartKey: string) => void;
  onClearCart: () => void;
  isAuthenticated: boolean;
  onRequireAuth: () => Promise<boolean>;
  onOrdersPlaced: (orders: OrderRecord[], sessionNumber?: string) => void;
  onOpenLocationModal: () => void;
  platformSettings?: PlatformSettings | null;
}

export const CartCheckoutDrawer: React.FC<CartCheckoutDrawerProps> = ({
  open,
  onClose,
  cart,
  restaurants,
  selectedZone,
  deliveryAddress,
  deliveryCoords,
  savedAddresses,
  availableCoupons,
  walletBalance,
  defaultPhone,
  appliedCouponCode,
  onChangeCouponCode,
  onUpdateQty,
  onRemoveItem,
  onClearCart,
  isAuthenticated,
  onRequireAuth,
  onOrdersPlaced,
  onOpenLocationModal,
  platformSettings,
}) => {
  const [address, setAddress] = useState(deliveryAddress);
  const [activeCoords, setActiveCoords] = useState<{ lat: number; lng: number } | null>(deliveryCoords);
  const [phone, setPhone] = useState(defaultPhone || '');
  const [instructions, setInstructions] = useState('');
  const [isAsap, setIsAsap] = useState(true);
  const [scheduledFor, setScheduledFor] = useState('Today, 7:30 PM');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cod');
  const [couponDiscount, setCouponDiscount] = useState(0);
  const [couponMessage, setCouponMessage] = useState<string | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);

  // Live Google Routes API quotes keyed by restaurantId
  const [routeQuotes, setRouteQuotes] = useState<Record<number, RouteQuoteResponse>>({});
  const [routeErrors, setRouteErrors] = useState<Record<number, string>>({});
  const [routesLoading, setRoutesLoading] = useState(false);

  useEffect(() => {
    if (deliveryAddress) setAddress(deliveryAddress);
  }, [deliveryAddress]);

  useEffect(() => {
    setActiveCoords(deliveryCoords);
  }, [deliveryCoords]);

  useEffect(() => {
    if (defaultPhone) setPhone(defaultPhone);
  }, [defaultPhone]);

  // Group items by restaurant for Multi-Restaurant Cart
  const rawGroups = useMemo(() => {
    const map = new Map<
      number,
      { restaurantId: number; restaurantName: string; restaurant: Restaurant | null; items: CartItem[] }
    >();
    for (const item of cart) {
      const existing = map.get(item.restaurantId);
      if (existing) {
        existing.items.push(item);
      } else {
        const rest = restaurants.find((r) => r.id === item.restaurantId) ?? null;
        map.set(item.restaurantId, {
          restaurantId: item.restaurantId,
          restaurantName: rest?.name ?? item.restaurantName,
          restaurant: rest,
          items: [item],
        });
      }
    }
    return Array.from(map.values()).map((grp) => ({
      ...grp,
      subtotal: grp.items.reduce((s, i) => s + i.unitPrice * i.quantity, 0),
    }));
  }, [cart, restaurants]);

  // Compute real driving road distance & dynamic delivery fee via Google Routes API
  useEffect(() => {
    if (!open || rawGroups.length === 0 || !activeCoords) {
      setRouteQuotes({});
      setRouteErrors({});
      return;
    }

    let cancelled = false;
    setRoutesLoading(true);
    setRouteErrors({});

    Promise.all(
      rawGroups.map(async (grp) => {
        if (!grp.restaurant) return { id: grp.restaurantId, error: 'Restaurant location unavailable.' };
        try {
          const quote = await apiFetch<RouteQuoteResponse>('/api/maps/routes/compute', {
            method: 'POST',
            body: JSON.stringify({
              originLat: grp.restaurant.lat,
              originLng: grp.restaurant.lng,
              destLat: activeCoords.lat,
              destLng: activeCoords.lng,
              routeType: 'restaurant_to_customer',
              foodSubtotal: grp.subtotal,
              restaurantFreeDelivery: Boolean(grp.restaurant.freeDelivery),
            }),
          });
          return { id: grp.restaurantId, quote };
        } catch (err: any) {
          return {
            id: grp.restaurantId,
            error: err?.message || 'Unable to compute driving route via Google Routes API.',
          };
        }
      })
    ).then((results) => {
      if (cancelled) return;
      const nextQuotes: Record<number, RouteQuoteResponse> = {};
      const nextErrors: Record<number, string> = {};
      for (const r of results) {
        if (r.quote) nextQuotes[r.id] = r.quote;
        if (r.error) nextErrors[r.id] = r.error;
      }
      setRouteQuotes(nextQuotes);
      setRouteErrors(nextErrors);
      setRoutesLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [open, rawGroups, activeCoords]);

  const groupedCart = useMemo(() => {
    return rawGroups.map((grp) => {
      const rq = routeQuotes[grp.restaurantId];
      const routeError = routeErrors[grp.restaurantId] || null;
      const deliveryFee = rq ? rq.deliveryQuote.deliveryFee : 0;
      const roadDistanceKm = rq ? rq.route.distanceKm : null;
      const routeDurationMins = rq ? rq.route.durationMins : null;
      const withinRadius = rq ? rq.deliveryQuote.withinMaxRadius : true;
      const serviceFee = platformSettings?.serviceCharge ?? 15;
      const minOrder = grp.restaurant?.minOrderAmount ?? 150;
      const prepMins = grp.restaurant?.avgPrepTimeMins ?? 20;
      const etaMins = routeDurationMins !== null ? prepMins + routeDurationMins : prepMins;
      return {
        ...grp,
        deliveryFee,
        roadDistanceKm,
        routeDurationMins,
        withinRadius,
        routeError,
        hasRouteQuote: Boolean(rq),
        serviceFee,
        minOrder,
        minOrderMet: grp.subtotal >= minOrder,
        etaMins,
      };
    });
  }, [rawGroups, routeQuotes, routeErrors, platformSettings]);

  if (!open) return null;

  const isMultiRestaurant = groupedCart.length > 1;
  const combinedSubtotal = groupedCart.reduce((s, g) => s + g.subtotal, 0);
  const combinedDeliveryFee = groupedCart.reduce((s, g) => s + g.deliveryFee, 0);
  const combinedServiceFee = groupedCart.reduce((s, g) => s + g.serviceFee, 0);
  const taxRate =
    platformSettings?.taxPercent !== undefined
      ? platformSettings.taxPercent / 100
      : selectedZone?.taxRate ?? 0.05;
  const netFoodBase = Math.max(0, combinedSubtotal - couponDiscount);
  const taxAmount = Math.round(netFoodBase * taxRate * 100) / 100;
  const grandTotal =
    Math.round(
      Math.max(0, netFoodBase + combinedDeliveryFee + combinedServiceFee + taxAmount) * 100
    ) / 100;

  const unmetGroups = groupedCart.filter((g) => !g.minOrderMet);
  const outOfRadiusGroups = groupedCart.filter((g) => g.hasRouteQuote && !g.withinRadius);
  const erroredRoutes = groupedCart.filter((g) => Boolean(g.routeError));
  const allMinsMet = unmetGroups.length === 0;
  const canPlaceOrder =
    Boolean(activeCoords) &&
    allMinsMet &&
    outOfRadiusGroups.length === 0 &&
    erroredRoutes.length === 0 &&
    !routesLoading;

  const enabledPayments = platformSettings?.enabledPaymentMethodsJson ?? [
    'cod',
    'bkash',
    'nagad',
    'card',
    'wallet',
  ];

  const handleValidateCoupon = async (codeToTry?: string) => {
    const code = (codeToTry ?? appliedCouponCode).trim().toUpperCase();
    if (!code) return;
    setCouponError(null);
    setCouponMessage(null);
    try {
      const res = await apiFetch<{ valid: boolean; discountAmount: number; coupon: Coupon }>(
        '/api/coupons/validate',
        {
          method: 'POST',
          body: JSON.stringify({
            code,
            subtotal: combinedSubtotal,
            deliveryFee: combinedDeliveryFee,
            restaurantId: groupedCart.length === 1 ? groupedCart[0].restaurantId : undefined,
          }),
        }
      );
      onChangeCouponCode(code);
      setCouponDiscount(res.discountAmount);
      setCouponMessage(`${code} applied — saving ৳${res.discountAmount}`);
    } catch (err: any) {
      setCouponDiscount(0);
      setCouponError(err?.message || 'Coupon could not be applied.');
    }
  };

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    setCheckoutError(null);
    if (groupedCart.length === 0) return;

    if (!activeCoords) {
      setCheckoutError('Please set your real GPS or geocoded delivery location first.');
      return;
    }

    if (!isAuthenticated) {
      const ok = await onRequireAuth();
      if (!ok) return;
    }

    if (!allMinsMet) {
      const firstUnmet = unmetGroups[0];
      setCheckoutError(
        `Minimum order for ${firstUnmet.restaurantName} is ৳${firstUnmet.minOrder} (add ৳${Math.round(
          firstUnmet.minOrder - firstUnmet.subtotal
        )} more).`
      );
      return;
    }
    if (outOfRadiusGroups.length > 0) {
      setCheckoutError(
        `${outOfRadiusGroups[0].restaurantName} is ${outOfRadiusGroups[0].roadDistanceKm} km away by road, exceeding maximum delivery radius.`
      );
      return;
    }
    if (!address.trim() || !phone.trim()) {
      setCheckoutError('Please provide both delivery address and contact phone number.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{
        session: { sessionNumber: string };
        orders: OrderRecord[];
        earnedPoints: number;
      }>('/api/v2/checkout/multi', {
        method: 'POST',
        body: JSON.stringify({
          deliveryAddress: address.trim(),
          deliveryArea: selectedZone?.name ?? groupedCart[0].restaurant?.area ?? 'Verified Area',
          deliveryLat: activeCoords.lat,
          deliveryLng: activeCoords.lng,
          contactPhone: phone.trim(),
          deliveryInstructions: instructions.trim(),
          isAsap,
          scheduledFor: isAsap ? undefined : scheduledFor,
          paymentMethod,
          couponCode: couponDiscount > 0 ? appliedCouponCode : undefined,
          groups: groupedCart.map((g) => ({
            restaurantId: g.restaurantId,
            items: g.items.map((c) => ({
              foodItemId: c.foodItemId,
              variantName: c.variantName,
              addons: c.addons.map((a) => ({ name: a.name, price: a.price })),
              quantity: c.quantity,
              specialInstructions: c.specialInstructions,
            })),
          })),
        }),
      });
      onClearCart();
      setCouponDiscount(0);
      setCouponMessage(null);
      onOrdersPlaced(res.orders, res.session?.sessionNumber);
    } catch (err: any) {
      setCheckoutError(err?.message || 'Checkout failed. Please review your details.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[2px]">
      <div className="w-full max-w-md bg-white h-full flex flex-col shadow-2xl border-l border-zinc-200">
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-200">
          <div>
            <h2 className="text-base font-bold text-zinc-900">
              {isMultiRestaurant ? `Multi-Restaurant Cart (${groupedCart.length})` : 'Your Cart & Checkout'}
            </h2>
            <p className="text-xs text-zinc-500">
              {groupedCart.length === 0
                ? 'Select dishes from verified partner kitchens'
                : groupedCart.map((g) => g.restaurantName).join(' + ')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
            aria-label="Close cart"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {cart.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <ShoppingBag className="w-10 h-10 text-zinc-300 mb-3" />
            <p className="text-base font-semibold text-zinc-900">Your cart is empty</p>
            <p className="text-sm text-zinc-500 mt-1">
              Add verified menu items from any Food Express partner restaurant to calculate real road-distance delivery fees.
            </p>
          </div>
        ) : (
          <form onSubmit={handleCheckout} className="flex-1 flex flex-col overflow-hidden">
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
              {/* Verified Delivery Coordinates Gate */}
              {!activeCoords ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 space-y-2.5 text-xs text-rose-900">
                  <div className="flex items-start gap-2">
                    <MapPin className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold">Real Delivery Location Required</p>
                      <p className="mt-0.5 leading-relaxed">
                        Set your real GPS or geocoded street address so Google Routes API can compute exact road distance, traffic-aware ETA, and delivery fee.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenLocationModal}
                    className="w-full py-2 rounded-lg bg-[#E21B70] text-white font-semibold inline-flex items-center justify-center gap-1.5"
                  >
                    <LocateFixed className="w-3.5 h-3.5" />
                    Set My Real Delivery Location
                  </button>
                </div>
              ) : (
                <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-zinc-900 truncate flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-[#E21B70] shrink-0" />
                      {address || 'Verified GPS Pin'}
                    </p>
                    <p className="text-[11px] font-mono text-zinc-500">
                      GPS: {activeCoords.lat.toFixed(5)}, {activeCoords.lng.toFixed(5)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenLocationModal}
                    className="text-[#E21B70] font-semibold hover:underline shrink-0"
                  >
                    Change
                  </button>
                </div>
              )}

              {isMultiRestaurant && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 flex gap-2.5">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">Multi-Restaurant Checkout Notice</p>
                    <p className="mt-0.5 leading-relaxed">
                      You are ordering from {groupedCart.length} separate partner kitchens. Each kitchen receives an independent order with its own Google Routes road-distance delivery fee and rider.
                    </p>
                  </div>
                </div>
              )}

              {/* Grouped Items by Restaurant */}
              <div className="space-y-4">
                {groupedCart.map((group) => (
                  <div
                    key={group.restaurantId}
                    className="rounded-xl border border-zinc-200 bg-zinc-50/40 p-3.5 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-zinc-200">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-zinc-900 flex items-center gap-1.5 truncate">
                          <Store className="w-3.5 h-3.5 text-[#E21B70] shrink-0" />
                          {group.restaurantName}
                        </p>
                        <p className="text-[11px] text-zinc-500 flex items-center gap-1">
                          {routesLoading ? (
                            <span>Calculating road route...</span>
                          ) : group.roadDistanceKm !== null ? (
                            <>
                              <Route className="w-3 h-3 text-emerald-600 shrink-0" />
                              <span>
                                {group.roadDistanceKm} km road · Est. {group.etaMins} min · Delivery{' '}
                                {group.deliveryFee === 0 ? 'Free' : `৳${group.deliveryFee.toFixed(2)}`}
                              </span>
                            </>
                          ) : (
                            <span>Set location for road-distance delivery quote</span>
                          )}
                        </p>
                      </div>
                      <span className="text-xs font-mono tabular-nums font-bold text-zinc-900">
                        ৳{group.subtotal.toFixed(2)}
                      </span>
                    </div>

                    {group.routeError && (
                      <p className="text-[11px] font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5">
                        Route error: {group.routeError}
                      </p>
                    )}

                    {group.hasRouteQuote && !group.withinRadius && (
                      <p className="text-[11px] font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5">
                        Outside delivery radius ({group.roadDistanceKm} km by road).
                      </p>
                    )}

                    {!group.minOrderMet && (
                      <p className="text-[11px] font-medium text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                        Add ৳{Math.round(group.minOrder - group.subtotal)} more from {group.restaurantName} (min ৳
                        {group.minOrder}).
                      </p>
                    )}

                    <div className="space-y-3">
                      {group.items.map((item) => (
                        <div
                          key={item.cartKey}
                          className="flex gap-3 pb-3 border-b border-zinc-100 last:border-b-0 last:pb-0"
                        >
                          <FoodImage
                            src={item.imageUrl}
                            alt={item.name}
                            className="w-14 h-14 rounded-lg object-cover shrink-0"
                          />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-sm font-semibold text-zinc-900 truncate">{item.name}</p>
                              <button
                                type="button"
                                onClick={() => onRemoveItem(item.cartKey)}
                                className="text-zinc-400 hover:text-red-600 p-0.5"
                                aria-label={`Remove ${item.name}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            {item.variantName && <p className="text-xs text-zinc-500">{item.variantName}</p>}
                            {item.addons.length > 0 && (
                              <p className="text-xs text-zinc-500 truncate">
                                + {item.addons.map((a) => a.name).join(', ')}
                              </p>
                            )}
                            <div className="flex items-center justify-between mt-2">
                              <span className="text-sm font-mono tabular-nums font-semibold text-zinc-900">
                                ৳{(item.unitPrice * item.quantity).toFixed(2)}
                              </span>
                              <div className="inline-flex items-center gap-2 border border-zinc-200 rounded-lg px-1.5 py-0.5 bg-white">
                                <button
                                  type="button"
                                  onClick={() => onUpdateQty(item.cartKey, -1)}
                                  className="p-1 text-zinc-600 hover:text-zinc-900"
                                  aria-label="Decrease quantity"
                                >
                                  <Minus className="w-3.5 h-3.5" />
                                </button>
                                <span className="text-xs font-mono tabular-nums font-semibold w-5 text-center">
                                  {item.quantity}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => onUpdateQty(item.cartKey, 1)}
                                  className="p-1 text-zinc-600 hover:text-zinc-900"
                                  aria-label="Increase quantity"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              {/* Coupon */}
              <div className="space-y-2">
                <label className="text-xs font-semibold text-zinc-700 flex items-center gap-1.5">
                  <Tag className="w-3.5 h-3.5 text-[#E21B70]" />
                  Promo Voucher
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={appliedCouponCode}
                    onChange={(e) => onChangeCouponCode(e.target.value.toUpperCase())}
                    placeholder="Enter promo code"
                    className="flex-1 h-10 px-3 rounded-lg border border-zinc-300 text-xs font-mono uppercase focus:outline-none focus:border-[#E21B70]"
                  />
                  <button
                    type="button"
                    onClick={() => handleValidateCoupon()}
                    className="px-4 h-10 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold whitespace-nowrap"
                  >
                    Apply
                  </button>
                </div>
                {availableCoupons.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {availableCoupons.slice(0, 4).map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => handleValidateCoupon(c.code)}
                        className="text-[11px] font-mono px-2 py-1 rounded border border-zinc-200 hover:border-rose-400 text-zinc-700"
                      >
                        {c.code}
                      </button>
                    ))}
                  </div>
                )}
                {couponMessage && <p className="text-xs text-emerald-700 font-medium">{couponMessage}</p>}
                {couponError && <p className="text-xs text-red-600">{couponError}</p>}
              </div>

              {/* Delivery Details */}
              <div className="space-y-3 border-t border-zinc-200 pt-4">
                <p className="text-xs font-semibold text-zinc-700">Delivery Details</p>
                {savedAddresses.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {savedAddresses.map((addr) => (
                      <button
                        key={addr.id}
                        type="button"
                        onClick={() => {
                          setAddress(`${addr.streetAddress}, ${addr.area}`);
                          setActiveCoords({ lat: addr.lat, lng: addr.lng });
                        }}
                        className="text-xs px-2.5 py-1 rounded-lg border border-zinc-200 hover:border-zinc-400 text-zinc-700"
                      >
                        {addr.label}: {addr.area}
                      </button>
                    ))}
                  </div>
                )}
                <input
                  type="text"
                  required
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="House, Road, Floor / Flat, Area"
                  className="w-full h-10 px-3 rounded-lg border border-zinc-300 text-sm focus:outline-none focus:border-[#E21B70]"
                />
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Contact phone number"
                  className="w-full h-10 px-3 rounded-lg border border-zinc-300 text-sm focus:outline-none focus:border-[#E21B70]"
                />
                <input
                  type="text"
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  placeholder="Delivery instructions (e.g. Call at gate)"
                  className="w-full h-10 px-3 rounded-lg border border-zinc-300 text-sm focus:outline-none focus:border-[#E21B70]"
                />

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setIsAsap(true)}
                    className={`py-2 px-3 rounded-lg border text-xs font-semibold transition-colors ${
                      isAsap
                        ? 'border-zinc-900 bg-zinc-900 text-white'
                        : 'border-zinc-200 text-zinc-700 hover:border-zinc-300'
                    }`}
                  >
                    ASAP Delivery
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsAsap(false)}
                    className={`py-2 px-3 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                      !isAsap
                        ? 'border-zinc-900 bg-zinc-900 text-white'
                        : 'border-zinc-200 text-zinc-700 hover:border-zinc-300'
                    }`}
                  >
                    <CalendarClock className="w-3.5 h-3.5" />
                    Schedule
                  </button>
                </div>
                {!isAsap && (
                  <select
                    value={scheduledFor}
                    onChange={(e) => setScheduledFor(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-zinc-300 text-sm bg-white"
                  >
                    <option>Today, 1:30 PM</option>
                    <option>Today, 5:00 PM</option>
                    <option>Today, 7:30 PM</option>
                    <option>Today, 9:00 PM</option>
                  </select>
                )}
              </div>

              {/* Payment Method */}
              <div className="space-y-2 border-t border-zinc-200 pt-4">
                <p className="text-xs font-semibold text-zinc-700">Payment Method</p>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: 'cod', label: 'Cash on Delivery' },
                      { id: 'bkash', label: 'bKash Gateway' },
                      { id: 'nagad', label: 'Nagad Gateway' },
                      { id: 'card', label: 'Visa / Mastercard' },
                      { id: 'wallet', label: `Wallet (৳${walletBalance.toFixed(2)})` },
                    ] as { id: PaymentMethod; label: string }[]
                  )
                    .filter((pm) => enabledPayments.includes(pm.id))
                    .map((pm) => (
                      <button
                        key={pm.id}
                        type="button"
                        onClick={() => setPaymentMethod(pm.id)}
                        className={`py-2.5 px-3 rounded-lg border text-xs font-medium text-left transition-colors ${
                          paymentMethod === pm.id
                            ? 'border-[#E21B70] bg-rose-50/70 text-rose-900 font-semibold'
                            : 'border-zinc-200 text-zinc-700 hover:border-zinc-300'
                        }`}
                      >
                        {pm.label}
                      </button>
                    ))}
                </div>
              </div>

              {/* Decimal-Safe Itemized Price Summary */}
              <div className="space-y-1.5 border-t border-zinc-200 pt-4 text-xs text-zinc-600">
                <div className="flex justify-between">
                  <span>
                    Food Subtotal ({groupedCart.length} kitchen{groupedCart.length > 1 ? 's' : ''})
                  </span>
                  <span className="font-mono tabular-nums">৳{combinedSubtotal.toFixed(2)}</span>
                </div>
                {couponDiscount > 0 && (
                  <div className="flex justify-between text-emerald-700 font-semibold">
                    <span>Promo Discount ({appliedCouponCode})</span>
                    <span className="font-mono tabular-nums">-৳{couponDiscount.toFixed(2)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span>Road-Distance Delivery Fee (Google Routes)</span>
                  <span className="font-mono tabular-nums">
                    {!activeCoords
                      ? 'Set location'
                      : routesLoading
                      ? 'Computing...'
                      : combinedDeliveryFee === 0
                      ? 'Free'
                      : `৳${combinedDeliveryFee.toFixed(2)}`}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Platform Service Fee</span>
                  <span className="font-mono tabular-nums">৳{combinedServiceFee.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span>VAT / Tax ({Math.round(taxRate * 100)}%)</span>
                  <span className="font-mono tabular-nums">৳{taxAmount.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-base font-bold text-zinc-900 pt-2 border-t border-zinc-100">
                  <span>Total Customer Payable</span>
                  <span className="font-mono tabular-nums">৳{grandTotal.toFixed(2)}</span>
                </div>
              </div>

              {checkoutError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
                  {checkoutError}
                </div>
              )}
            </div>

            <div className="p-4 border-t border-zinc-200 bg-white">
              <button
                type="submit"
                disabled={submitting || !canPlaceOrder}
                className="w-full h-12 rounded-xl bg-[#E21B70] hover:bg-[#c81662] disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                {(submitting || routesLoading) && <Loader2 className="w-4 h-4 animate-spin" />}
                {!activeCoords
                  ? 'Set Real Location to Checkout'
                  : isAuthenticated
                  ? isMultiRestaurant
                    ? `Place ${groupedCart.length} Orders · ৳${grandTotal.toFixed(2)}`
                    : `Place Order · ৳${grandTotal.toFixed(2)}`
                  : `Sign in & Place Order · ৳${grandTotal.toFixed(2)}`}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
