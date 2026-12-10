import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bike,
  CalendarCheck,
  CheckCircle2,
  DollarSign,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { adminApiFetch } from '../../lib/api';
import { DeliveryZone, RiderFullRecord } from '../../types';
import { DeliveryMap, MapMarkerPoint } from '../shared/DeliveryMap';

interface AdminRiderPartnerModuleProps {
  initialSection?: 'all' | 'earnings' | 'performance' | 'operations';
  onOpenVoucherForRider?: (riderId: number) => void;
  onRefreshParent: () => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export const AdminRiderPartnerModule: React.FC<AdminRiderPartnerModuleProps> = ({
  initialSection = 'all',
  onOpenVoucherForRider,
  onRefreshParent,
  onNotice,
  onError,
}) => {
  const [section, setSection] = useState<'all' | 'earnings' | 'performance' | 'operations'>(initialSection);
  const [riders, setRiders] = useState<RiderFullRecord[]>([]);
  const [zones, setZones] = useState<DeliveryZone[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedRiderId, setSelectedRiderId] = useState<number | null>(null);

  // Registration modal
  const [showRegister, setShowRegister] = useState(false);
  const [regForm, setRegForm] = useState({
    fullName: '',
    phone: '',
    email: '',
    nationalId: '',
    address: '',
    emergencyContact: '',
    assignedZoneId: '',
    vehicleType: 'Motorbike',
    vehicleNumber: '',
    bankName: '',
    mfsProvider: 'bKash',
    payoutAccountNumber: '',
    approvalStatus: 'approved',
    maxActiveOrders: '2',
  });

  // Add earning / bonus / tip / adjustment / penalty modal
  const [earningModalRider, setEarningModalRider] = useState<RiderFullRecord | null>(null);
  const [earnForm, setEarnForm] = useState({
    basePay: '0',
    distanceBonus: '0',
    incentive: '0',
    bonusAmount: '0',
    tipAmount: '0',
    adjustmentAmount: '0',
    penaltyAmount: '0',
    note: '',
  });

  // Attendance form
  const [attDate, setAttDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [attShift, setAttShift] = useState('Day Shift (10:00 AM - 8:00 PM)');
  const [attStatus, setAttStatus] = useState('present');

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApiFetch<{ riders: RiderFullRecord[]; zones: DeliveryZone[] }>(
        '/api/admin/riders/full'
      );
      setRiders(res.riders || []);
      setZones(res.zones || []);
      if (!selectedRiderId && res.riders?.length > 0) {
        setSelectedRiderId(res.riders[0].id);
      }
    } catch (err: any) {
      onError(err?.message || 'Unable to load rider management data.');
    } finally {
      setLoading(false);
    }
  }, [onError, selectedRiderId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filteredRiders = useMemo(() => {
    return riders.filter((r) => {
      if (statusFilter !== 'all' && r.approvalStatus !== statusFilter && r.status !== statusFilter) {
        return false;
      }
      if (search.trim()) {
        const q = search.toLowerCase();
        const hay = `${r.fullName} ${r.riderCode || ''} ${r.phone} ${r.email || ''} ${r.vehicleNumber} ${r.zoneName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [riders, search, statusFilter]);

  const selectedRider = useMemo(
    () => riders.find((r) => r.id === selectedRiderId) ?? filteredRiders[0] ?? null,
    [riders, filteredRiders, selectedRiderId]
  );

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await adminApiFetch('/api/admin/riders/register', {
        method: 'POST',
        body: JSON.stringify({
          ...regForm,
          assignedZoneId: regForm.assignedZoneId ? Number(regForm.assignedZoneId) : null,
          maxActiveOrders: Number(regForm.maxActiveOrders || 2),
        }),
      });
      onNotice(`Rider ${regForm.fullName} registered successfully.`);
      setShowRegister(false);
      setRegForm({
        fullName: '',
        phone: '',
        email: '',
        nationalId: '',
        address: '',
        emergencyContact: '',
        assignedZoneId: '',
        vehicleType: 'Motorbike',
        vehicleNumber: '',
        bankName: '',
        mfsProvider: 'bKash',
        payoutAccountNumber: '',
        approvalStatus: 'approved',
        maxActiveOrders: '2',
      });
      await Promise.all([loadData(), onRefreshParent()]);
    } catch (err: any) {
      onError(err?.message || 'Unable to register rider.');
    }
  };

  const handleQuickPatch = async (riderId: number, patch: Record<string, unknown>, label: string) => {
    try {
      await adminApiFetch(`/api/admin/riders/${riderId}/full`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      onNotice(label);
      await Promise.all([loadData(), onRefreshParent()]);
    } catch (err: any) {
      onError(err?.message || 'Unable to update rider.');
    }
  };

  const handleRecordEarning = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!earningModalRider) return;
    try {
      await adminApiFetch(`/api/admin/riders/${earningModalRider.id}/earnings`, {
        method: 'POST',
        body: JSON.stringify({
          basePay: Number(earnForm.basePay || 0),
          distanceBonus: Number(earnForm.distanceBonus || 0),
          incentive: Number(earnForm.incentive || 0),
          bonusAmount: Number(earnForm.bonusAmount || 0),
          tipAmount: Number(earnForm.tipAmount || 0),
          adjustmentAmount: Number(earnForm.adjustmentAmount || 0),
          penaltyAmount: Number(earnForm.penaltyAmount || 0),
          earningStatus: 'approved',
          note: earnForm.note.trim() || 'Admin verified earning adjustment',
        }),
      });
      onNotice(`Recorded earning entry for ${earningModalRider.fullName}.`);
      setEarningModalRider(null);
      setEarnForm({
        basePay: '0',
        distanceBonus: '0',
        incentive: '0',
        bonusAmount: '0',
        tipAmount: '0',
        adjustmentAmount: '0',
        penaltyAmount: '0',
        note: '',
      });
      await loadData();
    } catch (err: any) {
      onError(err?.message || 'Unable to save rider earning.');
    }
  };

  const handleLogAttendance = async (riderId: number) => {
    try {
      await adminApiFetch(`/api/admin/riders/${riderId}/attendance`, {
        method: 'POST',
        body: JSON.stringify({ shiftDate: attDate, shiftName: attShift, status: attStatus }),
      });
      onNotice('Rider shift attendance recorded.');
      await loadData();
    } catch (err: any) {
      onError(err?.message || 'Unable to record attendance.');
    }
  };

  const totals = useMemo(() => {
    return riders.reduce(
      (acc, r) => ({
        today: acc.today + (r.earningsSummary?.todayEarnings || 0),
        weekly: acc.weekly + (r.earningsSummary?.weeklyEarnings || 0),
        monthly: acc.monthly + (r.earningsSummary?.monthlyEarnings || 0),
        lifetime: acc.lifetime + (r.earningsSummary?.lifetimeNet || 0),
        pending: acc.pending + (r.earningsSummary?.pendingEarnings || 0),
        paid: acc.paid + (r.earningsSummary?.paidEarnings || 0),
        online: acc.online + (r.status !== 'offline' ? 1 : 0),
      }),
      { today: 0, weekly: 0, monthly: 0, lifetime: 0, pending: 0, paid: 0, online: 0 }
    );
  }, [riders]);

  const liveRiderMarkers: MapMarkerPoint[] = useMemo(
    () =>
      riders
        .filter((r) => r.currentLat !== 0 || r.currentLng !== 0)
        .map((r) => ({
          id: `rider-${r.id}`,
          lat: r.currentLat,
          lng: r.currentLng,
          label: r.fullName,
          sublabel: `${r.status} · ${r.vehicleType}`,
          kind: 'rider',
        })),
    [riders]
  );

  return (
    <div className="space-y-5">
      {/* Top KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        {[
          { label: 'Total Riders', value: String(riders.length), sub: `${totals.online} online now` },
          { label: "Today's Earnings", value: `৳${totals.today.toFixed(2)}`, sub: 'Verified deliveries' },
          { label: 'Weekly Earnings', value: `৳${totals.weekly.toFixed(2)}`, sub: 'Rolling 7 days' },
          { label: 'Monthly Earnings', value: `৳${totals.monthly.toFixed(2)}`, sub: 'Rolling 30 days' },
          { label: 'Pending / Approved', value: `৳${totals.pending.toFixed(2)}`, sub: 'Awaiting voucher payout' },
          { label: 'Total Paid Out', value: `৳${totals.paid.toFixed(2)}`, sub: 'Settled via vouchers' },
        ].map((k) => (
          <div
            key={k.label}
            className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
          >
            <p className="text-[11px] font-medium text-zinc-500">{k.label}</p>
            <p className="text-lg font-extrabold font-mono tabular-nums text-zinc-900 dark:text-white mt-1">
              {k.value}
            </p>
            <p className="text-[11px] text-zinc-400 mt-0.5">{k.sub}</p>
          </div>
        ))}
      </div>

      {/* Sub-Navigation & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 border border-zinc-200 dark:border-zinc-800 rounded-xl p-1 bg-white dark:bg-zinc-950">
          {[
            { key: 'all', label: 'Rider Profiles & Directory' },
            { key: 'earnings', label: 'Income & Earnings Ledger' },
            { key: 'performance', label: 'Performance & Scores' },
            { key: 'operations', label: 'Shifts, Attendance & Map' },
          ].map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setSection(t.key as any)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                section === t.key
                  ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search rider name, ID, phone..."
              className="h-9 pl-8 pr-3 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs w-56 text-zinc-900 dark:text-zinc-100"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-9 px-3 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-900 dark:text-zinc-100"
          >
            <option value="all">All Statuses</option>
            <option value="approved">Approved</option>
            <option value="pending">Pending</option>
            <option value="suspended">Suspended</option>
            <option value="available">Online / Available</option>
            <option value="offline">Offline</option>
          </select>
          <button
            type="button"
            onClick={() => setShowRegister(true)}
            className="h-9 px-3.5 rounded-lg bg-rose-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-rose-700"
          >
            <UserPlus className="w-3.5 h-3.5" /> Register Rider
          </button>
          <button
            type="button"
            onClick={loadData}
            className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {loading ? (
        <div className="p-10 text-center text-xs text-zinc-500">Loading verified rider records...</div>
      ) : filteredRiders.length === 0 ? (
        <div className="p-12 rounded-xl border border-dashed border-zinc-300 dark:border-zinc-700 text-center bg-white dark:bg-zinc-950">
          <Bike className="w-8 h-8 text-zinc-400 mx-auto mb-2" />
          <p className="text-sm font-semibold text-zinc-900 dark:text-white">No Rider Partners Registered</p>
          <p className="text-xs text-zinc-500 mt-1">
            Register verified delivery riders here or approve rider partner applications under Partner Management.
          </p>
          <button
            type="button"
            onClick={() => setShowRegister(true)}
            className="mt-4 px-4 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700"
          >
            Register First Rider
          </button>
        </div>
      ) : section === 'operations' ? (
        /* SHIFTS, ATTENDANCE & LIVE MAP */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-zinc-900 dark:text-white flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-rose-600" /> Live Rider GPS Locations ({liveRiderMarkers.length} active)
              </h3>
              <span className="text-[11px] text-zinc-500">Only verified device GPS coordinates shown</span>
            </div>
            {liveRiderMarkers.length === 0 ? (
              <div className="h-64 rounded-lg border border-dashed border-zinc-300 dark:border-zinc-700 flex items-center justify-center text-xs text-zinc-500">
                No riders have broadcasted live device GPS coordinates yet.
              </div>
            ) : (
              <DeliveryMap
                center={{ lat: liveRiderMarkers[0].lat, lng: liveRiderMarkers[0].lng }}
                markers={liveRiderMarkers}
                heightClass="h-72"
              />
            )}
          </div>

          <div className="lg:col-span-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-4 space-y-4">
            <h3 className="text-sm font-bold text-zinc-900 dark:text-white flex items-center gap-1.5">
              <CalendarCheck className="w-4 h-4 text-rose-600" /> Attendance & Shift Scheduling
            </h3>
            <div className="space-y-2.5 text-xs">
              <select
                value={selectedRider?.id ?? ''}
                onChange={(e) => setSelectedRiderId(Number(e.target.value))}
                className="w-full h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                {riders.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.fullName} ({r.riderCode || `#${r.id}`}) — {r.shiftStatus || 'off_shift'}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="date"
                  value={attDate}
                  onChange={(e) => setAttDate(e.target.value)}
                  className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
                <select
                  value={attStatus}
                  onChange={(e) => setAttStatus(e.target.value)}
                  className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                >
                  <option value="present">Present</option>
                  <option value="scheduled">Scheduled</option>
                  <option value="late">Late</option>
                  <option value="absent">Absent</option>
                  <option value="on_leave">On Leave</option>
                </select>
              </div>
              <input
                value={attShift}
                onChange={(e) => setAttShift(e.target.value)}
                placeholder="Shift label"
                className="w-full h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
              {selectedRider && (
                <button
                  type="button"
                  onClick={() => handleLogAttendance(selectedRider.id)}
                  className="w-full h-9 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 font-semibold"
                >
                  Record Attendance for {selectedRider.fullName}
                </button>
              )}
            </div>

            {selectedRider && (
              <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 space-y-1.5">
                <p className="text-[11px] font-semibold text-zinc-500 uppercase">Recent Shift Records</p>
                {selectedRider.recentAttendance.length === 0 ? (
                  <p className="text-xs text-zinc-400">No attendance logged for this rider yet.</p>
                ) : (
                  selectedRider.recentAttendance.map((a) => (
                    <div key={a.id} className="flex items-center justify-between text-xs py-1.5 border-b border-zinc-100 dark:border-zinc-900">
                      <span>
                        <strong className="font-mono">{a.shiftDate}</strong> · {a.shiftName}
                      </span>
                      <span className="uppercase font-semibold text-zinc-700 dark:text-zinc-300">{a.status}</span>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* MAIN TABLE + RIDER DETAIL DRAWER */
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          <div className="xl:col-span-8 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Rider Profile</th>
                    <th className="py-3 px-4 font-semibold">Zone & Vehicle</th>
                    {section === 'earnings' ? (
                      <>
                        <th className="py-3 px-4 font-semibold">Today / Week / Month</th>
                        <th className="py-3 px-4 font-semibold">Lifetime Net</th>
                        <th className="py-3 px-4 font-semibold">Unvouchered</th>
                      </>
                    ) : section === 'performance' ? (
                      <>
                        <th className="py-3 px-4 font-semibold">Score & Rating</th>
                        <th className="py-3 px-4 font-semibold">On-Time / Accept</th>
                        <th className="py-3 px-4 font-semibold">Deliveries</th>
                      </>
                    ) : (
                      <>
                        <th className="py-3 px-4 font-semibold">Status & Verification</th>
                        <th className="py-3 px-4 font-semibold">Active / Done</th>
                      </>
                    )}
                    <th className="py-3 px-4 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                  {filteredRiders.map((r) => (
                    <tr
                      key={r.id}
                      onClick={() => setSelectedRiderId(r.id)}
                      className={`cursor-pointer transition-colors ${
                        selectedRider?.id === r.id
                          ? 'bg-rose-50/40 dark:bg-rose-950/15'
                          : 'hover:bg-zinc-50 dark:hover:bg-zinc-900/50'
                      }`}
                    >
                      <td className="py-3 px-4">
                        <div className="font-bold text-zinc-900 dark:text-zinc-100">{r.fullName}</div>
                        <div className="text-[11px] text-zinc-500 font-mono">
                          {r.riderCode || `RDR-${r.id}`} · {r.phone}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-zinc-800 dark:text-zinc-200">{r.zoneName || 'Unassigned'}</div>
                        <div className="text-[11px] text-zinc-500">
                          {r.vehicleType} {r.vehicleNumber ? `(${r.vehicleNumber})` : ''}
                        </div>
                      </td>
                      {section === 'earnings' ? (
                        <>
                          <td className="py-3 px-4 font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                            ৳{r.earningsSummary.todayEarnings.toFixed(0)} / ৳{r.earningsSummary.weeklyEarnings.toFixed(0)} / ৳{r.earningsSummary.monthlyEarnings.toFixed(0)}
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums font-bold text-zinc-900 dark:text-white">
                            ৳{r.earningsSummary.lifetimeNet.toFixed(2)}
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">
                            ৳{r.earningsSummary.unvoucheredPayable.toFixed(2)}
                          </td>
                        </>
                      ) : section === 'performance' ? (
                        <>
                          <td className="py-3 px-4 font-mono tabular-nums">
                            <span className="font-bold text-zinc-900 dark:text-white">{r.performanceScore ?? 0}/100</span> · {r.rating}★
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums text-zinc-600 dark:text-zinc-400">
                            {r.onTimeRate ?? 0}% / {r.acceptanceRate ?? 0}%
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums font-semibold">
                            {r.completedDeliveriesReal}
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="py-3 px-4">
                            <div className="font-semibold uppercase text-zinc-900 dark:text-zinc-100">
                              {r.approvalStatus} · {r.status}
                            </div>
                            <div className="text-[11px] text-zinc-500">
                              {r.isVerified ? 'Verified Partner' : 'Verification Pending'}
                            </div>
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums">
                            {r.activeOrderCount} active · {r.completedDeliveriesReal} done
                          </td>
                        </>
                      )}
                      <td className="py-3 px-4 text-right space-x-1.5" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => setEarningModalRider(r)}
                          className="px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700 font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-800"
                        >
                          + Earning/Adj
                        </button>
                        {onOpenVoucherForRider && (
                          <button
                            type="button"
                            onClick={() => onOpenVoucherForRider(r.id)}
                            className="px-2.5 py-1 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 font-semibold"
                          >
                            Voucher
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* RIGHT DETAIL INSPECTOR */}
          {selectedRider && (
            <div className="xl:col-span-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5 space-y-4 h-fit">
              <div className="pb-3 border-b border-zinc-200 dark:border-zinc-800 flex items-start justify-between gap-2">
                <div>
                  <p className="font-mono text-[11px] text-zinc-500">{selectedRider.riderCode || `RDR-${selectedRider.id}`}</p>
                  <h3 className="text-base font-extrabold text-zinc-900 dark:text-white">{selectedRider.fullName}</h3>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    {selectedRider.phone} {selectedRider.email ? `· ${selectedRider.email}` : ''}
                  </p>
                </div>
                <span className="text-[11px] font-bold uppercase text-rose-600 dark:text-rose-400">
                  {selectedRider.approvalStatus}
                </span>
              </div>

              {/* Approval & Online Controls */}
              <div className="flex flex-wrap gap-2 text-xs">
                {selectedRider.approvalStatus !== 'approved' && (
                  <button
                    type="button"
                    onClick={() =>
                      handleQuickPatch(selectedRider.id, { approvalStatus: 'approved', isVerified: true, isActive: true }, `${selectedRider.fullName} approved & verified.`)
                    }
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold inline-flex items-center gap-1"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" /> Approve & Verify
                  </button>
                )}
                {selectedRider.approvalStatus !== 'suspended' ? (
                  <button
                    type="button"
                    onClick={() =>
                      handleQuickPatch(selectedRider.id, { approvalStatus: 'suspended', isActive: false, status: 'offline' }, `${selectedRider.fullName} suspended.`)
                    }
                    className="px-3 py-1.5 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-semibold"
                  >
                    Suspend
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      handleQuickPatch(selectedRider.id, { approvalStatus: 'approved', isActive: true }, `${selectedRider.fullName} reactivated.`)
                    }
                    className="px-3 py-1.5 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 font-semibold"
                  >
                    Reactivate
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    handleQuickPatch(
                      selectedRider.id,
                      { status: selectedRider.status === 'offline' ? 'available' : 'offline' },
                      `Rider set to ${selectedRider.status === 'offline' ? 'available' : 'offline'}.`
                    )
                  }
                  className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 font-semibold"
                >
                  Set {selectedRider.status === 'offline' ? 'Online' : 'Offline'}
                </button>
              </div>

              {/* Profile Fields */}
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800">
                  <span className="text-[11px] text-zinc-500">National ID</span>
                  <p className="font-mono font-semibold text-zinc-900 dark:text-zinc-100 mt-0.5">
                    {selectedRider.nationalId || 'Not submitted'}
                  </p>
                </div>
                <div className="p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800">
                  <span className="text-[11px] text-zinc-500">Emergency Contact</span>
                  <p className="font-semibold text-zinc-900 dark:text-zinc-100 mt-0.5">
                    {selectedRider.emergencyContact || 'Not submitted'}
                  </p>
                </div>
                <div className="p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 col-span-2">
                  <span className="text-[11px] text-zinc-500">Payout Account</span>
                  <p className="font-semibold text-zinc-900 dark:text-zinc-100 mt-0.5">
                    {[selectedRider.mfsProvider || selectedRider.bankName, selectedRider.payoutAccountNumber]
                      .filter(Boolean)
                      .join(' · ') || 'Not configured'}
                  </p>
                </div>
              </div>

              {/* Complete 14-Field Formula Breakdown */}
              <div className="p-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 space-y-1.5 text-xs">
                <p className="font-bold text-zinc-900 dark:text-white flex items-center gap-1.5">
                  <DollarSign className="w-3.5 h-3.5 text-emerald-600" /> Complete Rider Earnings Breakdown
                </p>
                <p className="text-[10px] text-zinc-500 leading-relaxed pb-1 border-b border-zinc-100 dark:border-zinc-900">
                  Net Rider Earnings = Base + Distance + Incentives + Bonuses + Tips + Adjustments − Penalties. Treated as rider payout liability, NOT Food Express platform profit.
                </p>
                <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                  <span>Total Completed Deliveries</span>
                  <span className="font-mono tabular-nums font-semibold text-zinc-900 dark:text-white">
                    {selectedRider.completedDeliveriesReal}
                  </span>
                </div>
                <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                  <span>Gross Delivery Earnings</span>
                  <span className="font-mono tabular-nums">
                    ৳{(selectedRider.earningsSummary.baseDeliveryPayments + selectedRider.earningsSummary.distancePayments + selectedRider.earningsSummary.incentives + selectedRider.earningsSummary.bonuses + selectedRider.earningsSummary.tips).toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                  <span>Base Delivery Fees</span>
                  <span className="font-mono tabular-nums">৳{selectedRider.earningsSummary.baseDeliveryPayments.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                  <span>Distance-Based Earnings</span>
                  <span className="font-mono tabular-nums">৳{selectedRider.earningsSummary.distancePayments.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                  <span>Incentives</span>
                  <span className="font-mono tabular-nums">৳{selectedRider.earningsSummary.incentives.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                  <span>Bonuses</span>
                  <span className="font-mono tabular-nums">৳{selectedRider.earningsSummary.bonuses.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                  <span>Tips</span>
                  <span className="font-mono tabular-nums">৳{selectedRider.earningsSummary.tips.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                  <span>Other Adjustments (+ / −)</span>
                  <span className="font-mono tabular-nums">
                    {selectedRider.earningsSummary.adjustments >= 0 ? '+' : ''}৳{selectedRider.earningsSummary.adjustments.toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between text-rose-600 dark:text-rose-400">
                  <span>Penalties</span>
                  <span className="font-mono tabular-nums">
                    -৳{selectedRider.earningsSummary.penalties.toFixed(2)}
                  </span>
                </div>
                <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 flex justify-between font-bold text-zinc-900 dark:text-white">
                  <span>Net Rider Earnings (Lifetime)</span>
                  <span className="font-mono tabular-nums">৳{selectedRider.earningsSummary.lifetimeNet.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-[11px] text-zinc-600 dark:text-zinc-400">
                  <span>Pending Payments</span>
                  <span className="font-mono tabular-nums">৳{selectedRider.earningsSummary.pendingEarnings.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-[11px] text-zinc-600 dark:text-zinc-400">
                  <span>Approved Payments</span>
                  <span className="font-mono tabular-nums">৳{selectedRider.earningsSummary.approvedEarnings.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-[11px] text-zinc-600 dark:text-zinc-400">
                  <span>Already Paid Amount</span>
                  <span className="font-mono tabular-nums">৳{selectedRider.earningsSummary.paidEarnings.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">
                  <span>Outstanding Payable Amount</span>
                  <span className="font-mono tabular-nums">
                    ৳{Math.max(0, selectedRider.earningsSummary.lifetimeNet - selectedRider.earningsSummary.paidEarnings).toFixed(2)}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* REGISTER RIDER MODAL */}
      {showRegister && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleRegister}
            className="w-full max-w-2xl rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 space-y-4 my-8"
          >
            <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 pb-3">
              <h3 className="text-base font-bold text-zinc-900 dark:text-white">Register Delivery Rider Partner</h3>
              <button type="button" onClick={() => setShowRegister(false)}>
                <X className="w-4 h-4 text-zinc-500" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <input required placeholder="Full Name *" value={regForm.fullName} onChange={(e) => setRegForm({ ...regForm, fullName: e.target.value })} className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800" />
              <input required placeholder="Mobile Number *" value={regForm.phone} onChange={(e) => setRegForm({ ...regForm, phone: e.target.value })} className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800" />
              <input type="email" placeholder="Email Address" value={regForm.email} onChange={(e) => setRegForm({ ...regForm, email: e.target.value })} className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800" />
              <input placeholder="National ID (NID)" value={regForm.nationalId} onChange={(e) => setRegForm({ ...regForm, nationalId: e.target.value })} className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800" />
              <input placeholder="Residential Address" value={regForm.address} onChange={(e) => setRegForm({ ...regForm, address: e.target.value })} className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800" />
              <input placeholder="Emergency Contact (Name & Phone)" value={regForm.emergencyContact} onChange={(e) => setRegForm({ ...regForm, emergencyContact: e.target.value })} className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800" />
              <select value={regForm.assignedZoneId} onChange={(e) => setRegForm({ ...regForm, assignedZoneId: e.target.value })} className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                <option value="">Assigned Delivery Zone (Optional)</option>
                {zones.map((z) => (
                  <option key={z.id} value={z.id}>{z.name} ({z.city})</option>
                ))}
              </select>
              <select value={regForm.vehicleType} onChange={(e) => setRegForm({ ...regForm, vehicleType: e.target.value })} className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                <option value="Motorbike">Motorbike</option>
                <option value="Bicycle">Bicycle</option>
                <option value="E-Bike">E-Bike</option>
                <option value="Scooter">Scooter</option>
              </select>
              <input placeholder="Vehicle Registration Number" value={regForm.vehicleNumber} onChange={(e) => setRegForm({ ...regForm, vehicleNumber: e.target.value })} className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800" />
              <select value={regForm.mfsProvider} onChange={(e) => setRegForm({ ...regForm, mfsProvider: e.target.value })} className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                <option value="bKash">bKash</option>
                <option value="Nagad">Nagad</option>
                <option value="Bank Transfer">Bank Transfer</option>
                <option value="Cash">Cash</option>
              </select>
              <input placeholder="Payout Account / MFS Number" value={regForm.payoutAccountNumber} onChange={(e) => setRegForm({ ...regForm, payoutAccountNumber: e.target.value })} className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800" />
              <select value={regForm.approvalStatus} onChange={(e) => setRegForm({ ...regForm, approvalStatus: e.target.value })} className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                <option value="approved">Approved & Active</option>
                <option value="pending">Pending Verification</option>
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowRegister(false)} className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-semibold">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 inline-flex items-center gap-1.5">
                <Plus className="w-3.5 h-3.5" /> Save Rider Partner
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ADD EARNING / ADJUSTMENT / PENALTY MODAL */}
      {earningModalRider && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleRecordEarning}
            className="w-full max-w-lg rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-zinc-900 dark:text-white">
                  Record Verified Earning / Adjustment
                </h3>
                <p className="text-xs text-zinc-500">{earningModalRider.fullName} ({earningModalRider.riderCode || `#${earningModalRider.id}`})</p>
              </div>
              <button type="button" onClick={() => setEarningModalRider(null)}>
                <X className="w-4 h-4 text-zinc-500" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-zinc-500">Base Delivery Pay (৳)</span>
                <input type="number" step="0.01" min="0" value={earnForm.basePay} onChange={(e) => setEarnForm({ ...earnForm, basePay: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 font-mono" />
              </label>
              <label className="space-y-1">
                <span className="text-zinc-500">Distance Pay (৳)</span>
                <input type="number" step="0.01" min="0" value={earnForm.distanceBonus} onChange={(e) => setEarnForm({ ...earnForm, distanceBonus: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 font-mono" />
              </label>
              <label className="space-y-1">
                <span className="text-zinc-500">Incentive (৳)</span>
                <input type="number" step="0.01" min="0" value={earnForm.incentive} onChange={(e) => setEarnForm({ ...earnForm, incentive: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 font-mono" />
              </label>
              <label className="space-y-1">
                <span className="text-zinc-500">Bonus (৳)</span>
                <input type="number" step="0.01" min="0" value={earnForm.bonusAmount} onChange={(e) => setEarnForm({ ...earnForm, bonusAmount: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 font-mono" />
              </label>
              <label className="space-y-1">
                <span className="text-zinc-500">Tips Received (৳)</span>
                <input type="number" step="0.01" min="0" value={earnForm.tipAmount} onChange={(e) => setEarnForm({ ...earnForm, tipAmount: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 font-mono" />
              </label>
              <label className="space-y-1">
                <span className="text-zinc-500">Adjustment (+/- ৳)</span>
                <input type="number" step="0.01" value={earnForm.adjustmentAmount} onChange={(e) => setEarnForm({ ...earnForm, adjustmentAmount: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 font-mono" />
              </label>
              <label className="space-y-1 col-span-2">
                <span className="text-rose-600 dark:text-rose-400">Penalty Deduction (৳)</span>
                <input type="number" step="0.01" min="0" value={earnForm.penaltyAmount} onChange={(e) => setEarnForm({ ...earnForm, penaltyAmount: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 font-mono" />
              </label>
              <label className="space-y-1 col-span-2">
                <span className="text-zinc-500">Audited Note / Reference</span>
                <input required placeholder="e.g., Peak rain incentive or verified late penalty" value={earnForm.note} onChange={(e) => setEarnForm({ ...earnForm, note: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800" />
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEarningModalRider(null)} className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-semibold">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" /> Record Verified Entry
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
