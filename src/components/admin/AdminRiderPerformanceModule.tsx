import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Clock,
  MessageSquare,
  RefreshCw,
  Star,
  TrendingUp,
  X,
} from 'lucide-react';
import { adminApiFetch } from '../../lib/api';

interface RiderPerfRow {
  riderId: number;
  riderCode: string;
  fullName: string;
  phone: string;
  vehicleType: string;
  approvalStatus: string;
  status: string;
  ridingScore: number;
  totalOrders: number;
  completedDeliveries: number;
  failedDeliveries: number;
  completionRate: number;
  onTimeRate: number;
  avgDeliveryMins: number;
  acceptanceRate: number;
  rejectionRate: number;
  rating: number;
  reviewCount: number;
  complaintCount: number;
  netEarnings: number;
  reviews: {
    id: number;
    orderId: number | null;
    orderNumber: string | null;
    rating: number;
    comment: string;
    createdAt: string;
  }[];
  complaints: {
    id: number;
    ticketNumber: string;
    orderId: number | null;
    subject: string;
    status: string;
    priority: string;
    createdAt: string;
  }[];
  recentDeliveries: {
    id: number;
    orderNumber: string;
    status: string;
    roadDistanceKm: number;
    riderCostAmount: number;
    createdAt: string;
    updatedAt: string;
  }[];
}

interface RiderPerfResponse {
  period: string;
  summary: {
    riderCount: number;
    avgRidingScore: number;
    totalCompleted: number;
    totalFailed: number;
    totalReviews: number;
    totalComplaints: number;
  };
  rankings: RiderPerfRow[];
}

interface AdminRiderPerformanceModuleProps {
  onError: (msg: string) => void;
}

export const AdminRiderPerformanceModule: React.FC<AdminRiderPerformanceModuleProps> = ({
  onError,
}) => {
  const [period, setPeriod] = useState<'all' | 'daily' | 'weekly' | 'monthly'>('all');
  const [loading, setLoading] = useState(true);
  const [report, setReport] = useState<RiderPerfResponse | null>(null);
  const [selectedRider, setSelectedRider] = useState<RiderPerfRow | null>(null);

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApiFetch<RiderPerfResponse>(
        `/api/admin/riders/performance?period=${period}`
      );
      setReport(res);
      if (selectedRider) {
        const refreshed = res.rankings.find((r) => r.riderId === selectedRider.riderId) || null;
        setSelectedRider(refreshed);
      }
    } catch (err: any) {
      onError(err?.message || 'Unable to load rider performance analytics.');
    } finally {
      setLoading(false);
    }
  }, [period, onError]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const s = report?.summary;
  const rankings = report?.rankings || [];

  return (
    <div className="space-y-5">
      {/* Period Selector & Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
          {[
            { key: 'daily', label: 'Daily Performance' },
            { key: 'weekly', label: 'Weekly Performance' },
            { key: 'monthly', label: 'Monthly Performance' },
            { key: 'all', label: 'All-Time Ranking' },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setPeriod(tab.key as any)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                period === tab.key
                  ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={loadReport}
          className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh Report
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        {[
          { label: 'Ranked Riders', value: String(s?.riderCount ?? 0), icon: Award },
          { label: 'Avg Riding Score', value: `${s?.avgRidingScore ?? 0}/100`, icon: TrendingUp },
          { label: 'Completed Deliveries', value: String(s?.totalCompleted ?? 0), icon: CheckCircle2 },
          { label: 'Delivery Failures', value: String(s?.totalFailed ?? 0), icon: AlertTriangle },
          { label: 'Customer Reviews', value: String(s?.totalReviews ?? 0), icon: Star },
          { label: 'Delivery Complaints', value: String(s?.totalComplaints ?? 0), icon: MessageSquare },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
            >
              <div className="flex items-center justify-between text-zinc-500">
                <span className="text-[11px] font-medium">{card.label}</span>
                <Icon className="w-3.5 h-3.5 text-[#E21B70]" />
              </div>
              <p className="text-xl font-extrabold font-mono tabular-nums text-zinc-900 dark:text-white mt-1.5">
                {card.value}
              </p>
            </div>
          );
        })}
      </div>

      {/* Rider Performance Leaderboard Table */}
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-zinc-900 dark:text-white">
              Rider Performance Ranking & Riding Scoreboard
            </h3>
            <p className="text-[11px] text-zinc-500">
              Computed strictly from verified orders, assignment logs, customer reviews, and support tickets. Click any rider for full performance history.
            </p>
          </div>
        </div>

        {rankings.length === 0 ? (
          <div className="p-10 text-center text-xs text-zinc-500">
            No registered delivery riders found in the database yet. Register or approve a rider partner to track verified riding scores and customer reviews.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-zinc-50 dark:bg-zinc-900 text-zinc-500 border-b border-zinc-200 dark:border-zinc-800">
                <tr>
                  <th className="py-3 px-4 font-semibold">#</th>
                  <th className="py-3 px-4 font-semibold">Rider</th>
                  <th className="py-3 px-4 font-semibold">Riding Score</th>
                  <th className="py-3 px-4 font-semibold">Completion / On-Time</th>
                  <th className="py-3 px-4 font-semibold">Avg Delivery Time</th>
                  <th className="py-3 px-4 font-semibold">Accept / Reject</th>
                  <th className="py-3 px-4 font-semibold">Rating & Reviews</th>
                  <th className="py-3 px-4 font-semibold">Complaints / Fails</th>
                  <th className="py-3 px-4 font-semibold text-right">History</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {rankings.map((r, idx) => (
                  <tr
                    key={r.riderId}
                    onClick={() => setSelectedRider(r)}
                    className="cursor-pointer hover:bg-zinc-50 dark:hover:bg-zinc-900/50 transition-colors"
                  >
                    <td className="py-3 px-4 font-mono font-bold text-zinc-500">#{idx + 1}</td>
                    <td className="py-3 px-4">
                      <div className="font-bold text-zinc-900 dark:text-white">{r.fullName}</div>
                      <div className="text-[11px] text-zinc-500 font-mono">
                        {r.riderCode} · {r.vehicleType}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono font-extrabold text-zinc-900 dark:text-white">
                      {r.ridingScore}/100
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                      {r.completionRate}% / {r.onTimeRate}%
                      <div className="text-[10px] text-zinc-500">{r.completedDeliveries} done</div>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                      {r.avgDeliveryMins > 0 ? `${r.avgDeliveryMins} min` : '—'}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                      {r.acceptanceRate}% / <span className="text-rose-600">{r.rejectionRate}%</span>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums">
                      <span className="font-bold text-amber-600">{r.rating.toFixed(1)}★</span>{' '}
                      <span className="text-zinc-500">({r.reviewCount})</span>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums">
                      <span className={r.complaintCount > 0 ? 'text-rose-600 font-bold' : 'text-zinc-500'}>
                        {r.complaintCount}
                      </span>{' '}
                      / <span className="text-zinc-500">{r.failedDeliveries}</span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedRider(r);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 font-semibold"
                      >
                        Inspect History
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Individual Rider Complete Performance History Drawer */}
      {selectedRider && (
        <div className="fixed inset-0 z-50 bg-black/50 flex justify-end">
          <div className="w-full max-w-2xl bg-white dark:bg-zinc-950 h-full overflow-y-auto border-l border-zinc-200 dark:border-zinc-800 p-6 space-y-5">
            <div className="flex items-start justify-between pb-4 border-b border-zinc-200 dark:border-zinc-800">
              <div>
                <p className="text-[11px] font-mono text-zinc-500">{selectedRider.riderCode}</p>
                <h3 className="text-lg font-extrabold text-zinc-900 dark:text-white">
                  {selectedRider.fullName} — Complete Performance History
                </h3>
                <p className="text-xs text-zinc-500 mt-0.5">
                  {selectedRider.phone} · {selectedRider.vehicleType} · Period: {period.toUpperCase()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRider(null)}
                className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              {[
                { label: 'Riding Score', value: `${selectedRider.ridingScore}/100` },
                { label: 'Completion Rate', value: `${selectedRider.completionRate}%` },
                { label: 'On-Time Rate', value: `${selectedRider.onTimeRate}%` },
                { label: 'Avg Delivery Time', value: selectedRider.avgDeliveryMins ? `${selectedRider.avgDeliveryMins}m` : '—' },
                { label: 'Acceptance Rate', value: `${selectedRider.acceptanceRate}%` },
                { label: 'Rejection Rate', value: `${selectedRider.rejectionRate}%` },
                { label: 'Customer Rating', value: `${selectedRider.rating.toFixed(1)}★ (${selectedRider.reviewCount})` },
                { label: 'Complaints / Fails', value: `${selectedRider.complaintCount} / ${selectedRider.failedDeliveries}` },
              ].map((m) => (
                <div key={m.label} className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800">
                  <p className="text-[11px] text-zinc-500">{m.label}</p>
                  <p className="text-sm font-extrabold font-mono text-zinc-900 dark:text-white mt-0.5">
                    {m.value}
                  </p>
                </div>
              ))}
            </div>

            {/* Customer Reviews */}
            <div className="space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
                <Star className="w-3.5 h-3.5 text-amber-500" /> Customer Reviews ({selectedRider.reviews.length})
              </h4>
              {selectedRider.reviews.length === 0 ? (
                <p className="text-xs text-zinc-500 p-3 rounded-lg border border-dashed border-zinc-200 dark:border-zinc-800">
                  No verified customer reviews recorded for this rider in the selected period.
                </p>
              ) : (
                <div className="space-y-2">
                  {selectedRider.reviews.map((rev) => (
                    <div key={rev.id} className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs">
                      <div className="flex justify-between">
                        <span className="font-bold text-amber-600">{rev.rating}★</span>
                        <span className="font-mono text-[11px] text-zinc-500">
                          {rev.orderNumber || ''} · {new Date(rev.createdAt).toLocaleDateString()}
                        </span>
                      </div>
                      <p className="text-zinc-700 dark:text-zinc-300 mt-1">{rev.comment || 'No comment text'}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Delivery Complaints */}
            <div className="space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-rose-500" /> Delivery Complaints ({selectedRider.complaints.length})
              </h4>
              {selectedRider.complaints.length === 0 ? (
                <p className="text-xs text-zinc-500 p-3 rounded-lg border border-dashed border-zinc-200 dark:border-zinc-800">
                  Zero delivery complaints logged for this rider.
                </p>
              ) : (
                <div className="space-y-2">
                  {selectedRider.complaints.map((c) => (
                    <div key={c.id} className="p-3 rounded-lg border border-rose-200 dark:border-rose-900/50 text-xs">
                      <div className="flex justify-between font-semibold">
                        <span className="text-zinc-900 dark:text-white">{c.subject}</span>
                        <span className="font-mono text-[11px] text-rose-600 uppercase">{c.status}</span>
                      </div>
                      <p className="text-[11px] text-zinc-500 mt-0.5">
                        {c.ticketNumber} · {new Date(c.createdAt).toLocaleString()}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Delivery History */}
            <div className="space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-zinc-500" /> Recent Deliveries ({selectedRider.recentDeliveries.length})
              </h4>
              {selectedRider.recentDeliveries.length === 0 ? (
                <p className="text-xs text-zinc-500 p-3 rounded-lg border border-dashed border-zinc-200 dark:border-zinc-800">
                  No deliveries recorded in this period.
                </p>
              ) : (
                <div className="divide-y divide-zinc-200 dark:divide-zinc-800 border border-zinc-200 dark:border-zinc-800 rounded-lg text-xs">
                  {selectedRider.recentDeliveries.map((d) => (
                    <div key={d.id} className="px-3 py-2 flex items-center justify-between">
                      <div>
                        <span className="font-mono font-bold text-zinc-900 dark:text-white">{d.orderNumber}</span>
                        <span className="ml-2 text-zinc-500 uppercase text-[11px]">{d.status.replace(/_/g, ' ')}</span>
                      </div>
                      <span className="font-mono text-zinc-600 dark:text-zinc-400">
                        {Number(d.roadDistanceKm || 0).toFixed(1)} km · ৳{Number(d.riderCostAmount || 0).toFixed(2)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
