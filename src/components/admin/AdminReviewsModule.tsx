import React, { useCallback, useEffect, useState } from 'react';
import { MessageSquare, RefreshCw, Search, Star } from 'lucide-react';
import { adminApiFetch } from '../../lib/api';

interface AdminReviewRow {
  id: number;
  restaurantId: number;
  restaurantName: string;
  orderId: number | null;
  orderNumber: string | null;
  riderId: number | null;
  riderName: string | null;
  customerName: string;
  rating: number;
  foodRating: number;
  riderRating: number | null;
  comment: string;
  createdAt: string;
}

interface AdminReviewsResponse {
  summary: {
    totalReviews: number;
    avgOverallRating: number;
    avgRiderRating: number;
    fiveStarCount: number;
    lowRatingCount: number;
  };
  reviews: AdminReviewRow[];
}

interface AdminReviewsModuleProps {
  onError: (msg: string) => void;
}

export const AdminReviewsModule: React.FC<AdminReviewsModuleProps> = ({ onError }) => {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<AdminReviewsResponse | null>(null);
  const [query, setQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'rider' | 'low'>('all');

  const loadReviews = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApiFetch<AdminReviewsResponse>('/api/admin/reviews');
      setData(res);
    } catch (err: any) {
      onError(err?.message || 'Unable to load customer reviews.');
    } finally {
      setLoading(false);
    }
  }, [onError]);

  useEffect(() => {
    loadReviews();
  }, [loadReviews]);

  const rows = (data?.reviews || []).filter((r) => {
    if (filterMode === 'rider' && r.riderRating == null) return false;
    if (filterMode === 'low' && r.rating > 2) return false;
    if (query.trim()) {
      const q = query.toLowerCase();
      return `${r.restaurantName} ${r.riderName || ''} ${r.customerName} ${r.orderNumber || ''} ${r.comment}`
        .toLowerCase()
        .includes(q);
    }
    return true;
  });

  const s = data?.summary;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          { label: 'Verified Reviews', value: String(s?.totalReviews ?? 0) },
          { label: 'Avg Restaurant / Food Rating', value: `${(s?.avgOverallRating ?? 0).toFixed(1)}★` },
          { label: 'Avg Rider Rating', value: `${(s?.avgRiderRating ?? 0).toFixed(1)}★` },
          { label: '5-Star Reviews', value: String(s?.fiveStarCount ?? 0) },
          { label: 'Low Ratings (≤ 2★)', value: String(s?.lowRatingCount ?? 0) },
        ].map((k) => (
          <div
            key={k.label}
            className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
          >
            <p className="text-[11px] text-zinc-500">{k.label}</p>
            <p className="text-xl font-extrabold font-mono text-zinc-900 dark:text-white mt-1">
              {k.value}
            </p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search restaurant, rider, customer, comment..."
              className="h-9 w-72 pl-8 pr-3 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs"
            />
          </div>
          <div className="flex items-center gap-1 p-1 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs">
            {[
              { key: 'all', label: 'All Reviews' },
              { key: 'rider', label: 'With Rider Rating' },
              { key: 'low', label: 'Low Ratings (≤ 2★)' },
            ].map((m) => (
              <button
                key={m.key}
                type="button"
                onClick={() => setFilterMode(m.key as any)}
                className={`px-2.5 py-1 rounded-md font-semibold ${
                  filterMode === m.key
                    ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>
        <button
          type="button"
          onClick={loadReviews}
          className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-hidden">
        {rows.length === 0 ? (
          <div className="p-10 text-center text-xs text-zinc-500 space-y-1.5">
            <MessageSquare className="w-6 h-6 mx-auto text-zinc-400" />
            <p className="font-semibold text-zinc-700 dark:text-zinc-300">No verified customer reviews recorded yet.</p>
            <p>Reviews submitted by customers after real completed orders appear here automatically.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-zinc-50 dark:bg-zinc-900 text-zinc-500 border-b border-zinc-200 dark:border-zinc-800">
                <tr>
                  <th className="py-3 px-4 font-semibold">Date & Order</th>
                  <th className="py-3 px-4 font-semibold">Customer</th>
                  <th className="py-3 px-4 font-semibold">Restaurant / Rider</th>
                  <th className="py-3 px-4 font-semibold">Ratings</th>
                  <th className="py-3 px-4 font-semibold">Feedback Comment</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="py-3 px-4 font-mono text-[11px] text-zinc-500">
                      <div>{new Date(r.createdAt).toLocaleDateString()}</div>
                      {r.orderNumber && <div className="text-zinc-900 dark:text-white font-semibold">{r.orderNumber}</div>}
                    </td>
                    <td className="py-3 px-4 font-semibold text-zinc-900 dark:text-white">{r.customerName}</td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-zinc-900 dark:text-white">{r.restaurantName}</div>
                      {r.riderName && <div className="text-[11px] text-zinc-500">Rider: {r.riderName}</div>}
                    </td>
                    <td className="py-3 px-4 font-mono">
                      <span className="inline-flex items-center gap-1 font-bold text-amber-600">
                        <Star className="w-3 h-3 fill-amber-500 text-amber-500" />
                        {r.rating}/5
                      </span>
                      {r.riderRating != null && (
                        <div className="text-[11px] text-zinc-500">Rider: {r.riderRating}/5</div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-zinc-700 dark:text-zinc-300 max-w-md">
                      {r.comment || <span className="text-zinc-400 italic">No written comment</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
