import React, { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  FileCheck2,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Store,
  UserCheck,
  X,
} from 'lucide-react';
import { adminApiFetch, apiFetch } from '../../lib/api';
import {
  MartVendor,
  PartnerApplication,
  PartnerCategory,
  UnifiedPartnerEntry,
} from '../../types';

interface AdminPartnerDirectoryModuleProps {
  initialTab?: 'directory' | 'applications' | 'mart_vendors' | 'other_partners';
  onRefreshParent: () => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

const PROFILE_TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'info', label: 'Personal / Business Info' },
  { key: 'documents', label: 'Documents & Verification' },
  { key: 'orders', label: 'Orders' },
  { key: 'earnings', label: 'Earnings' },
  { key: 'vouchers', label: 'Payments & Vouchers' },
  { key: 'performance', label: 'Performance' },
  { key: 'reviews', label: 'Reviews & Complaints' },
  { key: 'activity', label: 'Activity History' },
] as const;

export const AdminPartnerDirectoryModule: React.FC<AdminPartnerDirectoryModuleProps> = ({
  initialTab = 'directory',
  onRefreshParent,
  onNotice,
  onError,
}) => {
  const [activeTab, setActiveTab] = useState<'directory' | 'applications' | 'mart_vendors' | 'other_partners'>(
    initialTab
  );
  const [loading, setLoading] = useState(true);
  const [directory, setDirectory] = useState<UnifiedPartnerEntry[]>([]);
  const [applications, setApplications] = useState<PartnerApplication[]>([]);
  const [vendors, setVendors] = useState<MartVendor[]>([]);
  const [categories, setCategories] = useState<PartnerCategory[]>([]);

  // Filters
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  // 9-Tab Partner Profile Drawer
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileData, setProfileData] = useState<any | null>(null);
  const [profileTab, setProfileTab] = useState<(typeof PROFILE_TABS)[number]['key']>('overview');

  // Add Document inside profile drawer
  const [docType, setDocType] = useState('trade_license');
  const [docNumber, setDocNumber] = useState('');

  // New Vendor / Business Partner Modal
  const [showAddVendor, setShowAddVendor] = useState(false);
  const [vendorForm, setVendorForm] = useState({
    categorySlug: 'mart_vendor',
    storeName: '',
    ownerName: '',
    phone: '',
    email: '',
    address: '',
    area: '',
    operatingHours: '8:00 AM – 10:00 PM',
    commissionPercent: '12',
    mfsProvider: 'bKash',
    payoutAccountNumber: '',
  });

  // New Application Modal
  const [showAddApp, setShowAddApp] = useState(false);
  const [appForm, setAppForm] = useState({
    partnerType: 'restaurant',
    applicantName: '',
    businessName: '',
    phone: '',
    email: '',
    address: '',
    zoneName: '',
    docNumber: '',
  });

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [dirRes, appRows, vendorRows, catRows] = await Promise.all([
        adminApiFetch<{ partners: UnifiedPartnerEntry[] }>(
          `/api/admin/partners/directory?q=${encodeURIComponent(search)}&type=${encodeURIComponent(typeFilter)}&status=${encodeURIComponent(statusFilter)}`
        ),
        adminApiFetch<PartnerApplication[]>('/api/admin/partner-applications'),
        adminApiFetch<MartVendor[]>('/api/admin/mart-vendors'),
        adminApiFetch<PartnerCategory[]>('/api/admin/partner-categories'),
      ]);
      setDirectory(dirRes.partners || []);
      setApplications(appRows || []);
      setVendors(vendorRows || []);
      setCategories(catRows || []);
    } catch (err: any) {
      onError(err?.message || 'Unable to load Partner Management data.');
    } finally {
      setLoading(false);
    }
  }, [search, typeFilter, statusFilter, onError]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const openPartnerProfile = async (partnerType: string, partnerId: number) => {
    setProfileLoading(true);
    setProfileTab('overview');
    try {
      const data = await adminApiFetch<any>(`/api/admin/partners/${partnerType}/${partnerId}/profile`);
      setProfileData(data);
    } catch (err: any) {
      onError(err?.message || 'Unable to load partner profile.');
    } finally {
      setProfileLoading(false);
    }
  };

  const handleReviewApplication = async (
    app: PartnerApplication,
    decision: 'approve' | 'reject' | 'request_info' | 'suspend' | 'reactivate'
  ) => {
    try {
      await adminApiFetch(`/api/admin/partner-applications/${app.id}/review`, {
        method: 'PATCH',
        body: JSON.stringify({
          decision,
          adminNotes: `Decision "${decision}" recorded by Super Admin`,
        }),
      });
      onNotice(`Application ${app.applicationNumber}: ${decision.replace(/_/g, ' ')} completed.`);
      await Promise.all([loadAll(), onRefreshParent()]);
    } catch (err: any) {
      onError(err?.message || 'Unable to process application review.');
    }
  };

  const handleCreateVendor = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await adminApiFetch('/api/admin/mart-vendors', {
        method: 'POST',
        body: JSON.stringify({
          ...vendorForm,
          commissionPercent: Number(vendorForm.commissionPercent || 12),
        }),
      });
      onNotice(`${vendorForm.storeName} onboarded as verified partner.`);
      setShowAddVendor(false);
      setVendorForm({
        categorySlug: 'mart_vendor',
        storeName: '',
        ownerName: '',
        phone: '',
        email: '',
        address: '',
        area: '',
        operatingHours: '8:00 AM – 10:00 PM',
        commissionPercent: '12',
        mfsProvider: 'bKash',
        payoutAccountNumber: '',
      });
      await Promise.all([loadAll(), onRefreshParent()]);
    } catch (err: any) {
      onError(err?.message || 'Unable to create vendor partner.');
    }
  };

  const handleCreateApplication = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/partner-applications', {
        method: 'POST',
        body: JSON.stringify({
          partnerType: appForm.partnerType,
          applicantName: appForm.applicantName,
          businessName: appForm.businessName,
          phone: appForm.phone,
          email: appForm.email,
          address: appForm.address,
          zoneName: appForm.zoneName,
          documentsJson: appForm.docNumber
            ? [{ docType: 'registration_doc', docNumber: appForm.docNumber }]
            : [],
        }),
      });
      onNotice('Partner application recorded in approval queue.');
      setShowAddApp(false);
      setAppForm({
        partnerType: 'restaurant',
        applicantName: '',
        businessName: '',
        phone: '',
        email: '',
        address: '',
        zoneName: '',
        docNumber: '',
      });
      await loadAll();
    } catch (err: any) {
      onError(err?.message || 'Unable to create partner application.');
    }
  };

  const handleAddDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profileData || !docNumber.trim()) return;
    try {
      await adminApiFetch('/api/admin/partner-documents', {
        method: 'POST',
        body: JSON.stringify({
          partnerType: profileData.partnerType,
          partnerId: profileData.partnerId,
          documentType: docType,
          documentNumber: docNumber.trim(),
          status: 'verified',
        }),
      });
      setDocNumber('');
      onNotice('Verification document saved.');
      await openPartnerProfile(profileData.partnerType, profileData.partnerId);
    } catch (err: any) {
      onError(err?.message || 'Unable to save document.');
    }
  };

  const filteredVendors = vendors.filter((v) =>
    activeTab === 'mart_vendors' ? v.categorySlug === 'mart_vendor' : v.categorySlug !== 'mart_vendor'
  );

  const pendingAppsCount = applications.filter((a) => a.status === 'pending' || a.status === 'info_requested').length;

  return (
    <div className="space-y-5">
      {/* Navigation & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 border border-zinc-200 dark:border-zinc-800 rounded-xl p-1 bg-white dark:bg-zinc-950">
          {[
            { key: 'directory', label: `Unified Partner Directory (${directory.length})` },
            { key: 'applications', label: `Partner Applications (${pendingAppsCount} pending)` },
            { key: 'mart_vendors', label: `Mart Vendors (${vendors.filter((v) => v.categorySlug === 'mart_vendor').length})` },
            { key: 'other_partners', label: `Other Business Partners (${vendors.filter((v) => v.categorySlug !== 'mart_vendor').length})` },
          ].map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveTab(t.key as any)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                activeTab === t.key
                  ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowAddApp(true)}
            className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <FileCheck2 className="w-3.5 h-3.5" /> New Application
          </button>
          <button
            type="button"
            onClick={() => {
              setVendorForm((prev) => ({
                ...prev,
                categorySlug: activeTab === 'other_partners' ? 'grocery' : 'mart_vendor',
              }));
              setShowAddVendor(true);
            }}
            className="h-9 px-3.5 rounded-lg bg-rose-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-rose-700"
          >
            <Plus className="w-3.5 h-3.5" /> Add Vendor / Partner
          </button>
          <button
            type="button"
            onClick={loadAll}
            className="h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* UNIFIED PARTNER DIRECTORY */}
      {activeTab === 'directory' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search across Restaurant, Rider, Mart Vendor & Business Partners..."
                className="w-full h-9 pl-8 pr-3 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-900 dark:text-zinc-100"
              />
            </div>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="h-9 px-3 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs"
            >
              <option value="all">All Partner Types</option>
              <option value="restaurant">Restaurant Partners</option>
              <option value="rider">Rider Partners</option>
              <option value="mart_vendor">Mart Vendors</option>
              <option value="business_partner">Other Business Partners</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-9 px-3 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs"
            >
              <option value="all">All Statuses</option>
              <option value="approved">Approved</option>
              <option value="active">Active</option>
              <option value="pending">Pending</option>
              <option value="suspended">Suspended</option>
            </select>
          </div>

          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-hidden">
            {loading ? (
              <div className="p-10 text-center text-xs text-zinc-500">Loading unified partner directory...</div>
            ) : directory.length === 0 ? (
              <div className="p-12 text-center text-xs text-zinc-500">
                No partners found. Onboard verified Restaurants, Riders, Mart Vendors, or Business Partners to populate this directory.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Partner</th>
                      <th className="py-3 px-4 font-semibold">Category</th>
                      <th className="py-3 px-4 font-semibold">Contact & Area</th>
                      <th className="py-3 px-4 font-semibold">Status</th>
                      <th className="py-3 px-4 font-semibold">Orders / Earnings</th>
                      <th className="py-3 px-4 font-semibold text-right">Profile</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                    {directory.map((p) => (
                      <tr key={`${p.partnerType}-${p.partnerId}`} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/50">
                        <td className="py-3 px-4">
                          <div className="font-bold text-zinc-900 dark:text-white">{p.name}</div>
                          <div className="font-mono text-[11px] text-zinc-500">{p.partnerCode} · {p.ownerName}</div>
                        </td>
                        <td className="py-3 px-4 uppercase font-semibold text-zinc-700 dark:text-zinc-300">
                          {p.categorySlug.replace(/_/g, ' ')}
                        </td>
                        <td className="py-3 px-4 text-zinc-600 dark:text-zinc-400">
                          <div>{p.phone}</div>
                          <div className="text-[11px] text-zinc-500">{p.area}</div>
                        </td>
                        <td className="py-3 px-4">
                          <span className="font-semibold uppercase text-zinc-900 dark:text-zinc-100">{p.status}</span>
                          <div className="text-[11px] text-zinc-500">{p.isVerified ? 'Verified' : 'Unverified'}</div>
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums">
                          <div>{p.totalOrders} orders</div>
                          <div className="text-[11px] text-zinc-500">৳{p.totalEarnings.toFixed(2)}</div>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => openPartnerProfile(p.partnerType, p.partnerId)}
                            className="px-3 py-1.5 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 font-semibold"
                          >
                            Open 9-Tab Profile
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* CENTRALIZED PARTNER APPLICATIONS */}
      {activeTab === 'applications' && (
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-hidden">
          {applications.length === 0 ? (
            <div className="p-12 text-center text-xs text-zinc-500">
              No partner applications submitted yet. Incoming Restaurant, Rider, Mart Vendor, and Business Partner applications appear here for Super Admin review.
            </div>
          ) : (
            <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {applications.map((app) => (
                <div key={app.id} className="p-4 flex flex-wrap items-start justify-between gap-4 text-xs">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-zinc-900 dark:text-white">{app.applicationNumber}</span>
                      <span className="uppercase font-semibold text-rose-600 dark:text-rose-400">
                        {app.partnerType.replace(/_/g, ' ')}
                      </span>
                      <span className="text-zinc-400">·</span>
                      <span className="uppercase font-semibold text-zinc-700 dark:text-zinc-300">{app.status}</span>
                    </div>
                    <p className="text-sm font-bold text-zinc-900 dark:text-white">
                      {app.businessName || app.applicantName}
                    </p>
                    <p className="text-zinc-500">
                      Applicant: {app.applicantName} · {app.phone} {app.email ? `· ${app.email}` : ''}
                    </p>
                    <p className="text-zinc-500">
                      Address: {app.address} {app.zoneName ? `(${app.zoneName})` : ''}
                    </p>
                    {app.documentsJson?.length > 0 && (
                      <p className="text-[11px] font-mono text-zinc-500">
                        Docs: {app.documentsJson.map((d) => `${d.docType}: ${d.docNumber}`).join(' · ')}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {app.status !== 'approved' && (
                      <button
                        type="button"
                        onClick={() => handleReviewApplication(app, 'approve')}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-700"
                      >
                        Approve & Activate
                      </button>
                    )}
                    {app.status === 'pending' && (
                      <button
                        type="button"
                        onClick={() => handleReviewApplication(app, 'request_info')}
                        className="px-3 py-1.5 rounded-lg border border-amber-400 text-amber-700 dark:text-amber-300 font-semibold"
                      >
                        Request Info
                      </button>
                    )}
                    {app.status !== 'rejected' && app.status !== 'approved' && (
                      <button
                        type="button"
                        onClick={() => handleReviewApplication(app, 'reject')}
                        className="px-3 py-1.5 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-semibold"
                      >
                        Reject
                      </button>
                    )}
                    {app.status === 'approved' && (
                      <button
                        type="button"
                        onClick={() => handleReviewApplication(app, 'suspend')}
                        className="px-3 py-1.5 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-semibold"
                      >
                        Suspend
                      </button>
                    )}
                    {app.status === 'suspended' && (
                      <button
                        type="button"
                        onClick={() => handleReviewApplication(app, 'reactivate')}
                        className="px-3 py-1.5 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 font-semibold"
                      >
                        Reactivate
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* MART VENDORS & OTHER BUSINESS PARTNERS */}
      {(activeTab === 'mart_vendors' || activeTab === 'other_partners') && (
        <div className="space-y-4">
          {activeTab === 'other_partners' && (
            <div className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs text-zinc-600 dark:text-zinc-400 flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
              <div>
                <strong className="text-zinc-900 dark:text-white">Category Governance:</strong>{' '}
                Grocery, Bakery, Pharmacy, Flower Shop, Electronics, and Other partner categories can be enabled or disabled anytime under Platform Settings → Partner Categories. Pharmacy partners require valid DGDA drug license verification.
              </div>
            </div>
          )}

          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-hidden">
            {filteredVendors.length === 0 ? (
              <div className="p-12 text-center text-xs text-zinc-500">
                <Store className="w-7 h-7 text-zinc-400 mx-auto mb-2" />
                No {activeTab === 'mart_vendors' ? 'Mart Vendors' : 'Other Business Partners'} onboarded yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Store / Partner</th>
                      <th className="py-3 px-4 font-semibold">Category</th>
                      <th className="py-3 px-4 font-semibold">Owner & Contact</th>
                      <th className="py-3 px-4 font-semibold">Commission</th>
                      <th className="py-3 px-4 font-semibold">Status</th>
                      <th className="py-3 px-4 font-semibold text-right">Profile</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                    {filteredVendors.map((v) => (
                      <tr key={v.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/50">
                        <td className="py-3 px-4">
                          <div className="font-bold text-zinc-900 dark:text-white">{v.storeName}</div>
                          <div className="font-mono text-[11px] text-zinc-500">{v.vendorCode} · {v.area || v.address}</div>
                        </td>
                        <td className="py-3 px-4 uppercase font-semibold">{v.categorySlug.replace(/_/g, ' ')}</td>
                        <td className="py-3 px-4">
                          <div>{v.ownerName}</div>
                          <div className="text-[11px] text-zinc-500">{v.phone}</div>
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums">{v.commissionPercent}%</td>
                        <td className="py-3 px-4 uppercase font-semibold">{v.status}</td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              openPartnerProfile(
                                v.categorySlug === 'mart_vendor' ? 'mart_vendor' : 'business_partner',
                                v.id
                              )
                            }
                            className="px-3 py-1.5 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 font-semibold"
                          >
                            View Profile
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 9-TAB PARTNER PROFILE DRAWER */}
      {(profileData || profileLoading) && (
        <div className="fixed inset-0 z-50 bg-black/50 flex justify-end">
          <div className="w-full max-w-3xl bg-white dark:bg-zinc-950 h-full overflow-y-auto border-l border-zinc-200 dark:border-zinc-800 p-6 space-y-5">
            {profileLoading ? (
              <div className="py-20 text-center text-xs text-zinc-500">Loading 9-tab partner profile...</div>
            ) : (
              profileData && (
                <>
                  <div className="flex items-start justify-between gap-3 border-b border-zinc-200 dark:border-zinc-800 pb-4">
                    <div>
                      <p className="font-mono text-[11px] uppercase text-rose-600 dark:text-rose-400">
                        {profileData.partnerType.replace(/_/g, ' ')} · {profileData.overview?.code}
                      </p>
                      <h3 className="text-xl font-extrabold text-zinc-900 dark:text-white mt-0.5">
                        {profileData.overview?.name}
                      </h3>
                      <p className="text-xs text-zinc-500 mt-0.5">
                        Status: {profileData.overview?.status} · {profileData.overview?.isVerified ? 'Verified Partner' : 'Unverified'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setProfileData(null)}
                      className="p-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* 9 Tabs */}
                  <div className="flex flex-wrap gap-1 border-b border-zinc-200 dark:border-zinc-800 pb-3">
                    {PROFILE_TABS.map((t) => (
                      <button
                        key={t.key}
                        type="button"
                        onClick={() => setProfileTab(t.key)}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                          profileTab === t.key
                            ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950'
                            : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>

                  {/* Tab Content */}
                  {profileTab === 'overview' && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      {Object.entries(profileData.overview || {}).map(([k, v]) => (
                        <div key={k} className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800">
                          <p className="text-[11px] text-zinc-500 capitalize">{k.replace(/([A-Z])/g, ' $1')}</p>
                          <p className="text-sm font-bold font-mono text-zinc-900 dark:text-white mt-1 truncate">
                            {typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v ?? '—')}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}

                  {profileTab === 'info' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      {Object.entries(profileData.info || {})
                        .filter(([, v]) => v !== null && typeof v !== 'object')
                        .map(([k, v]) => (
                          <div key={k} className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800">
                            <p className="text-[11px] text-zinc-500">{k}</p>
                            <p className="font-semibold text-zinc-900 dark:text-zinc-100 mt-0.5 break-all">
                              {String(v || '—')}
                            </p>
                          </div>
                        ))}
                    </div>
                  )}

                  {profileTab === 'documents' && (
                    <div className="space-y-4">
                      <form onSubmit={handleAddDocument} className="flex flex-wrap gap-2 text-xs">
                        <select
                          value={docType}
                          onChange={(e) => setDocType(e.target.value)}
                          className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                        >
                          <option value="trade_license">Trade License</option>
                          <option value="nid">National ID (NID)</option>
                          <option value="driving_license">Driving License</option>
                          <option value="food_safety">Food Safety Certificate</option>
                          <option value="tin">TIN / Tax Certificate</option>
                          <option value="pharmacy_license">DGDA Pharmacy License</option>
                        </select>
                        <input
                          required
                          value={docNumber}
                          onChange={(e) => setDocNumber(e.target.value)}
                          placeholder="Document number / reference"
                          className="flex-1 h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                        />
                        <button type="submit" className="h-9 px-3.5 rounded-lg bg-emerald-600 text-white font-semibold">
                          Add & Verify
                        </button>
                      </form>
                      {(profileData.documents || []).length === 0 ? (
                        <p className="text-xs text-zinc-500">No verification documents uploaded yet.</p>
                      ) : (
                        <div className="divide-y divide-zinc-200 dark:divide-zinc-800 border border-zinc-200 dark:border-zinc-800 rounded-lg">
                          {profileData.documents.map((doc: any) => (
                            <div key={doc.id} className="p-3 flex items-center justify-between text-xs">
                              <div>
                                <p className="font-bold uppercase text-zinc-900 dark:text-white">{doc.documentType.replace(/_/g, ' ')}</p>
                                <p className="font-mono text-zinc-500">{doc.documentNumber}</p>
                              </div>
                              <span className="font-semibold uppercase text-emerald-600 dark:text-emerald-400">
                                {doc.status}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {profileTab === 'orders' && (
                    <div className="space-y-2 text-xs">
                      {(profileData.orders || []).length === 0 ? (
                        <p className="text-zinc-500">No orders recorded for this partner yet.</p>
                      ) : (
                        profileData.orders.map((o: any) => (
                          <div key={o.id} className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
                            <div>
                              <span className="font-mono font-bold text-zinc-900 dark:text-white">{o.orderNumber}</span>
                              <span className="text-zinc-500 ml-2">{o.customerName} · {o.deliveryArea}</span>
                            </div>
                            <div className="font-mono font-semibold">
                              ৳{o.totalAmount} · <span className="uppercase">{o.status}</span>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {profileTab === 'earnings' && (
                    <pre className="p-4 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-xs font-mono overflow-x-auto">
                      {JSON.stringify(profileData.earnings, null, 2)}
                    </pre>
                  )}

                  {profileTab === 'vouchers' && (
                    <div className="space-y-2 text-xs">
                      {(profileData.vouchers || []).length === 0 ? (
                        <p className="text-zinc-500">No payment vouchers generated for this partner yet.</p>
                      ) : (
                        profileData.vouchers.map((v: any) => (
                          <div key={v.id} className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
                            <div>
                              <span className="font-mono font-bold text-zinc-900 dark:text-white">{v.voucherNumber}</span>
                              <span className="text-zinc-500 ml-2">{v.periodLabel} · Ref {v.paymentReference}</span>
                            </div>
                            <div className="font-mono font-bold">
                              ৳{Number(v.netPayableAmount).toFixed(2)} · <span className="uppercase">{v.status}</span>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {profileTab === 'performance' && (
                    <pre className="p-4 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-xs font-mono overflow-x-auto">
                      {JSON.stringify(profileData.performance, null, 2)}
                    </pre>
                  )}

                  {profileTab === 'reviews' && (
                    <div className="space-y-2 text-xs">
                      {(profileData.reviewsAndComplaints?.reviews || []).length === 0 &&
                      (profileData.reviewsAndComplaints?.complaints || []).length === 0 ? (
                        <p className="text-zinc-500">No verified reviews or complaints for this partner yet.</p>
                      ) : (
                        <>
                          {(profileData.reviewsAndComplaints?.reviews || []).map((r: any) => (
                            <div key={r.id} className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800">
                              <div className="font-bold">{r.reviewerName} · {r.rating}★</div>
                              <p className="text-zinc-600 dark:text-zinc-400 mt-1">{r.comment}</p>
                            </div>
                          ))}
                        </>
                      )}
                    </div>
                  )}

                  {profileTab === 'activity' && (
                    <div className="space-y-2 text-xs">
                      {(profileData.activityHistory || []).length === 0 ? (
                        <p className="text-zinc-500">No activity logs recorded yet.</p>
                      ) : (
                        profileData.activityHistory.map((a: any, idx: number) => (
                          <div key={a.id || idx} className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
                            <span className="font-semibold text-zinc-900 dark:text-white">
                              {a.action || a.status}
                            </span>
                            <span className="font-mono text-zinc-500">
                              {a.createdAt ? new Date(a.createdAt).toLocaleString() : ''}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </>
              )
            )}
          </div>
        </div>
      )}

      {/* ADD VENDOR / BUSINESS PARTNER MODAL */}
      {showAddVendor && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateVendor}
            className="w-full max-w-xl rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 pb-3">
              <h3 className="text-base font-bold text-zinc-900 dark:text-white flex items-center gap-2">
                <Building2 className="w-4 h-4 text-rose-600" /> Onboard Mart Vendor / Business Partner
              </h3>
              <button type="button" onClick={() => setShowAddVendor(false)}>
                <X className="w-4 h-4 text-zinc-500" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <select value={vendorForm.categorySlug} onChange={(e) => setVendorForm({ ...vendorForm, categorySlug: e.target.value })} className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                {categories
                  .filter((c) => c.slug !== 'restaurant' && c.slug !== 'rider' && c.isEnabled)
                  .map((c) => (
                    <option key={c.slug} value={c.slug}>{c.name}</option>
                  ))}
              </select>
              <input required placeholder="Store / Business Name *" value={vendorForm.storeName} onChange={(e) => setVendorForm({ ...vendorForm, storeName: e.target.value })} className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800" />
              <input required placeholder="Owner Name *" value={vendorForm.ownerName} onChange={(e) => setVendorForm({ ...vendorForm, ownerName: e.target.value })} className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800" />
              <input required placeholder="Contact Phone *" value={vendorForm.phone} onChange={(e) => setVendorForm({ ...vendorForm, phone: e.target.value })} className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800" />
              <input type="email" placeholder="Email Address" value={vendorForm.email} onChange={(e) => setVendorForm({ ...vendorForm, email: e.target.value })} className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800" />
              <input placeholder="Area / Zone" value={vendorForm.area} onChange={(e) => setVendorForm({ ...vendorForm, area: e.target.value })} className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800" />
              <input required placeholder="Full Store Address *" value={vendorForm.address} onChange={(e) => setVendorForm({ ...vendorForm, address: e.target.value })} className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 sm:col-span-2" />
              <input type="number" step="0.5" placeholder="Commission %" value={vendorForm.commissionPercent} onChange={(e) => setVendorForm({ ...vendorForm, commissionPercent: e.target.value })} className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 font-mono" />
              <input placeholder="Payout Account / MFS Number" value={vendorForm.payoutAccountNumber} onChange={(e) => setVendorForm({ ...vendorForm, payoutAccountNumber: e.target.value })} className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowAddVendor(false)} className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-semibold">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" /> Save Partner
              </button>
            </div>
          </form>
        </div>
      )}

      {/* NEW APPLICATION MODAL */}
      {showAddApp && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateApplication}
            className="w-full max-w-lg rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 pb-3">
              <h3 className="text-base font-bold text-zinc-900 dark:text-white flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-rose-600" /> Submit Partner Application
              </h3>
              <button type="button" onClick={() => setShowAddApp(false)}>
                <X className="w-4 h-4 text-zinc-500" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <select value={appForm.partnerType} onChange={(e) => setAppForm({ ...appForm, partnerType: e.target.value })} className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                {categories.filter((c) => c.isEnabled).map((c) => (
                  <option key={c.slug} value={c.slug}>{c.name}</option>
                ))}
              </select>
              <input required placeholder="Applicant Full Name *" value={appForm.applicantName} onChange={(e) => setAppForm({ ...appForm, applicantName: e.target.value })} className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800" />
              <input placeholder="Business / Store Name" value={appForm.businessName} onChange={(e) => setAppForm({ ...appForm, businessName: e.target.value })} className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800" />
              <input required placeholder="Mobile Phone *" value={appForm.phone} onChange={(e) => setAppForm({ ...appForm, phone: e.target.value })} className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800" />
              <input type="email" placeholder="Email Address" value={appForm.email} onChange={(e) => setAppForm({ ...appForm, email: e.target.value })} className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800" />
              <input placeholder="Delivery Zone / Area" value={appForm.zoneName} onChange={(e) => setAppForm({ ...appForm, zoneName: e.target.value })} className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800" />
              <input required placeholder="Business / Residential Address *" value={appForm.address} onChange={(e) => setAppForm({ ...appForm, address: e.target.value })} className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 sm:col-span-2" />
              <input placeholder="Trade License / NID Document Number" value={appForm.docNumber} onChange={(e) => setAppForm({ ...appForm, docNumber: e.target.value })} className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 sm:col-span-2" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowAddApp(false)} className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-semibold">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700">
                Submit for Review
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
