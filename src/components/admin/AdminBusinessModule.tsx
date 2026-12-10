import React, { useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  ExternalLink,
  Loader2,
  MapPin,
  Plus,
  Search,
  ShieldCheck,
  Star,
  Store,
  Trash2,
  Upload,
  Utensils,
  X,
  XCircle,
} from 'lucide-react';
import { adminApiFetch, apiFetch } from '../../lib/api';
import { DiscoveredPlace, Restaurant } from '../../types';
import { DeliveryMap } from '../shared/DeliveryMap';

interface AdminBusinessModuleProps {
  restaurants: Restaurant[];
  onRefresh: () => Promise<void>;
  onOpenMenuForRestaurant: (restaurantId: number) => void;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

const DIVISIONS = ['Dhaka', 'Chattogram', 'Sylhet', 'Rajshahi', 'Khulna', 'Barishal', 'Rangpur', 'Mymensingh'];
const CUISINE_OPTIONS = [
  'Burgers',
  'Pizza',
  'Bangladeshi',
  'Thai',
  'Chinese',
  'Indian',
  'Fast Food',
  'Desserts',
  'Bakery',
  'Beverages',
  'Healthy Food',
  'Breakfast',
];

const EMPTY_FORM = {
  name: '',
  logoUrl: '',
  coverImageUrl: '/src/assets/images/dish_kacchi_biryani_1795293018282.jpg',
  ownerName: '',
  ownerPhone: '+880 17',
  ownerEmail: '',
  address: '',
  division: 'Dhaka',
  district: 'Dhaka',
  area: 'Gulshan',
  lat: 23.7925,
  lng: 90.4078,
  cuisineTypes: ['Bangladeshi'],
  openingHours: '10:00 AM – 11:30 PM',
  deliveryRadiusKm: 6,
  deliveryFee: 45,
  minOrderAmount: 180,
  commissionPercent: 18,
  description: '',
  approvalStatus: 'approved' as 'approved' | 'pending' | 'rejected',
  isOpen: true,
  isFeatured: false,
  freeDelivery: false,
  discountLabel: '',
};

export const AdminBusinessModule: React.FC<AdminBusinessModuleProps> = ({
  restaurants,
  onRefresh,
  onOpenMenuForRestaurant,
  onNotice,
  onError,
}) => {
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'approved' | 'pending' | 'rejected'>('all');

  // Real Google Places Discovery & Import state
  const [placesOpen, setPlacesOpen] = useState(false);
  const [placesQuery, setPlacesQuery] = useState('');
  const [placesLoading, setPlacesLoading] = useState(false);
  const [placesResults, setPlacesResults] = useState<DiscoveredPlace[]>([]);
  const [importingPlaceId, setImportingPlaceId] = useState<string | null>(null);

  // 10-Step Partner Verification Onboarding Panel state
  const [onboardingRestId, setOnboardingRestId] = useState<number | null>(null);
  const [onboardingBusy, setOnboardingBusy] = useState(false);
  const [tradeLicenseInput, setTradeLicenseInput] = useState('');
  const [ownerConsentNameInput, setOwnerConsentNameInput] = useState('');
  const [verificationNotesInput, setVerificationNotesInput] = useState('');

  const handleSearchRealPlaces = async (e: React.FormEvent) => {
    e.preventDefault();
    if (placesQuery.trim().length < 2) {
      onError('Enter a restaurant name or area to search Google Places.');
      return;
    }
    setPlacesLoading(true);
    try {
      const res = await apiFetch<{ places: DiscoveredPlace[] }>(
        `/api/maps/places/search?q=${encodeURIComponent(placesQuery.trim())}`
      );
      setPlacesResults(res.places || []);
      if (!res.places?.length) {
        onError('No real restaurants found on Google Places for that query.');
      }
    } catch (err: any) {
      setPlacesResults([]);
      onError(err?.message || 'Google Places API search failed.');
    } finally {
      setPlacesLoading(false);
    }
  };

  const handleImportGooglePlace = async (place: DiscoveredPlace) => {
    setImportingPlaceId(place.googlePlaceId);
    try {
      const areaGuess =
        place.address
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)[1] || 'Verified Area';
      const res = await adminApiFetch<{ restaurant: Restaurant }>('/api/admin/restaurants/import-place', {
        method: 'POST',
        body: JSON.stringify({
          googlePlaceId: place.googlePlaceId,
          name: place.name,
          address: place.address,
          lat: place.lat,
          lng: place.lng,
          area: areaGuess,
          phone: place.phone,
          websiteUrl: place.websiteUrl,
          googleMapsUrl: place.googleMapsUrl,
          googleRating: place.googleRating,
          googleReviewCount: place.googleReviewCount,
          openingHours: place.openingHoursText?.[0] || 'Verify hours with owner',
          coverImageUrl: place.photoUrl,
          cuisineTypes: place.primaryType
            ? [place.primaryType.replace(/_/g, ' ')]
            : ['Restaurant'],
        }),
      });
      onNotice(
        `Imported "${place.name}" from Google Places into 10-step Partner Onboarding (remains hidden until verified & activated).`
      );
      await onRefresh();
      setOnboardingRestId(res.restaurant.id);
      setTradeLicenseInput('');
      setOwnerConsentNameInput('');
      setVerificationNotesInput('');
    } catch (err: any) {
      onError(err?.message || 'Failed to import restaurant from Google Places.');
    } finally {
      setImportingPlaceId(null);
    }
  };

  const handlePatchOnboarding = async (
    restId: number,
    patch: Record<string, unknown>,
    successMsg: string
  ) => {
    setOnboardingBusy(true);
    try {
      await adminApiFetch(`/api/admin/restaurants/${restId}/onboarding`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      onNotice(successMsg);
      await onRefresh();
    } catch (err: any) {
      onError(err?.message || 'Unable to update onboarding verification step.');
    } finally {
      setOnboardingBusy(false);
    }
  };

  const handleFileUpload = (field: 'logoUrl' | 'coverImageUrl', file: File | null) => {
    if (!file) return;
    if (file.size > 2_000_000) {
      onError('Image must be smaller than 2 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setForm((prev) => ({ ...prev, [field]: reader.result as string }));
      }
    };
    reader.readAsDataURL(file);
  };

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setFormOpen(true);
  };

  const openEdit = (r: Restaurant) => {
    setEditingId(r.id);
    setForm({
      name: r.name,
      logoUrl: r.logoUrl || '',
      coverImageUrl: r.coverImageUrl,
      ownerName: r.ownerName || 'Partner Owner',
      ownerPhone: r.ownerPhone || r.phone,
      ownerEmail: r.ownerEmail || 'partner@foodexpress.bd',
      address: r.address,
      division: r.division || 'Dhaka',
      district: r.district || 'Dhaka',
      area: r.area,
      lat: r.lat,
      lng: r.lng,
      cuisineTypes: r.cuisineTypes.length > 0 ? r.cuisineTypes : ['Bangladeshi'],
      openingHours: r.openingHours,
      deliveryRadiusKm: r.deliveryRadiusKm ?? 6,
      deliveryFee: r.deliveryFee,
      minOrderAmount: r.minOrderAmount,
      commissionPercent: Math.round((r.commissionRate || 0.18) * 100),
      description: r.description,
      approvalStatus: (r.approvalStatus as any) || (r.isVerified ? 'approved' : 'pending'),
      isOpen: r.isOpen,
      isFeatured: Boolean(r.isFeatured),
      freeDelivery: r.freeDelivery,
      discountLabel: r.discountLabel || '',
    });
    setFormOpen(true);
  };

  const toggleCuisine = (c: string) => {
    setForm((prev) => {
      const exists = prev.cuisineTypes.includes(c);
      if (exists && prev.cuisineTypes.length === 1) return prev;
      return {
        ...prev,
        cuisineTypes: exists
          ? prev.cuisineTypes.filter((x) => x !== c)
          : [...prev.cuisineTypes, c],
      };
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name: form.name,
        logoUrl: form.logoUrl,
        coverImageUrl: form.coverImageUrl,
        ownerName: form.ownerName,
        ownerPhone: form.ownerPhone,
        ownerEmail: form.ownerEmail,
        phone: form.ownerPhone,
        address: form.address,
        division: form.division,
        district: form.district,
        area: form.area,
        lat: Number(form.lat),
        lng: Number(form.lng),
        cuisineTypes: form.cuisineTypes,
        openingHours: form.openingHours,
        deliveryRadiusKm: Number(form.deliveryRadiusKm),
        deliveryFee: Number(form.deliveryFee),
        minOrderAmount: Number(form.minOrderAmount),
        commissionRate: Number(form.commissionPercent) / 100,
        description: form.description,
        approvalStatus: form.approvalStatus,
        isOpen: form.isOpen,
        isFeatured: form.isFeatured,
        freeDelivery: form.freeDelivery,
        discountLabel: form.discountLabel.trim() || null,
      };

      if (editingId) {
        await adminApiFetch(`/api/admin/restaurants/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        onNotice(`Updated "${form.name}" successfully.`);
      } else {
        const created = await adminApiFetch<Restaurant>('/api/admin/restaurants', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onNotice(`Published "${created.name}". You can now add its menu items.`);
      }
      setFormOpen(false);
      setEditingId(null);
      await onRefresh();
    } catch (err: any) {
      onError(err?.message || 'Unable to save restaurant.');
    } finally {
      setSaving(false);
    }
  };

  const quickPatch = async (id: number, patch: Record<string, unknown>, msg: string) => {
    try {
      await adminApiFetch(`/api/admin/restaurants/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      onNotice(msg);
      await onRefresh();
    } catch (err: any) {
      onError(err?.message || 'Action failed.');
    }
  };

  const handleDelete = async (r: Restaurant) => {
    try {
      await adminApiFetch(`/api/admin/restaurants/${r.id}`, { method: 'DELETE' });
      onNotice(`Deleted restaurant "${r.name}".`);
      await onRefresh();
    } catch (err: any) {
      onError(err?.message || 'Unable to delete restaurant.');
    }
  };

  const filtered = restaurants.filter((r) => {
    const matchesSearch =
      !search.trim() ||
      r.name.toLowerCase().includes(search.toLowerCase()) ||
      r.area.toLowerCase().includes(search.toLowerCase()) ||
      (r.ownerName || '').toLowerCase().includes(search.toLowerCase());
    const status = r.approvalStatus || (r.isVerified ? 'approved' : 'pending');
    const matchesStatus = statusFilter === 'all' || status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display font-bold text-lg text-zinc-900">
            Real Restaurant Discovery &amp; Partner Verification (Admin-Only)
          </h2>
          <p className="text-xs text-zinc-500">
            Import real businesses from Google Places and complete the 10-step Partner Verification before enabling online ordering.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setPlacesOpen((v) => !v)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold"
          >
            <Search className="w-4 h-4" />
            {placesOpen ? 'Close Google Places Import' : 'Discover & Import from Google Places'}
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#E21B70] hover:bg-[#c81662] text-white text-xs font-semibold"
          >
            <Plus className="w-4 h-4" />
            Manual Partner Entry
          </button>
        </div>
      </div>

      {/* Real Google Places Discovery & Onboarding Import Panel */}
      {placesOpen && (
        <div className="rounded-2xl bg-white border border-zinc-200 p-5 space-y-4">
          <div>
            <h3 className="font-display font-bold text-sm text-zinc-900 flex items-center gap-2">
              <MapPin className="w-4 h-4 text-[#E21B70]" />
              Step 1: Search Real Restaurants on Google Maps Platform (Places API New)
            </h3>
            <p className="text-xs text-zinc-500 mt-0.5">
              Imported restaurants start in <strong className="text-zinc-800">Verification In Progress</strong> and remain hidden from online ordering until all partner checks are completed.
            </p>
          </div>
          <form onSubmit={handleSearchRealPlaces} className="flex flex-wrap gap-2">
            <input
              type="text"
              value={placesQuery}
              onChange={(e) => setPlacesQuery(e.target.value)}
              placeholder="Search real restaurant name or neighborhood (e.g. Restaurants in Banani Dhaka, Star Kabab...)"
              className="flex-1 min-w-[240px] px-3.5 py-2 rounded-xl border border-zinc-200 text-sm"
            />
            <button
              type="submit"
              disabled={placesLoading}
              className="px-4 py-2 rounded-xl bg-[#E21B70] hover:bg-[#c81662] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
            >
              {placesLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
              Search Google Places
            </button>
          </form>

          {placesResults.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-96 overflow-y-auto pr-1">
              {placesResults.map((place) => {
                const alreadyLinked = Boolean(place.linkedPartnerRestaurantId);
                return (
                  <div
                    key={place.googlePlaceId}
                    className="rounded-xl border border-zinc-200 p-3.5 flex items-start justify-between gap-3 bg-zinc-50/50"
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="text-sm font-bold text-zinc-900 truncate">{place.name}</p>
                      <p className="text-xs text-zinc-600 line-clamp-2">{place.address}</p>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-500">
                        {place.googleRating !== null && (
                          <span className="font-mono font-semibold text-zinc-800">
                            ★ {place.googleRating.toFixed(1)} ({place.googleReviewCount})
                          </span>
                        )}
                        {place.phone && <span>{place.phone}</span>}
                        {place.googleMapsUrl && (
                          <a
                            href={place.googleMapsUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-0.5 text-[#E21B70] hover:underline"
                          >
                            Maps <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={alreadyLinked || importingPlaceId === place.googlePlaceId}
                      onClick={() => handleImportGooglePlace(place)}
                      className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 disabled:bg-emerald-600 disabled:opacity-80 text-white text-xs font-semibold shrink-0 inline-flex items-center gap-1"
                    >
                      {importingPlaceId === place.googlePlaceId ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : alreadyLinked ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Imported
                        </>
                      ) : (
                        'Import'
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 10-Step Partner Verification Onboarding Drawer/Card */}
      {onboardingRestId &&
        (() => {
          const targetRest = restaurants.find((r) => r.id === onboardingRestId);
          if (!targetRest) return null;
          const v = targetRest.verification;
          const checklist: { key: string; label: string; checked: boolean; locked?: boolean }[] = [
            { key: 'stepDiscovered', label: '1. Real Restaurant Discovered / Registered', checked: Boolean(v?.stepDiscovered ?? true), locked: true },
            { key: 'stepReviewed', label: '2. Admin Business Profile Reviewed', checked: Boolean(v?.stepReviewed) },
            { key: 'stepContacted', label: '3. Restaurant Owner Contacted', checked: Boolean(v?.stepContacted) },
            { key: 'stepOwnerConsent', label: '4. Explicit Owner Partnership Consent Obtained *', checked: Boolean(v?.stepOwnerConsent) },
            { key: 'stepBusinessVerified', label: '5. Trade License & Physical Address Verified *', checked: Boolean(v?.stepBusinessVerified) },
            { key: 'stepPartnerAccountCreated', label: '6. Partner Dashboard Account Provisioned', checked: Boolean(v?.stepPartnerAccountCreated) },
            { key: 'stepMenuAdded', label: '7. Real Verified Menu Items Added *', checked: Boolean(v?.stepMenuAdded) },
            { key: 'stepPricesVerified', label: '8. Menu Prices Verified with Owner *', checked: Boolean(v?.stepPricesVerified) },
            { key: 'stepCommissionConfigured', label: '9. Commission Rate & Settlement Agreed *', checked: Boolean(v?.stepCommissionConfigured) },
            { key: 'stepActivated', label: '10. Activated as Verified Food Express Partner', checked: Boolean(v?.stepActivated), locked: true },
          ];
          const readyToActivate =
            Boolean(v?.stepOwnerConsent) &&
            Boolean(v?.stepBusinessVerified) &&
            Boolean(v?.stepMenuAdded) &&
            Boolean(v?.stepPricesVerified) &&
            Boolean(v?.stepCommissionConfigured);

          return (
            <div className="rounded-2xl bg-white border-2 border-[#E21B70]/40 p-5 space-y-4 shadow-sm">
              <div className="flex items-start justify-between gap-3 border-b border-zinc-200 pb-3">
                <div>
                  <h3 className="font-display font-bold text-base text-zinc-900 flex items-center gap-2">
                    <ClipboardCheck className="w-4 h-4 text-[#E21B70]" />
                    10-Step Partner Verification: {targetRest.name}
                  </h3>
                  <p className="text-xs text-zinc-500">
                    {targetRest.address} · Status:{' '}
                    <strong className="uppercase text-zinc-900">
                      {targetRest.partnershipStatus || targetRest.approvalStatus}
                    </strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setOnboardingRestId(null)}
                  className="p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {checklist.map((step) => (
                  <label
                    key={step.key}
                    className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-xs ${
                      step.checked
                        ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900 font-semibold'
                        : 'border-zinc-200 bg-white text-zinc-700'
                    } ${step.locked ? 'opacity-80' : 'cursor-pointer'}`}
                  >
                    <input
                      type="checkbox"
                      checked={step.checked}
                      disabled={step.locked || onboardingBusy}
                      onChange={(e) =>
                        handlePatchOnboarding(
                          targetRest.id,
                          { [step.key]: e.target.checked },
                          `Updated "${step.label}" for ${targetRest.name}.`
                        )
                      }
                    />
                    <span>{step.label}</span>
                  </label>
                ))}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <input
                  type="text"
                  value={ownerConsentNameInput || v?.ownerConsentName || ''}
                  onChange={(e) => setOwnerConsentNameInput(e.target.value)}
                  placeholder="Owner Consent Signatory Name"
                  className="px-3 py-2 rounded-xl border border-zinc-200 text-xs"
                />
                <input
                  type="text"
                  value={tradeLicenseInput || v?.tradeLicenseNumber || ''}
                  onChange={(e) => setTradeLicenseInput(e.target.value)}
                  placeholder="Trade License / Business Reg #"
                  className="px-3 py-2 rounded-xl border border-zinc-200 text-xs"
                />
                <input
                  type="text"
                  value={verificationNotesInput || v?.verificationNotes || ''}
                  onChange={(e) => setVerificationNotesInput(e.target.value)}
                  placeholder="Verification Audit Notes"
                  className="px-3 py-2 rounded-xl border border-zinc-200 text-xs"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-200">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={onboardingBusy}
                    onClick={() =>
                      handlePatchOnboarding(
                        targetRest.id,
                        {
                          ownerConsentName: ownerConsentNameInput || v?.ownerConsentName || undefined,
                          tradeLicenseNumber: tradeLicenseInput || v?.tradeLicenseNumber || undefined,
                          verificationNotes: verificationNotesInput || v?.verificationNotes || undefined,
                        },
                        `Saved verification documents/notes for ${targetRest.name}.`
                      )
                    }
                    className="px-3.5 py-2 rounded-xl border border-zinc-200 text-xs font-semibold text-zinc-800 hover:bg-zinc-50"
                  >
                    Save Verification Notes
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenMenuForRestaurant(targetRest.id)}
                    className="px-3.5 py-2 rounded-xl border border-zinc-200 text-xs font-semibold text-zinc-800 hover:bg-zinc-50 inline-flex items-center gap-1"
                  >
                    <Utensils className="w-3.5 h-3.5" />
                    Add / Verify Menu Items
                  </button>
                </div>

                <button
                  type="button"
                  disabled={!readyToActivate || onboardingBusy || Boolean(v?.stepActivated)}
                  onClick={() =>
                    handlePatchOnboarding(
                      targetRest.id,
                      { activatePartner: true },
                      `${targetRest.name} is now an active, verified Food Express Partner!`
                    )
                  }
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <ShieldCheck className="w-4 h-4" />
                  {v?.stepActivated
                    ? 'Verified Partner Active'
                    : 'Activate as Food Express Partner'}
                </button>
              </div>
            </div>
          );
        })()}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search restaurant, area, or owner..."
          className="flex-1 min-w-[220px] px-3.5 py-2 rounded-xl border border-zinc-200 text-sm"
        />
        <div className="flex items-center gap-1.5">
          {(['all', 'approved', 'pending', 'rejected'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize ${
                statusFilter === st
                  ? 'bg-zinc-900 text-white'
                  : 'border border-zinc-200 text-zinc-600 hover:bg-zinc-50'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* Add / Edit Restaurant Full 19-Field Form */}
      {formOpen && (
        <form
          onSubmit={handleSave}
          className="rounded-2xl bg-white border border-zinc-200 p-5 sm:p-6 space-y-5 shadow-sm"
        >
          <div className="flex items-center justify-between border-b border-zinc-200 pb-3">
            <h3 className="font-display font-bold text-base text-zinc-900 flex items-center gap-2">
              <Store className="w-4 h-4 text-[#E21B70]" />
              {editingId ? 'Edit Restaurant Details' : 'Add & Publish Restaurant (Master Admin)'}
            </h3>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-100"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-zinc-600 mb-1">Restaurant Name *</label>
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g. Dhaka Royal Kitchen"
                className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-zinc-600 mb-1">Owner Name *</label>
              <input
                required
                value={form.ownerName}
                onChange={(e) => setForm({ ...form, ownerName: e.target.value })}
                placeholder="Full owner name"
                className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-zinc-600 mb-1">Owner Phone *</label>
              <input
                required
                value={form.ownerPhone}
                onChange={(e) => setForm({ ...form, ownerPhone: e.target.value })}
                placeholder="+880 1711-000000"
                className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-600 mb-1">Owner Email *</label>
              <input
                type="email"
                required
                value={form.ownerEmail}
                onChange={(e) => setForm({ ...form, ownerEmail: e.target.value })}
                placeholder="owner@restaurant.bd"
                className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-zinc-600 mb-1">Division *</label>
              <select
                value={form.division}
                onChange={(e) => setForm({ ...form, division: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm"
              >
                {DIVISIONS.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-zinc-600 mb-1">District *</label>
              <input
                required
                value={form.district}
                onChange={(e) => setForm({ ...form, district: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-600 mb-1">Area *</label>
              <input
                required
                value={form.area}
                onChange={(e) => setForm({ ...form, area: e.target.value })}
                placeholder="Gulshan, Banani, Dhanmondi..."
                className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-zinc-600 mb-1">Full Street Address *</label>
              <input
                required
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                placeholder="House 14, Road 71, Gulshan 2, Dhaka"
                className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm"
              />
            </div>

            {/* Logo & Cover Image */}
            <div>
              <label className="block text-xs font-semibold text-zinc-600 mb-1">Restaurant Logo URL / Upload</label>
              <div className="flex gap-2">
                <input
                  value={form.logoUrl}
                  onChange={(e) => setForm({ ...form, logoUrl: e.target.value })}
                  placeholder="https://... or upload"
                  className="flex-1 px-3 py-2 rounded-xl border border-zinc-200 text-xs"
                />
                <label className="px-3 py-2 rounded-xl border border-zinc-200 text-xs font-semibold cursor-pointer hover:bg-zinc-50 inline-flex items-center gap-1 shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleFileUpload('logoUrl', e.target.files?.[0] ?? null)}
                  />
                </label>
              </div>
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-zinc-600 mb-1">Cover Image URL / Upload</label>
              <div className="flex gap-2">
                <input
                  value={form.coverImageUrl}
                  onChange={(e) => setForm({ ...form, coverImageUrl: e.target.value })}
                  placeholder="/src/assets/images/..."
                  className="flex-1 px-3 py-2 rounded-xl border border-zinc-200 text-xs"
                />
                <label className="px-3 py-2 rounded-xl border border-zinc-200 text-xs font-semibold cursor-pointer hover:bg-zinc-50 inline-flex items-center gap-1 shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  Upload
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleFileUpload('coverImageUrl', e.target.files?.[0] ?? null)}
                  />
                </label>
              </div>
            </div>

            {/* Operations & Pricing */}
            <div>
              <label className="block text-xs font-semibold text-zinc-600 mb-1">Opening Hours *</label>
              <input
                required
                value={form.openingHours}
                onChange={(e) => setForm({ ...form, openingHours: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-zinc-600 mb-1">Delivery Radius (km)</label>
              <input
                type="number"
                step="0.5"
                min="1"
                max="50"
                value={form.deliveryRadiusKm}
                onChange={(e) => setForm({ ...form, deliveryRadiusKm: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-zinc-600 mb-1">Delivery Fee (৳)</label>
              <input
                type="number"
                min="0"
                value={form.deliveryFee}
                onChange={(e) => setForm({ ...form, deliveryFee: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-600 mb-1">Minimum Order (৳)</label>
              <input
                type="number"
                min="0"
                value={form.minOrderAmount}
                onChange={(e) => setForm({ ...form, minOrderAmount: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-zinc-600 mb-1">Commission Percentage (%)</label>
              <input
                type="number"
                min="0"
                max="50"
                value={form.commissionPercent}
                onChange={(e) => setForm({ ...form, commissionPercent: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-zinc-600 mb-1">Restaurant Status</label>
              <select
                value={form.approvalStatus}
                onChange={(e) => setForm({ ...form, approvalStatus: e.target.value as any })}
                className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm"
              >
                <option value="approved">Approved & Published</option>
                <option value="pending">Pending Review (Hidden)</option>
                <option value="rejected">Rejected (Hidden)</option>
              </select>
            </div>
          </div>

          {/* Cuisines */}
          <div>
            <label className="block text-xs font-semibold text-zinc-600 mb-1.5">Cuisine Types *</label>
            <div className="flex flex-wrap gap-1.5">
              {CUISINE_OPTIONS.map((c) => {
                const selected = form.cuisineTypes.includes(c);
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => toggleCuisine(c)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                      selected
                        ? 'bg-[#E21B70] text-white border-[#E21B70]'
                        : 'border-zinc-200 text-zinc-600 hover:bg-zinc-50'
                    }`}
                  >
                    {c}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Description + Toggles */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-zinc-600 mb-1">Restaurant Description *</label>
              <textarea
                required
                rows={3}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="Describe specialties, kitchen standards, and signature dishes..."
                className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm"
              />
              <div className="mt-2 flex flex-wrap gap-4 text-xs">
                <label className="inline-flex items-center gap-1.5 font-medium">
                  <input
                    type="checkbox"
                    checked={form.isOpen}
                    onChange={(e) => setForm({ ...form, isOpen: e.target.checked })}
                  />
                  Active / Open for Orders
                </label>
                <label className="inline-flex items-center gap-1.5 font-medium">
                  <input
                    type="checkbox"
                    checked={form.isFeatured}
                    onChange={(e) => setForm({ ...form, isFeatured: e.target.checked })}
                  />
                  Featured on Homepage
                </label>
                <label className="inline-flex items-center gap-1.5 font-medium">
                  <input
                    type="checkbox"
                    checked={form.freeDelivery}
                    onChange={(e) => setForm({ ...form, freeDelivery: e.target.checked })}
                  />
                  Free Delivery Badge
                </label>
              </div>
            </div>

            {/* GPS Coordinates + Interactive Map Pin */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-zinc-600 flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-[#E21B70]" />
                  GPS Coordinates (Click map to pin)
                </label>
                <span className="text-[11px] font-mono text-zinc-500">
                  {form.lat.toFixed(4)}, {form.lng.toFixed(4)}
                </span>
              </div>
              <div className="h-36 rounded-xl overflow-hidden border border-zinc-200">
                <DeliveryMap
                  center={{ lat: form.lat, lng: form.lng }}
                  zoom={13}
                  heightClass="h-36"
                  markers={[
                    {
                      id: 'rest-pin',
                      lat: form.lat,
                      lng: form.lng,
                      label: form.name || 'Restaurant Location',
                      kind: 'restaurant',
                    },
                  ]}
                  interactivePicker
                  onPickLocation={(coords) =>
                    setForm((prev) => ({
                      ...prev,
                      lat: Number(coords.lat.toFixed(5)),
                      lng: Number(coords.lng.toFixed(5)),
                    }))
                  }
                />
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-200">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="px-4 py-2 rounded-xl border border-zinc-200 text-sm font-semibold text-zinc-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-[#E21B70] hover:bg-[#c81662] text-white text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-60"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              {editingId ? 'Save Changes' : 'Create & Publish Restaurant'}
            </button>
          </div>
        </form>
      )}

      {/* Restaurant Table */}
      <div className="rounded-2xl bg-white border border-zinc-200 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-zinc-50 border-b border-zinc-200 text-zinc-500 uppercase tracking-wider">
            <tr>
              <th className="px-4 py-3">Restaurant & Owner</th>
              <th className="px-4 py-3">Location & Radius</th>
              <th className="px-4 py-3">Pricing & Comm.</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Controls</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-6 py-10 text-center text-xs text-zinc-500">
                  No restaurants in database yet. Click &ldquo;Discover &amp; Import from Google Places&rdquo; above to onboard a verified real-world restaurant partner.
                </td>
              </tr>
            ) : (
              filtered.map((r) => {
                const status = r.approvalStatus || (r.isVerified ? 'approved' : 'pending');
                return (
                  <tr key={r.id} className="hover:bg-zinc-50/70">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-sm text-zinc-900 flex items-center gap-1.5">
                        {r.name}
                        {r.isFeatured && <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />}
                      </div>
                      <div className="text-zinc-500">
                        {r.ownerName || 'Partner'} · {r.ownerPhone || r.phone}
                        {r.discoverySource === 'google_places' ? ' · Google Places Verified' : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-zinc-800">{r.area}, {r.district || 'Dhaka'}</div>
                      <div className="text-zinc-500 tabular-nums">Radius: {r.deliveryRadiusKm ?? 6} km · {r.openingHours}</div>
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      <div>Fee ৳{r.deliveryFee} · Min ৳{r.minOrderAmount}</div>
                      <div className="text-zinc-500">Commission: {Math.round(r.commissionRate * 100)}%</div>
                    </td>
                    <td className="px-4 py-3 space-y-1">
                      <div
                        className={`font-semibold capitalize ${
                          status === 'approved'
                            ? 'text-emerald-600'
                            : status === 'pending'
                            ? 'text-amber-600'
                            : 'text-rose-600'
                        }`}
                      >
                        {r.partnershipStatus ? r.partnershipStatus.replace(/_/g, ' ') : status}
                      </div>
                      <div className="text-zinc-500">{r.isOpen ? 'Active / Live' : 'Not Ordering Yet'}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => {
                            setOnboardingRestId(r.id);
                            setTradeLicenseInput(r.verification?.tradeLicenseNumber || '');
                            setOwnerConsentNameInput(r.verification?.ownerConsentName || '');
                            setVerificationNotesInput(r.verification?.verificationNotes || '');
                          }}
                          className="px-2.5 py-1 rounded-lg bg-[#E21B70]/10 text-[#E21B70] border border-[#E21B70]/30 font-semibold inline-flex items-center gap-1"
                        >
                          <ClipboardCheck className="w-3 h-3" />
                          Verify (10-Step)
                        </button>
                        {status === 'pending' && (
                          <button
                            type="button"
                            onClick={() =>
                              quickPatch(r.id, { approvalStatus: 'rejected', isVerified: false, isOpen: false }, `Rejected ${r.name}.`)
                            }
                            className="px-2.5 py-1 rounded-lg border border-rose-200 text-rose-700 font-semibold inline-flex items-center gap-1"
                          >
                            <XCircle className="w-3 h-3" />
                            Reject
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            quickPatch(r.id, { isOpen: !r.isOpen }, `${r.name} ${r.isOpen ? 'deactivated' : 'activated'}.`)
                          }
                          className="px-2.5 py-1 rounded-lg border border-zinc-200 font-semibold hover:bg-zinc-50"
                        >
                          {r.isOpen ? 'Deactivate' : 'Activate'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenMenuForRestaurant(r.id)}
                          className="px-2.5 py-1 rounded-lg border border-zinc-200 font-semibold hover:bg-zinc-50 inline-flex items-center gap-1"
                        >
                          <Utensils className="w-3 h-3" />
                          Menu
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(r)}
                          className="p-1.5 rounded-lg border border-zinc-200 hover:bg-zinc-50"
                          title="Edit restaurant"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(r)}
                          className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50"
                          title="Delete restaurant"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
