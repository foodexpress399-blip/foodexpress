import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Globe,
  Heart,
  History,
  Info,
  Loader2,
  LocateFixed,
  MapPin,
  Phone,
  Plus,
  QrCode,
  Search,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  Store,
  Trash2,
  User as UserIcon,
  Wallet,
  X,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import {
  CartItem,
  Coupon,
  DeliveryZone,
  DiscoveredPlace,
  FoodCategory,
  FoodItem,
  MePayload,
  OrderRecord,
  Promotion,
  Restaurant,
  Review,
} from '../../types';
import { FoodImage } from '../shared/FoodImage';
import { RestaurantQRModal } from '../shared/RestaurantQRModal';
import { OrderHistory } from './OrderHistory';
import { OrderTrackingPanel } from './OrderTrackingPanel';

interface CustomerPortalProps {
  subView: 'browse' | 'orders' | 'account';
  onChangeSubView: (v: 'browse' | 'orders' | 'account') => void;
  categories: FoodCategory[];
  restaurants: Restaurant[];
  allItems: FoodItem[];
  trendingItems: FoodItem[];
  promotions: Promotion[];
  coupons: Coupon[];
  zones: DeliveryZone[];
  orders: OrderRecord[];
  selectedOrderId: number | null;
  onSelectOrder: (id: number) => void;
  onRefreshOrders: () => Promise<void>;
  onRefreshCatalog?: () => Promise<void>;
  cart: CartItem[];
  onAddToCart: (item: CartItem) => void;
  onOpenCart: () => void;
  onApplyCouponAndOpenCart: (code: string) => void;
  onOpenAI: () => void;
  onOpenSupportForOrder: (order: OrderRecord) => void;
  selectedZone: DeliveryZone | null;
  deliveryAddress: string;
  deliveryCoords: { lat: number; lng: number } | null;
  onOpenLocationModal: () => void;
  onChangeLocation: (
    zone: DeliveryZone | null,
    address: string,
    coords: { lat: number; lng: number }
  ) => void;
  me: MePayload | null;
  onSignIn: () => Promise<boolean>;
  onRefreshMe: () => Promise<void>;
  activeRestaurantId: number | null;
  onSelectRestaurant: (id: number | null) => void;
}

const POPULAR_SEARCHES = ['Biryani', 'Burger', 'Pizza', 'Cafe', 'Bakery', 'Thai'];

export const CustomerPortal: React.FC<CustomerPortalProps> = ({
  subView,
  onChangeSubView,
  categories,
  restaurants,
  allItems,
  trendingItems,
  promotions,
  coupons,
  zones,
  orders,
  selectedOrderId,
  onSelectOrder,
  onRefreshOrders,
  onRefreshCatalog,
  cart,
  onAddToCart,
  onOpenCart,
  onApplyCouponAndOpenCart,
  onOpenAI,
  onOpenSupportForOrder,
  selectedZone,
  deliveryAddress,
  deliveryCoords,
  onOpenLocationModal,
  me,
  onSignIn,
  onRefreshMe,
  activeRestaurantId,
  onSelectRestaurant,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [searchHistory, setSearchHistory] = useState<string[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [sortBy, setSortBy] = useState<'popular' | 'rating' | 'fastest' | 'fee'>('popular');
  const [freeDeliveryOnly, setFreeDeliveryOnly] = useState(false);
  const [under300Only, setUnder300Only] = useState(false);
  const [ordersTab, setOrdersTab] = useState<'tracking' | 'history'>('tracking');

  // Real-world Google Places Discovery state (strictly Info Only unless onboarded as verified partner)
  const [discoveredPlaces, setDiscoveredPlaces] = useState<DiscoveredPlace[]>([]);
  const [placesLoading, setPlacesLoading] = useState(false);
  const [placesError, setPlacesError] = useState<string | null>(null);
  const [placesQueryLabel, setPlacesQueryLabel] = useState<string>('Nearby restaurants');

  // Restaurant detail state
  const [restaurantReviews, setRestaurantReviews] = useState<Review[]>([]);
  const [activeMenuSection, setActiveMenuSection] = useState<string>('All');
  const [qrRestId, setQrRestId] = useState<number | null>(null);

  // Item customization modal
  const [customizingItem, setCustomizingItem] = useState<FoodItem | null>(null);
  const [chosenVariantId, setChosenVariantId] = useState<number | null>(null);
  const [chosenAddonIds, setChosenAddonIds] = useState<number[]>([]);
  const [specialNote, setSpecialNote] = useState('');

  // New Address Form (uses real verified coordinates, no hardcoded fake default coordinates)
  const [newAddrLabel, setNewAddrLabel] = useState('Home');
  const [newAddrDivision, setNewAddrDivision] = useState('Dhaka');
  const [newAddrDistrict, setNewAddrDistrict] = useState('');
  const [newAddrThana, setNewAddrThana] = useState('');
  const [newAddrRoad, setNewAddrRoad] = useState('');
  const [newAddrHouse, setNewAddrHouse] = useState('');
  const [newAddrApt, setNewAddrApt] = useState('');
  const [newAddrStreet, setNewAddrStreet] = useState('');
  const [newAddrArea, setNewAddrArea] = useState(zones[0]?.name ?? '');
  const [addrError, setAddrError] = useState<string | null>(null);

  // Load real nearby restaurants from Google Places API when user confirms GPS/geocoded coordinates
  useEffect(() => {
    if (!deliveryCoords || subView !== 'browse') {
      return;
    }
    let cancelled = false;
    setPlacesLoading(true);
    setPlacesError(null);
    setPlacesQueryLabel('Nearby restaurants around your verified location');
    apiFetch<{ places: DiscoveredPlace[] }>(
      `/api/maps/places/nearby?lat=${encodeURIComponent(deliveryCoords.lat)}&lng=${encodeURIComponent(deliveryCoords.lng)}&radius=4000`
    )
      .then((res) => {
        if (!cancelled) setDiscoveredPlaces(res.places || []);
      })
      .catch((err: any) => {
        if (!cancelled) {
          setDiscoveredPlaces([]);
          setPlacesError(
            err?.message || 'Unable to load real nearby restaurants from Google Places API.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setPlacesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [deliveryCoords, subView]);

  const handleSearchGooglePlaces = async (term?: string) => {
    const q = (term ?? searchQuery).trim();
    if (q.length < 2) return;
    setPlacesLoading(true);
    setPlacesError(null);
    setPlacesQueryLabel(`Google Maps results for "${q}"`);
    try {
      const params = new URLSearchParams({ q });
      if (deliveryCoords) {
        params.set('lat', String(deliveryCoords.lat));
        params.set('lng', String(deliveryCoords.lng));
      }
      const res = await apiFetch<{ places: DiscoveredPlace[] }>(
        `/api/maps/places/search?${params.toString()}`
      );
      setDiscoveredPlaces(res.places || []);
    } catch (err: any) {
      setDiscoveredPlaces([]);
      setPlacesError(err?.message || 'Google Places search failed.');
    } finally {
      setPlacesLoading(false);
    }
  };

  const activeRestaurant = useMemo(
    () => restaurants.find((r) => r.id === activeRestaurantId) ?? null,
    [restaurants, activeRestaurantId]
  );

  const activeRestaurantItems = useMemo(
    () => allItems.filter((i) => i.restaurantId === activeRestaurantId),
    [allItems, activeRestaurantId]
  );

  React.useEffect(() => {
    if (!activeRestaurantId) return;
    setActiveMenuSection('All');
    apiFetch<{ reviews: Review[] }>(`/api/restaurants/${activeRestaurantId}`)
      .then((res) => setRestaurantReviews(res.reviews || []))
      .catch(() => setRestaurantReviews([]));
  }, [activeRestaurantId]);

  const openCustomizeModal = (item: FoodItem) => {
    setCustomizingItem(item);
    const defaultVariant = item.variants?.find((v) => v.isDefault) ?? item.variants?.[0];
    setChosenVariantId(defaultVariant?.id ?? null);
    setChosenAddonIds([]);
    setSpecialNote('');
  };

  const confirmAddCustomized = () => {
    if (!customizingItem) return;
    const variant = customizingItem.variants?.find((v) => v.id === chosenVariantId);
    const addons = (customizingItem.addons ?? []).filter((a) => chosenAddonIds.includes(a.id));
    const variantDelta = variant?.priceDelta ?? 0;
    const addonsSum = addons.reduce((s, a) => s + a.price, 0);
    const unitPrice = Math.max(1, customizingItem.basePrice + variantDelta + addonsSum);
    const restName =
      customizingItem.restaurantName ||
      restaurants.find((r) => r.id === customizingItem.restaurantId)?.name ||
      'Restaurant';

    const cartKey = `${customizingItem.id}-${variant?.id ?? 'base'}-${addons
      .map((a) => a.id)
      .sort()
      .join(',')}-${specialNote.trim()}`;

    onAddToCart({
      cartKey,
      foodItemId: customizingItem.id,
      restaurantId: customizingItem.restaurantId,
      restaurantName: restName,
      name: customizingItem.name,
      imageUrl: customizingItem.imageUrl,
      basePrice: customizingItem.basePrice,
      variantId: variant?.id,
      variantName: variant?.name,
      variantDelta,
      addons: addons.map((a) => ({ id: a.id, name: a.name, price: a.price })),
      quantity: 1,
      unitPrice,
      specialInstructions: specialNote.trim(),
    });
    setCustomizingItem(null);
  };

  const filteredRestaurants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = restaurants.filter((r) => {
      if (freeDeliveryOnly && !r.freeDelivery && r.deliveryFee > 0) return false;
      if (selectedCategory !== 'All' && !r.cuisineTypes.includes(selectedCategory)) return false;

      const restItems = allItems.filter((i) => i.restaurantId === r.id);
      if (under300Only && !restItems.some((i) => i.basePrice <= 300)) return false;

      if (q) {
        const matchesRest =
          r.name.toLowerCase().includes(q) ||
          r.area.toLowerCase().includes(q) ||
          r.cuisineTypes.some((c) => c.toLowerCase().includes(q)) ||
          (r.discountLabel?.toLowerCase().includes(q) ?? false);
        const matchesItem = restItems.some(
          (i) => i.name.toLowerCase().includes(q) || i.description.toLowerCase().includes(q)
        );
        if (q.includes('300')) {
          return restItems.some((i) => i.basePrice <= 300);
        }
        return matchesRest || matchesItem;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'rating') return b.rating - a.rating;
      if (sortBy === 'fastest') return a.avgPrepTimeMins - b.avgPrepTimeMins;
      if (sortBy === 'fee') return a.deliveryFee - b.deliveryFee;
      return b.reviewCount - a.reviewCount;
    });
  }, [restaurants, allItems, searchQuery, selectedCategory, sortBy, freeDeliveryOnly, under300Only]);

  const autocompleteMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return { rests: [], items: [] };
    return {
      rests: restaurants
        .filter((r) => r.name.toLowerCase().includes(q) || r.cuisineTypes.some((c) => c.toLowerCase().includes(q)))
        .slice(0, 3),
      items: allItems
        .filter((i) => i.name.toLowerCase().includes(q))
        .slice(0, 4),
    };
  }, [searchQuery, restaurants, allItems]);

  const handleToggleFavorite = async (type: 'restaurant' | 'item', targetId: number) => {
    if (!me) {
      await onSignIn();
      return;
    }
    await apiFetch('/api/me/favorites', {
      method: 'POST',
      body: JSON.stringify({ type, targetId }),
    });
    await onRefreshMe();
  };

  const handleSaveNewAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddrError(null);
    if (!me) {
      await onSignIn();
      return;
    }
    const composedStreet =
      newAddrStreet.trim() ||
      [
        newAddrHouse.trim() ? `House ${newAddrHouse.trim()}` : '',
        newAddrRoad.trim() ? `Road ${newAddrRoad.trim()}` : '',
        newAddrApt.trim() ? `Apt ${newAddrApt.trim()}` : '',
        newAddrThana.trim(),
        newAddrDistrict.trim(),
      ]
        .filter(Boolean)
        .join(', ');
    if (!composedStreet) {
      setAddrError('Enter your street address details.');
      return;
    }

    // Geocode the entered address for real GPS coordinates (never fake coordinates)
    let coords = deliveryCoords;
    try {
      const geoRes = await apiFetch<{ results: { lat: number; lng: number }[] }>(
        `/api/maps/geocode/address?q=${encodeURIComponent(`${composedStreet}, ${newAddrDivision}`)}`
      );
      if (geoRes.results?.[0]) {
        coords = { lat: geoRes.results[0].lat, lng: geoRes.results[0].lng };
      }
    } catch {
      // If geocoding unavailable, fall back ONLY to user's already-verified GPS coords
    }

    if (!coords) {
      setAddrError(
        'Could not geocode this address. Please set your verified GPS location first using the location button.'
      );
      return;
    }

    const matchedZone = zones.find((z) => z.name === newAddrArea);
    await apiFetch('/api/me/addresses', {
      method: 'POST',
      body: JSON.stringify({
        label: newAddrLabel,
        streetAddress: composedStreet,
        area: matchedZone?.name ?? (newAddrThana || newAddrDistrict || 'Verified Area'),
        division: newAddrDivision,
        district: newAddrDistrict || newAddrDivision,
        thana: newAddrThana || undefined,
        road: newAddrRoad.trim() || undefined,
        houseNumber: newAddrHouse.trim() || undefined,
        apartment: newAddrApt.trim() || undefined,
        lat: coords.lat,
        lng: coords.lng,
        isDefault: true,
      }),
    });
    setNewAddrStreet('');
    setNewAddrRoad('');
    setNewAddrHouse('');
    setNewAddrApt('');
    await onRefreshMe();
  };

  const handleReorder = (order: OrderRecord) => {
    for (const item of order.items) {
      const catalogItem = allItems.find((fi) => fi.id === item.foodItemId);
      if (catalogItem) {
        onAddToCart({
          cartKey: `${catalogItem.id}-reorder-${Date.now()}-${item.id}`,
          foodItemId: catalogItem.id,
          restaurantId: catalogItem.restaurantId,
          restaurantName: order.restaurantName || 'Restaurant',
          name: catalogItem.name,
          imageUrl: catalogItem.imageUrl,
          basePrice: catalogItem.basePrice,
          variantName: item.variantName ?? undefined,
          variantDelta: 0,
          addons: [],
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          specialInstructions: item.specialInstructions ?? '',
        });
      }
    }
    onOpenCart();
  };

  // =========================================================================
  // VIEW: ORDERS, LIVE TRACKING & ORDER HISTORY
  // =========================================================================
  if (subView === 'orders') {
    const activeOrdersCount = orders.filter(
      (o) => !['delivered', 'cancelled', 'customer_cancelled', 'admin_cancelled', 'restaurant_rejected', 'delivery_failed', 'refund_requested', 'refund_processing', 'refunded'].includes(o.status)
    ).length;

    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 pb-24 md:pb-12 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-zinc-200 dark:border-zinc-800 pb-5">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-zinc-900 dark:text-zinc-100">
              {ordersTab === 'history' ? 'Order History' : 'Your Orders'}
            </h1>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-1">
              {ordersTab === 'history'
                ? 'Filter your orders by status (Completed, In Progress, Cancelled), inspect receipts, and rate completed deliveries.'
                : 'Track active kitchen preparation and live rider GPS, or switch to Order History to filter all past orders.'}
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Orders views"
            className="inline-flex items-center p-1 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 self-start sm:self-auto shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={ordersTab === 'tracking'}
              onClick={() => setOrdersTab('tracking')}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                ordersTab === 'tracking'
                  ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              Live Tracking
              <span className="font-mono tabular-nums text-[11px] opacity-75">
                ({activeOrdersCount})
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={ordersTab === 'history'}
              onClick={() => setOrdersTab('history')}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                ordersTab === 'history'
                  ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              Order History
              <span className="font-mono tabular-nums text-[11px] opacity-75">
                ({orders.length})
              </span>
            </button>
          </div>
        </div>

        {ordersTab === 'history' ? (
          <OrderHistory
            orders={orders}
            onRefreshOrders={onRefreshOrders}
            onRefreshCatalog={onRefreshCatalog}
            onReorder={handleReorder}
            onInspectOrder={(orderId) => {
              onSelectOrder(orderId);
              setOrdersTab('tracking');
            }}
            onOpenSupportForOrder={onOpenSupportForOrder}
            onBrowseRestaurants={() => {
              onSelectRestaurant(null);
              onChangeSubView('browse');
            }}
            isAuthenticated={!!me}
            onRequireAuth={onSignIn}
          />
        ) : (
          <OrderTrackingPanel
            orders={orders}
            selectedOrderId={selectedOrderId}
            onSelectOrder={onSelectOrder}
            onRefreshOrders={onRefreshOrders}
            onReorder={handleReorder}
            onOpenSupportForOrder={onOpenSupportForOrder}
            isAuthenticated={!!me}
            onRequireAuth={onSignIn}
          />
        )}
      </div>
    );
  }

  // =========================================================================
  // VIEW: CUSTOMER ACCOUNT, WALLET & ADDRESSES
  // =========================================================================
  if (subView === 'account') {
    if (!me) {
      return (
        <div className="max-w-lg mx-auto px-4 py-16 text-center">
          <div className="bg-white rounded-2xl border border-zinc-200 p-8 space-y-4">
            <UserIcon className="w-10 h-10 text-rose-600 mx-auto" />
            <h2 className="text-xl font-bold text-zinc-900">Sign in to Food Express</h2>
            <p className="text-sm text-zinc-600">
              Access your Food Express Wallet, loyalty points, saved delivery addresses, favorite kitchens, and live order history.
            </p>
            <button
              type="button"
              onClick={onSignIn}
              className="w-full h-11 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold transition-colors"
            >
              Continue with Google
            </button>
          </div>
        </div>
      );
    }

    const savedRests = restaurants.filter((r) => me.profile.savedRestaurantIds.includes(r.id));

    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 pb-24 md:pb-12 space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-200 pb-6">
          <div>
            <h1 className="text-2xl font-bold text-zinc-900">{me.user.fullName}</h1>
            <p className="text-sm text-zinc-500">
              {me.user.email} · Referral code:{' '}
              <span className="font-mono font-semibold text-zinc-900">{me.profile.referralCode}</span>
            </p>
          </div>
          <div className="flex items-center gap-6">
            <div>
              <p className="text-xs text-zinc-500">Wallet Balance</p>
              <p className="text-xl font-bold font-mono tabular-nums text-zinc-900 flex items-center gap-1.5">
                <Wallet className="w-4 h-4 text-rose-600" />
                ৳{Math.round(me.profile.walletBalance)}
              </p>
            </div>
            <div>
              <p className="text-xs text-zinc-500">Loyalty Points</p>
              <p className="text-xl font-bold font-mono tabular-nums text-zinc-900">
                {me.profile.loyaltyPoints} pts
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Addresses */}
          <div className="lg:col-span-6 space-y-4">
            <h2 className="text-base font-bold text-zinc-900">Saved Delivery Addresses</h2>
            <div className="space-y-2.5">
              {me.addresses.map((addr) => (
                <div
                  key={addr.id}
                  className="p-4 rounded-xl bg-white border border-zinc-200 flex items-center justify-between gap-3"
                >
                  <div>
                    <p className="text-sm font-semibold text-zinc-900">
                      {addr.label} · {addr.area}
                      {addr.thana ? ` (${addr.thana}, ${addr.district || 'Dhaka'})` : ''}
                    </p>
                    <p className="text-xs text-zinc-600">{addr.streetAddress}</p>
                    {(addr.division || addr.houseNumber || addr.road) && (
                      <p className="text-[11px] text-zinc-500 mt-0.5">
                        {[
                          addr.division ? `${addr.division} Division` : '',
                          addr.houseNumber ? `House ${addr.houseNumber}` : '',
                          addr.road ? `Road ${addr.road}` : '',
                          addr.apartment ? `Apt ${addr.apartment}` : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiFetch(`/api/me/addresses/${addr.id}`, { method: 'DELETE' });
                      await onRefreshMe();
                    }}
                    className="p-2 text-zinc-400 hover:text-red-600"
                    aria-label="Delete address"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>

            <form
              onSubmit={handleSaveNewAddress}
              className="p-4 rounded-xl bg-white border border-zinc-200 space-y-3"
            >
              <p className="text-xs font-semibold text-zinc-700">
                Add Bangladesh Delivery Address
              </p>
              <div className="grid grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={newAddrLabel}
                  onChange={(e) => setNewAddrLabel(e.target.value)}
                  placeholder="Label (Home / Office)"
                  className="h-10 px-3 rounded-lg border border-zinc-300 text-sm"
                />
                <select
                  value={newAddrArea}
                  onChange={(e) => setNewAddrArea(e.target.value)}
                  className="h-10 px-3 rounded-lg border border-zinc-300 text-sm bg-white"
                >
                  {zones.map((z) => (
                    <option key={z.id} value={z.name}>
                      {z.name}
                    </option>
                  ))}
                </select>
                <select
                  value={newAddrDivision}
                  onChange={(e) => setNewAddrDivision(e.target.value)}
                  className="h-10 px-3 rounded-lg border border-zinc-300 text-sm bg-white"
                  aria-label="Bangladesh Division"
                >
                  {['Dhaka', 'Chattogram', 'Sylhet', 'Rajshahi', 'Khulna', 'Barishal', 'Rangpur', 'Mymensingh'].map(
                    (div) => (
                      <option key={div} value={div}>
                        {div} Division
                      </option>
                    )
                  )}
                </select>
                <input
                  type="text"
                  value={newAddrDistrict}
                  onChange={(e) => setNewAddrDistrict(e.target.value)}
                  placeholder="District (e.g. Dhaka)"
                  className="h-10 px-3 rounded-lg border border-zinc-300 text-sm"
                />
                <input
                  type="text"
                  value={newAddrThana}
                  onChange={(e) => setNewAddrThana(e.target.value)}
                  placeholder="Thana / Area (e.g. Banani)"
                  className="h-10 px-3 rounded-lg border border-zinc-300 text-sm"
                />
                <input
                  type="text"
                  value={newAddrRoad}
                  onChange={(e) => setNewAddrRoad(e.target.value)}
                  placeholder="Road No. (e.g. Road 11)"
                  className="h-10 px-3 rounded-lg border border-zinc-300 text-sm"
                />
                <input
                  type="text"
                  value={newAddrHouse}
                  onChange={(e) => setNewAddrHouse(e.target.value)}
                  placeholder="House No. (e.g. 42)"
                  className="h-10 px-3 rounded-lg border border-zinc-300 text-sm"
                />
                <input
                  type="text"
                  value={newAddrApt}
                  onChange={(e) => setNewAddrApt(e.target.value)}
                  placeholder="Apartment / Floor"
                  className="h-10 px-3 rounded-lg border border-zinc-300 text-sm"
                />
              </div>
              <input
                type="text"
                value={newAddrStreet}
                onChange={(e) => setNewAddrStreet(e.target.value)}
                placeholder="Additional landmark or full address line (optional if filled above)"
                className="w-full h-10 px-3 rounded-lg border border-zinc-300 text-sm"
              />
              {addrError && (
                <p className="text-xs text-rose-600">{addrError}</p>
              )}
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold"
              >
                Save Verified Address
              </button>
            </form>
          </div>

          {/* Vouchers, Saved Kitchens & Notifications */}
          <div className="lg:col-span-6 space-y-6">
            <div className="space-y-3">
              <h2 className="text-base font-bold text-zinc-900">Active Vouchers</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {coupons.map((c) => (
                  <div key={c.id} className="p-4 rounded-xl bg-white border border-zinc-200 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-bold text-rose-600">{c.code}</span>
                      <button
                        type="button"
                        onClick={() => onApplyCouponAndOpenCart(c.code)}
                        className="text-xs font-semibold text-zinc-900 hover:text-rose-600"
                      >
                        Use
                      </button>
                    </div>
                    <p className="text-sm font-semibold text-zinc-900">{c.title}</p>
                    <p className="text-xs text-zinc-500">Min order ৳{c.minOrderAmount}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              <h2 className="text-base font-bold text-zinc-900">Saved Restaurants</h2>
              {savedRests.length === 0 ? (
                <p className="text-sm text-zinc-500">Tap the heart on any restaurant to save it here.</p>
              ) : (
                <div className="space-y-2">
                  {savedRests.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => {
                        onSelectRestaurant(r.id);
                        onChangeSubView('browse');
                      }}
                      className="w-full p-3 rounded-xl bg-white border border-zinc-200 hover:border-zinc-400 flex items-center justify-between text-left"
                    >
                      <div>
                        <p className="text-sm font-semibold text-zinc-900">{r.name}</p>
                        <p className="text-xs text-zinc-500">
                          {r.area} · {r.rating} ★
                        </p>
                      </div>
                      <ChevronRight className="w-4 h-4 text-zinc-400" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {me.notifications.length > 0 && (
              <div className="space-y-2.5">
                <h2 className="text-base font-bold text-zinc-900">Recent Notifications</h2>
                <div className="space-y-2">
                  {me.notifications.slice(0, 5).map((n) => (
                    <div key={n.id} className="p-3.5 rounded-xl bg-white border border-zinc-200">
                      <p className="text-sm font-semibold text-zinc-900">{n.title}</p>
                      <p className="text-xs text-zinc-600 mt-0.5">{n.body}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // VIEW: RESTAURANT DETAIL PAGE
  // =========================================================================
  if (activeRestaurant) {
    const sections = Array.from(new Set(activeRestaurantItems.map((i) => i.menuSection)));
    const visibleItems =
      activeMenuSection === 'All'
        ? activeRestaurantItems
        : activeRestaurantItems.filter((i) => i.menuSection === activeMenuSection);
    const isSaved = me?.profile.savedRestaurantIds.includes(activeRestaurant.id) ?? false;

    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 md:pb-12 space-y-8">
        <button
          type="button"
          onClick={() => onSelectRestaurant(null)}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-zinc-600 hover:text-zinc-900"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Dhaka restaurants
        </button>

        {/* Restaurant Hero Split */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch bg-white rounded-2xl border border-zinc-200 overflow-hidden">
          <div className="lg:col-span-5 h-64 lg:h-auto">
            <FoodImage
              src={activeRestaurant.coverImageUrl}
              alt={activeRestaurant.name}
              className="w-full h-full object-cover"
            />
          </div>
          <div className="lg:col-span-7 p-6 lg:p-8 flex flex-col justify-between space-y-5">
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-rose-600">
                    {activeRestaurant.cuisineTypes.join(' · ')}
                  </p>
                  <h1 className="text-2xl sm:text-3xl font-extrabold text-zinc-900 tracking-tight mt-1">
                    {activeRestaurant.name}
                  </h1>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setQrRestId(activeRestaurant.id)}
                    className="min-h-[44px] px-3 rounded-xl border border-zinc-200 text-zinc-700 hover:border-zinc-400 inline-flex items-center gap-1.5 text-xs font-semibold transition-colors"
                    aria-label="Open Digital QR Menu"
                  >
                    <QrCode className="w-4 h-4 text-[#E21B70]" />
                    QR Menu
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleFavorite('restaurant', activeRestaurant.id)}
                    className={`min-h-[44px] min-w-[44px] rounded-xl border flex items-center justify-center transition-colors ${
                      isSaved
                        ? 'border-rose-200 bg-rose-50 text-rose-600'
                        : 'border-zinc-200 text-zinc-500 hover:text-rose-600'
                    }`}
                    aria-label="Save restaurant"
                  >
                    <Heart className={`w-5 h-5 ${isSaved ? 'fill-rose-600' : ''}`} />
                  </button>
                </div>
              </div>

              <p className="text-sm text-zinc-600 leading-relaxed max-w-2xl">
                {activeRestaurant.description}
              </p>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-zinc-700 pt-1">
                <span className="font-semibold text-zinc-900 inline-flex items-center gap-1">
                  <Star className="w-4 h-4 text-amber-500 fill-amber-500" />
                  {activeRestaurant.rating} ({activeRestaurant.reviewCount})
                </span>
                <span className="text-zinc-300">·</span>
                <span className="font-mono tabular-nums">{activeRestaurant.avgPrepTimeMins}–{activeRestaurant.avgPrepTimeMins + 10} min</span>
                <span className="text-zinc-300">·</span>
                <span>
                  {activeRestaurant.freeDelivery ? 'Free delivery' : `৳${activeRestaurant.deliveryFee} delivery`}
                </span>
                <span className="text-zinc-300">·</span>
                <span>Min ৳{activeRestaurant.minOrderAmount}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-zinc-100 text-xs text-zinc-500">
              <span>
                {activeRestaurant.address} · Open {activeRestaurant.openingHours}
              </span>
              {activeRestaurant.discountLabel && (
                <span className="font-semibold text-rose-700">{activeRestaurant.discountLabel}</span>
              )}
            </div>
          </div>
        </div>

        {/* Menu Category Tabs */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          {['All', ...sections].map((sec) => (
            <button
              key={sec}
              type="button"
              onClick={() => setActiveMenuSection(sec)}
              className={`px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                activeMenuSection === sec
                  ? 'bg-zinc-900 text-white'
                  : 'bg-white border border-zinc-200 text-zinc-700 hover:border-zinc-400'
              }`}
            >
              {sec}
            </button>
          ))}
        </div>

        {/* Menu Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {visibleItems.map((item) => (
            <div
              key={item.id}
              className="bg-white rounded-2xl border border-zinc-200 p-4 flex gap-4 justify-between hover:border-zinc-300 transition-colors"
            >
              <div className="flex-1 min-w-0 flex flex-col justify-between space-y-2">
                <div>
                  <div className="flex items-center gap-2 text-xs text-zinc-500">
                    <span>{item.menuSection}</span>
                    {item.isVeg && (
                      <>
                        <span>·</span>
                        <span className="text-emerald-700 font-medium">Vegetarian</span>
                      </>
                    )}
                    {!item.isAvailable && (
                      <>
                        <span>·</span>
                        <span className="text-red-600 font-medium">Sold out</span>
                      </>
                    )}
                  </div>
                  <h3 className="text-base font-bold text-zinc-900 mt-0.5">{item.name}</h3>
                  <p className="text-xs text-zinc-600 mt-1 line-clamp-2 leading-relaxed">
                    {item.description}
                  </p>
                </div>

                <div className="flex items-center justify-between pt-2">
                  <span className="text-base font-bold font-mono tabular-nums text-zinc-900">
                    ৳{item.basePrice}
                  </span>
                  <button
                    type="button"
                    disabled={!item.isAvailable}
                    onClick={() => openCustomizeModal(item)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:bg-zinc-200 disabled:text-zinc-500 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {item.variants?.length || item.addons?.length ? 'Customize' : 'Add'}
                  </button>
                </div>
              </div>

              <FoodImage
                src={item.imageUrl}
                alt={item.name}
                className="w-28 h-28 rounded-xl object-cover shrink-0"
              />
            </div>
          ))}
        </div>

        {/* Customer Reviews */}
        <div className="space-y-4 pt-4 border-t border-zinc-200">
          <h2 className="text-lg font-bold text-zinc-900">
            Verified Customer Reviews ({restaurantReviews.length})
          </h2>
          {restaurantReviews.length === 0 ? (
            <p className="text-sm text-zinc-500">No reviews yet for this kitchen.</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {restaurantReviews.map((rev) => (
                <div key={rev.id} className="p-4 rounded-xl bg-white border border-zinc-200 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-zinc-900">{rev.reviewerName}</span>
                    <span className="font-mono font-semibold text-amber-600">{rev.rating}.0 ★</span>
                  </div>
                  <p className="text-sm text-zinc-600">{rev.comment}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Digital QR Menu Modal */}
        <RestaurantQRModal restaurantIdOrSlug={qrRestId} onClose={() => setQrRestId(null)} />

        {/* Customization Modal */}
        {customizingItem && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-lg bg-white rounded-2xl border border-zinc-200 shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
              <div className="relative h-44">
                <FoodImage
                  src={customizingItem.imageUrl}
                  alt={customizingItem.name}
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent" />
                <button
                  type="button"
                  onClick={() => setCustomizingItem(null)}
                  className="absolute top-3 right-3 w-9 h-9 rounded-full bg-white/95 text-zinc-900 flex items-center justify-center shadow"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
                <div className="absolute bottom-3 left-5 right-5 text-white">
                  <h3 className="text-lg font-bold">{customizingItem.name}</h3>
                  <p className="text-xs text-white/85">Base ৳{customizingItem.basePrice}</p>
                </div>
              </div>

              <div className="p-6 overflow-y-auto space-y-5 flex-1">
                <p className="text-sm text-zinc-600">{customizingItem.description}</p>

                {customizingItem.variants && customizingItem.variants.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-bold text-zinc-900">Choose Size / Variation</p>
                    <div className="space-y-2">
                      {customizingItem.variants.map((v) => (
                        <label
                          key={v.id}
                          className={`flex items-center justify-between p-3 rounded-xl border cursor-pointer text-sm ${
                            chosenVariantId === v.id
                              ? 'border-rose-600 bg-rose-50/50'
                              : 'border-zinc-200 hover:border-zinc-300'
                          }`}
                        >
                          <span className="flex items-center gap-2.5">
                            <input
                              type="radio"
                              name="variant"
                              checked={chosenVariantId === v.id}
                              onChange={() => setChosenVariantId(v.id)}
                              className="accent-rose-600"
                            />
                            <span className="font-medium text-zinc-900">{v.name}</span>
                          </span>
                          <span className="font-mono tabular-nums text-xs text-zinc-600">
                            {v.priceDelta === 0
                              ? 'Included'
                              : v.priceDelta > 0
                              ? `+৳${v.priceDelta}`
                              : `-৳${Math.abs(v.priceDelta)}`}
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                {customizingItem.addons && customizingItem.addons.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-bold text-zinc-900">Optional Add-ons & Extras</p>
                    <div className="space-y-2">
                      {customizingItem.addons.map((a) => {
                        const checked = chosenAddonIds.includes(a.id);
                        return (
                          <label
                            key={a.id}
                            className={`flex items-center justify-between p-3 rounded-xl border cursor-pointer text-sm ${
                              checked
                                ? 'border-rose-600 bg-rose-50/50'
                                : 'border-zinc-200 hover:border-zinc-300'
                            }`}
                          >
                            <span className="flex items-center gap-2.5">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setChosenAddonIds((prev) =>
                                    checked ? prev.filter((id) => id !== a.id) : [...prev, a.id]
                                  )
                                }
                                className="accent-rose-600"
                              />
                              <span className="font-medium text-zinc-900">{a.name}</span>
                            </span>
                            <span className="font-mono tabular-nums text-xs text-zinc-600">
                              +৳{a.price}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-zinc-900">Special Kitchen Instructions</label>
                  <input
                    type="text"
                    value={specialNote}
                    onChange={(e) => setSpecialNote(e.target.value)}
                    placeholder="e.g. Less spicy, no onions, extra napkins"
                    className="w-full h-10 px-3 rounded-lg border border-zinc-300 text-sm focus:outline-none focus:border-rose-600"
                  />
                </div>
              </div>

              <div className="p-4 border-t border-zinc-200 bg-white">
                <button
                  type="button"
                  onClick={confirmAddCustomized}
                  className="w-full h-12 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold transition-colors"
                >
                  Add to Cart · ৳
                  {Math.max(
                    1,
                    customizingItem.basePrice +
                      (customizingItem.variants?.find((v) => v.id === chosenVariantId)?.priceDelta ?? 0) +
                      (customizingItem.addons ?? [])
                        .filter((a) => chosenAddonIds.includes(a.id))
                        .reduce((s, a) => s + a.price, 0)
                  )}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // VIEW: MAIN STOREFRONT HOMEPAGE
  // =========================================================================
  return (
    <div className="pb-24 md:pb-14">
      {/* Hero Banner — Editorial Storefront */}
      <section className="relative bg-zinc-950 overflow-hidden">
        <FoodImage
          src="/src/assets/images/hero_food_feast_1795293016715.jpg"
          alt="Food Express curated Dhaka feast"
          className="absolute inset-0 w-full h-full object-cover opacity-55"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-zinc-950/90 via-zinc-950/70 to-zinc-950/35" />

        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-16">
          <div className="max-w-2xl space-y-5">
            <button
              type="button"
              onClick={onOpenLocationModal}
              className="inline-flex items-center gap-2 text-xs font-medium text-white/90 hover:text-white transition-colors"
            >
              <MapPin className="w-4 h-4 text-rose-400 shrink-0" />
              <span className="truncate max-w-xs sm:max-w-md">
                {deliveryCoords ? (
                  <>
                    Verified location:{' '}
                    <strong className="text-white">{deliveryAddress || `${deliveryCoords.lat.toFixed(4)}, ${deliveryCoords.lng.toFixed(4)}`}</strong>
                  </>
                ) : (
                  <strong className="text-white">Set your real GPS or street address to discover nearby restaurants</strong>
                )}
              </span>
              <span className="underline text-rose-300 shrink-0">
                {deliveryCoords ? 'Change' : 'Set Location'}
              </span>
            </button>

            <h1
              className="text-3xl sm:text-5xl font-extrabold text-white tracking-tight leading-[1.08]"
              style={{ textWrap: 'balance' }}
            >
              Real restaurants near you, delivered with verified accuracy.
            </h1>

            <p className="text-sm sm:text-base text-zinc-200 max-w-xl leading-relaxed">
              Order directly from verified Food Express partner kitchens or discover real local restaurants on Google Maps with road-distance delivery calculation.
            </p>

            {/* Search & AI Trigger Row */}
            <div className="relative flex flex-col sm:flex-row gap-2.5 pt-1">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onFocus={() => setSearchFocused(true)}
                  onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && searchQuery.trim()) {
                      setSearchHistory((prev) =>
                        [
                          searchQuery.trim(),
                          ...prev.filter((x) => x !== searchQuery.trim()),
                        ].slice(0, 5)
                      );
                      setSearchFocused(false);
                      handleSearchGooglePlaces(searchQuery.trim());
                    }
                  }}
                  placeholder="Search partner menus or press Enter to search real Google Maps restaurants..."
                  className="w-full h-12 pl-10 pr-10 rounded-xl bg-white text-zinc-900 text-sm placeholder:text-zinc-400 shadow-lg focus:outline-none focus:ring-2 focus:ring-rose-500"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700"
                    aria-label="Clear search"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}

                {/* Autocomplete & Search Suggestions Dropdown */}
                {searchFocused && (
                  <div className="absolute left-0 right-0 top-14 bg-white rounded-xl border border-zinc-200 shadow-xl z-30 p-4 space-y-3">
                    {searchQuery.trim() ? (
                      <>
                        {autocompleteMatches.rests.length > 0 && (
                          <div className="space-y-1">
                            <p className="text-[11px] font-semibold text-zinc-400">Restaurants</p>
                            {autocompleteMatches.rests.map((r) => (
                              <button
                                key={r.id}
                                type="button"
                                onMouseDown={() => onSelectRestaurant(r.id)}
                                className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-zinc-50 flex items-center justify-between text-sm"
                              >
                                <span className="font-medium text-zinc-900">{r.name}</span>
                                <span className="text-xs text-zinc-500">{r.area}</span>
                              </button>
                            ))}
                          </div>
                        )}
                        {autocompleteMatches.items.length > 0 && (
                          <div className="space-y-1">
                            <p className="text-[11px] font-semibold text-zinc-400">Dishes</p>
                            {autocompleteMatches.items.map((item) => (
                              <button
                                key={item.id}
                                type="button"
                                onMouseDown={() => onSelectRestaurant(item.restaurantId)}
                                className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-zinc-50 flex items-center justify-between text-sm"
                              >
                                <span className="text-zinc-800">{item.name}</span>
                                <span className="font-mono text-xs text-zinc-600">৳{item.basePrice}</span>
                              </button>
                            ))}
                          </div>
                        )}
                        {autocompleteMatches.rests.length === 0 && autocompleteMatches.items.length === 0 && (
                          <p className="text-xs text-zinc-500">No direct match — press Enter or ask AI Concierge.</p>
                        )}
                      </>
                    ) : (
                      <>
                        <div>
                          <p className="text-[11px] font-semibold text-zinc-400 mb-1.5">Popular in Dhaka</p>
                          <div className="flex flex-wrap gap-1.5">
                            {POPULAR_SEARCHES.map((term) => (
                              <button
                                key={term}
                                type="button"
                                onMouseDown={() => setSearchQuery(term)}
                                className="px-2.5 py-1 rounded-lg bg-zinc-100 hover:bg-zinc-200 text-xs text-zinc-800"
                              >
                                {term}
                              </button>
                            ))}
                          </div>
                        </div>
                        {searchHistory.length > 0 && (
                          <div>
                            <p className="text-[11px] font-semibold text-zinc-400 mb-1.5">Recent Searches</p>
                            <div className="flex flex-wrap gap-1.5">
                              {searchHistory.map((term) => (
                                <button
                                  key={term}
                                  type="button"
                                  onMouseDown={() => setSearchQuery(term)}
                                  className="px-2.5 py-1 rounded-lg border border-zinc-200 text-xs text-zinc-600 hover:border-zinc-400"
                                >
                                  {term}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={onOpenAI}
                className="h-12 px-5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-4 h-4" />
                Ask AI Concierge
              </button>
            </div>
          </div>
        </div>
      </section>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-10">
        {/* Promotional Campaigns */}
        {promotions.length > 0 && (
          <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {promotions.map((promo) => (
              <button
                key={promo.id}
                type="button"
                onClick={() => {
                  if (promo.couponCode) onApplyCouponAndOpenCart(promo.couponCode);
                }}
                className="group relative h-36 rounded-2xl overflow-hidden text-left border border-zinc-200 bg-zinc-900"
              >
                <FoodImage
                  src={promo.imageUrl}
                  alt={promo.title}
                  className="absolute inset-0 w-full h-full object-cover opacity-60 group-hover:scale-105 transition-transform duration-300"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/45 to-black/10" />
                <div className="relative h-full p-5 flex flex-col justify-between">
                  <span className="text-[11px] font-semibold text-rose-300">{promo.badgeText}</span>
                  <div>
                    <p className="text-base font-bold text-white leading-snug">{promo.title}</p>
                    <p className="text-xs text-zinc-200 mt-0.5 line-clamp-1">{promo.subtitle}</p>
                  </div>
                </div>
              </button>
            ))}
          </section>
        )}

        {/* 12 Food Categories Interactive Filter Bar */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-zinc-900">Browse by Cuisine</h2>
            {selectedCategory !== 'All' && (
              <button
                type="button"
                onClick={() => setSelectedCategory('All')}
                className="text-xs font-semibold text-rose-600 hover:underline"
              >
                Clear filter
              </button>
            )}
          </div>
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
            <button
              type="button"
              onClick={() => setSelectedCategory('All')}
              className={`px-4 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                selectedCategory === 'All'
                  ? 'bg-zinc-900 text-white'
                  : 'bg-white border border-zinc-200 text-zinc-700 hover:border-zinc-400'
              }`}
            >
              All Cuisines
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.name)}
                className={`px-4 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  selectedCategory === cat.name
                    ? 'bg-rose-600 text-white'
                    : 'bg-white border border-zinc-200 text-zinc-700 hover:border-zinc-400'
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>
        </section>

        {/* SECTION 1: VERIFIED FOOD EXPRESS PARTNER RESTAURANTS (ORDER ONLINE) */}
        <section className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-600" />
                <h2 className="text-xl font-bold text-zinc-900">
                  {selectedCategory === 'All'
                    ? 'Food Express Partner Restaurants (Order Online)'
                    : `${selectedCategory} Partner Kitchens`}
                </h2>
              </div>
              <p className="text-xs text-zinc-500 mt-0.5">
                {filteredRestaurants.length} verified &amp; admin-approved partner kitchen
                {filteredRestaurants.length === 1 ? '' : 's'} accepting live orders
              </p>
            </div>

            {restaurants.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setFreeDeliveryOnly(!freeDeliveryOnly)}
                  className={`px-3 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                    freeDeliveryOnly
                      ? 'bg-zinc-900 text-white border-zinc-900'
                      : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                  }`}
                >
                  Free Delivery
                </button>
                <button
                  type="button"
                  onClick={() => setUnder300Only(!under300Only)}
                  className={`px-3 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                    under300Only
                      ? 'bg-zinc-900 text-white border-zinc-900'
                      : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                  }`}
                >
                  Meals Under ৳300
                </button>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as any)}
                  aria-label="Sort restaurants"
                  className="h-9 px-3 rounded-lg bg-white border border-zinc-200 text-xs font-medium text-zinc-800 focus:outline-none focus:border-zinc-400"
                >
                  <option value="popular">Sort: Popularity</option>
                  <option value="rating">Sort: Highest Rating</option>
                  <option value="fastest">Sort: Fastest Delivery</option>
                  <option value="fee">Sort: Lowest Delivery Fee</option>
                </select>
              </div>
            )}
          </div>

          {restaurants.length === 0 ? (
            <div className="bg-white rounded-2xl border border-zinc-200 p-8 text-center space-y-2.5">
              <Store className="w-8 h-8 text-zinc-400 mx-auto" />
              <p className="text-base font-bold text-zinc-900">
                No Verified Food Express Partner Restaurants Yet
              </p>
              <p className="text-xs text-zinc-600 max-w-xl mx-auto leading-relaxed">
                Food Express displays strictly verified, real partner kitchens — zero fictional or AI-generated restaurants.
                Platform Administrators can discover real local businesses via Google Places and complete the 10-step Partner Verification checklist inside the Master Admin portal.
              </p>
            </div>
          ) : filteredRestaurants.length === 0 ? (
            <div className="bg-white rounded-2xl border border-zinc-200 p-10 text-center space-y-3">
              <p className="text-base font-semibold text-zinc-900">No partner restaurants match your filter</p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedCategory('All');
                  setFreeDeliveryOnly(false);
                  setUnder300Only(false);
                }}
                className="px-4 py-2 rounded-lg bg-zinc-900 text-white text-xs font-semibold"
              >
                Reset Filters
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredRestaurants.map((rest) => (
                <div
                  key={rest.id}
                  onClick={() => onSelectRestaurant(rest.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') onSelectRestaurant(rest.id);
                  }}
                  className="group bg-white rounded-2xl border border-zinc-200 overflow-hidden cursor-pointer hover:-translate-y-0.5 hover:shadow-md transition-all"
                >
                  <div className="relative aspect-[4/3] overflow-hidden bg-zinc-100">
                    <FoodImage
                      src={rest.coverImageUrl}
                      alt={rest.name}
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                    />
                    <span className="absolute top-3 left-3 px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-semibold shadow-sm inline-flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Verified Partner · Order Online
                    </span>
                    {rest.isTemporarilyClosed && (
                      <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
                        <span className="text-xs font-semibold text-white">Temporarily Closed</span>
                      </div>
                    )}
                  </div>

                  <div className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-base font-bold text-zinc-900 truncate group-hover:text-rose-600 transition-colors">
                        {rest.name}
                      </h3>
                      <span className="inline-flex items-center gap-1 text-xs font-mono tabular-nums font-semibold text-zinc-900 shrink-0">
                        <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                        {rest.reviewCount > 0 ? rest.rating : rest.googleRating ? `${rest.googleRating} (G)` : 'New'}
                      </span>
                    </div>

                    <p className="text-xs text-zinc-500 truncate">
                      {rest.cuisineTypes.join(' · ')} · {rest.area}
                      {typeof rest.distanceKm === 'number' ? ` · ${rest.distanceKm} km` : ''}
                    </p>

                    <div className="flex items-center justify-between pt-1.5 border-t border-zinc-100 text-xs text-zinc-600">
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                        <Clock className="w-3.5 h-3.5 text-zinc-400" />
                        {rest.avgPrepTimeMins}–{rest.avgPrepTimeMins + 10} min
                        {rest.withinCoverage === false && (
                          <span className="text-amber-600 font-sans font-semibold ml-1">· Outside radius</span>
                        )}
                      </span>
                      <span className="font-mono tabular-nums">
                        {rest.freeDelivery ? (
                          <strong className="text-emerald-700 font-semibold">Free delivery</strong>
                        ) : (
                          `৳${rest.deliveryFee} base`
                        )}{' '}
                        · Min ৳{rest.minOrderAmount}
                      </span>
                    </div>

                    {rest.discountLabel && (
                      <p className="text-xs font-medium text-rose-600 pt-0.5 truncate">
                        {rest.discountLabel}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* SECTION 2: REAL DISCOVERED NEARBY RESTAURANTS (GOOGLE MAPS / PLACES API — INFO ONLY) */}
        <section className="space-y-5 pt-4 border-t border-zinc-200">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <MapPin className="w-5 h-5 text-[#E21B70]" />
                <h2 className="text-xl font-bold text-zinc-900">
                  Real Nearby Restaurants (Discovered via Google Maps)
                </h2>
              </div>
              <p className="text-xs text-zinc-500 mt-0.5">
                {deliveryCoords
                  ? `${placesQueryLabel} · Live Google Places directory (Info Only until onboarded as a verified partner)`
                  : 'Set your real GPS or street address to discover verified real-world restaurants near you.'}
              </p>
            </div>

            <div className="flex items-center gap-2">
              {searchQuery.trim().length >= 2 && (
                <button
                  type="button"
                  onClick={() => handleSearchGooglePlaces()}
                  disabled={placesLoading}
                  className="px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Search className="w-3.5 h-3.5" />
                  Search Google Maps for &ldquo;{searchQuery.trim()}&rdquo;
                </button>
              )}
              <button
                type="button"
                onClick={onOpenLocationModal}
                className="px-3.5 py-2 rounded-xl border border-zinc-200 bg-white hover:border-zinc-400 text-xs font-semibold text-zinc-800 inline-flex items-center gap-1.5"
              >
                <LocateFixed className="w-3.5 h-3.5 text-[#E21B70]" />
                {deliveryCoords ? 'Update GPS Location' : 'Detect Location / Search Address'}
              </button>
            </div>
          </div>

          {!deliveryCoords && discoveredPlaces.length === 0 && !placesLoading ? (
            <div className="rounded-2xl border border-zinc-200 bg-white p-8 text-center space-y-3">
              <LocateFixed className="w-8 h-8 text-[#E21B70] mx-auto" />
              <h3 className="text-base font-bold text-zinc-900">Share Your Real Location to Discover Local Restaurants</h3>
              <p className="text-xs text-zinc-600 max-w-md mx-auto">
                We never assume a fake location. Allow browser GPS or search your real street address to load real nearby restaurants from Google Maps Platform.
              </p>
              <button
                type="button"
                onClick={onOpenLocationModal}
                className="px-5 py-2.5 rounded-xl bg-[#E21B70] hover:bg-[#c81662] text-white text-xs font-semibold inline-flex items-center gap-2"
              >
                <LocateFixed className="w-4 h-4" />
                Set My Real Location
              </button>
            </div>
          ) : placesLoading ? (
            <div className="rounded-2xl border border-zinc-200 bg-white p-10 flex flex-col items-center justify-center gap-2 text-zinc-500">
              <Loader2 className="w-6 h-6 animate-spin text-[#E21B70]" />
              <p className="text-xs font-medium">Querying live Google Places API for real restaurants...</p>
            </div>
          ) : placesError ? (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-xs text-amber-900 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold">Google Places Discovery Unavailable</p>
                <p>{placesError}</p>
                <p className="text-[11px] text-amber-700">
                  No placeholder or fictional restaurants are shown when live discovery is unavailable.
                </p>
              </div>
            </div>
          ) : discoveredPlaces.length === 0 ? (
            <div className="rounded-2xl border border-zinc-200 bg-white p-8 text-center text-xs text-zinc-500">
              No real restaurants were returned by Google Places for this area or search query. Try broadening your search or updating your location pin.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {discoveredPlaces.map((place) => {
                const isPartnerActive =
                  place.partnershipStatus === 'partner_active' && place.linkedPartnerRestaurantId;
                return (
                  <div
                    key={place.googlePlaceId}
                    className="bg-white rounded-2xl border border-zinc-200 overflow-hidden flex flex-col justify-between"
                  >
                    <div>
                      <div className="relative aspect-[16/10] bg-zinc-100 overflow-hidden">
                        {place.photoUrl ? (
                          <img
                            src={place.photoUrl}
                            alt={place.name}
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-zinc-400">
                            <Store className="w-8 h-8" />
                          </div>
                        )}
                        <span
                          className={`absolute top-2.5 left-2.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold shadow-sm inline-flex items-center gap-1 ${
                            isPartnerActive
                              ? 'bg-emerald-600 text-white'
                              : 'bg-zinc-900/90 text-white'
                          }`}
                        >
                          {isPartnerActive ? (
                            <>
                              <ShieldCheck className="w-3.5 h-3.5" />
                              Food Express Partner
                            </>
                          ) : (
                            <>
                              <Info className="w-3.5 h-3.5" />
                              Info Only · Not Yet a Partner
                            </>
                          )}
                        </span>
                        {place.isOpenNow !== null && (
                          <span
                            className={`absolute top-2.5 right-2.5 px-2 py-0.5 rounded-md text-[10px] font-bold ${
                              place.isOpenNow
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            {place.isOpenNow ? 'Open Now' : 'Closed'}
                          </span>
                        )}
                      </div>

                      <div className="p-4 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-sm font-bold text-zinc-900 leading-snug">
                            {place.name}
                          </h3>
                          {place.googleRating !== null && (
                            <span className="inline-flex items-center gap-1 text-xs font-mono font-semibold text-zinc-900 shrink-0">
                              <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                              {place.googleRating.toFixed(1)}
                              <span className="text-zinc-400 font-normal">({place.googleReviewCount})</span>
                            </span>
                          )}
                        </div>

                        {place.primaryType && (
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#E21B70]">
                            {place.primaryType.replace(/_/g, ' ')}
                          </p>
                        )}

                        <p className="text-xs text-zinc-600 line-clamp-2">{place.address}</p>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-500 pt-1">
                          {place.phone && (
                            <span className="inline-flex items-center gap-1">
                              <Phone className="w-3 h-3" />
                              {place.phone}
                            </span>
                          )}
                          {place.websiteUrl && (
                            <a
                              href={place.websiteUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-zinc-700 hover:text-[#E21B70] font-medium"
                            >
                              <Globe className="w-3 h-3" />
                              Website
                            </a>
                          )}
                          {place.googleMapsUrl && (
                            <a
                              href={place.googleMapsUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-zinc-700 hover:text-[#E21B70] font-medium"
                            >
                              <ExternalLink className="w-3 h-3" />
                              Google Maps
                            </a>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="px-4 pb-4 pt-2 border-t border-zinc-100 flex items-center justify-between gap-2">
                      {isPartnerActive ? (
                        <button
                          type="button"
                          onClick={() => onSelectRestaurant(place.linkedPartnerRestaurantId!)}
                          className="w-full py-2 rounded-xl bg-[#E21B70] hover:bg-[#c81662] text-white text-xs font-semibold"
                        >
                          View Verified Menu &amp; Order Online
                        </button>
                      ) : (
                        <div className="text-[11px] text-zinc-500">
                          Online ordering disabled until restaurant owner verifies partnership &amp; menu with Food Express.
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Trending Dishes (Strictly from Verified Partner Menus) */}
        {trendingItems.length > 0 && (
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-xl font-bold text-zinc-900">Featured Partner Dishes</h2>
                <p className="text-xs text-zinc-500">Verified menu items available for immediate order</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {trendingItems.slice(0, 8).map((item) => (
                <div
                  key={item.id}
                  className="bg-white rounded-2xl border border-zinc-200 overflow-hidden flex flex-col justify-between"
                >
                  <div>
                    <div className="aspect-[4/3] bg-zinc-100 overflow-hidden">
                      <FoodImage
                        src={item.imageUrl}
                        alt={item.name}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="p-4 space-y-1">
                      <p className="text-xs text-zinc-500 truncate">{item.restaurantName}</p>
                      <h3 className="text-sm font-bold text-zinc-900 line-clamp-1">{item.name}</h3>
                      <p className="text-xs text-zinc-600 line-clamp-2">{item.description}</p>
                    </div>
                  </div>
                  <div className="px-4 pb-4 flex items-center justify-between">
                    <span className="text-sm font-bold font-mono tabular-nums text-zinc-900">
                      ৳{item.basePrice}
                    </span>
                    <button
                      type="button"
                      onClick={() => openCustomizeModal(item)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-rose-600 text-white text-xs font-semibold transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      {/* Floating Cart Summary Pill on Mobile when Cart has items */}
      {cart.length > 0 && (
        <div className="fixed bottom-20 md:bottom-6 right-4 sm:right-6 z-40">
          <button
            type="button"
            onClick={onOpenCart}
            className="flex items-center gap-3 px-5 py-3.5 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white shadow-xl text-sm font-semibold transition-transform active:scale-[0.98]"
          >
            <ShoppingBag className="w-4 h-4" />
            <span>{cart.reduce((s, c) => s + c.quantity, 0)} items</span>
            <span>·</span>
            <span className="font-mono tabular-nums">
              ৳{Math.round(cart.reduce((s, c) => s + c.unitPrice * c.quantity, 0))}
            </span>
          </button>
        </div>
      )}
    </div>
  );
};
