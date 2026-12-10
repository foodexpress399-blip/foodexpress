import React, { useCallback, useEffect, useState } from 'react';
import { Award, CheckCircle2, Layers, ShieldAlert, Trophy } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { OrderRecord } from '../../types';

interface RiderV2PanelProps {
  riderId: number;
  orders: OrderRecord[];
}

export const RiderV2Panel: React.FC<RiderV2PanelProps> = ({ riderId, orders }) => {
  const [perf, setPerf] = useState<any>(null);
  const [orderA, setOrderA] = useState<number>(orders[0]?.id ?? 0);
  const [orderB, setOrderB] = useState<number>(orders[1]?.id ?? 0);
  const [batchEval, setBatchEval] = useState<any>(null);
  const [evalError, setEvalError] = useState<string | null>(null);

  const loadPerf = useCallback(async () => {
    try {
      const data = await apiFetch(`/api/v2/riders/${riderId}/performance`);
      setPerf(data);
    } catch {
      // non-fatal
    }
  }, [riderId]);

  useEffect(() => {
    loadPerf();
  }, [loadPerf]);

  useEffect(() => {
    if (orders.length >= 2 && (!orderA || !orderB)) {
      setOrderA(orders[0].id);
      setOrderB(orders[1].id);
    }
  }, [orders, orderA, orderB]);

  const evaluateMultiDelivery = async () => {
    if (!orderA || !orderB || orderA === orderB) {
      setEvalError('Select two different active orders to evaluate batching safety.');
      return;
    }
    setEvalError(null);
    try {
      const res = await apiFetch('/api/v2/dispatch/multi-delivery-eval', {
        method: 'POST',
        body: JSON.stringify({ riderId, orderIds: [orderA, orderB] }),
      });
      setBatchEval(res);
    } catch (err: any) {
      setEvalError(err?.message || 'Unable to evaluate multi-delivery.');
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* F15: Rider Performance Score & Leaderboard */}
      <div className="lg:col-span-7 rounded-2xl border border-zinc-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-zinc-900 flex items-center gap-1.5">
              <Award className="w-4 h-4 text-[#E21B70]" />
              Rider Performance Score
            </h3>
            <p className="text-xs text-zinc-500">
              {perf ? `Rank #${perf.rank} of ${perf.totalRiders} active riders · ${perf.incentiveTier}` : 'Loading score...'}
            </p>
          </div>
          {perf && (
            <span className="text-2xl font-mono font-bold text-[#E21B70]">
              {perf.metrics.performanceScore}/100
            </span>
          )}
        </div>

        {perf && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <div className="p-3 rounded-xl bg-zinc-50 border border-zinc-200">
                <p className="text-zinc-500">Acceptance</p>
                <p className="font-mono font-bold text-zinc-900 text-sm">{perf.metrics.acceptanceRate}%</p>
              </div>
              <div className="p-3 rounded-xl bg-zinc-50 border border-zinc-200">
                <p className="text-zinc-500">On-Time Rate</p>
                <p className="font-mono font-bold text-emerald-700 text-sm">{perf.metrics.onTimeRate}%</p>
              </div>
              <div className="p-3 rounded-xl bg-zinc-50 border border-zinc-200">
                <p className="text-zinc-500">Accuracy</p>
                <p className="font-mono font-bold text-zinc-900 text-sm">{perf.metrics.deliveryAccuracy}%</p>
              </div>
              <div className="p-3 rounded-xl bg-zinc-50 border border-zinc-200">
                <p className="text-zinc-500">Cancellations</p>
                <p className="font-mono font-bold text-zinc-900 text-sm">
                  {perf.metrics.cancellationRate}% ({perf.metrics.verifiedComplaints} issues)
                </p>
              </div>
            </div>

            <div className="space-y-1.5 pt-2 border-t border-zinc-200">
              <p className="text-xs font-bold text-zinc-700 flex items-center gap-1">
                <Trophy className="w-3.5 h-3.5 text-amber-500" />
                Fleet Leaderboard
              </p>
              {(perf.leaderboard ?? []).map((row: any) => (
                <div
                  key={row.id}
                  className={`flex items-center justify-between text-xs px-3 py-2 rounded-lg ${
                    row.id === riderId ? 'bg-rose-50 border border-rose-200 font-semibold' : 'bg-zinc-50'
                  }`}
                >
                  <span>
                    #{row.rank} {row.fullName}
                  </span>
                  <span className="font-mono">
                    {row.performanceScore} pts · {row.onTimeRate}% on-time · {row.rating} ★
                  </span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* F14: Smart Multi-Delivery Safety Evaluator */}
      <div className="lg:col-span-5 rounded-2xl border border-zinc-200 bg-white p-5 space-y-4">
        <div>
          <h3 className="text-base font-bold text-zinc-900 flex items-center gap-1.5">
            <Layers className="w-4 h-4 text-[#E21B70]" />
            Smart Multi-Delivery Batch Evaluator
          </h3>
          <p className="text-xs text-zinc-500 mt-0.5">
            Verifies pickup distance, drop-off corridor, prep gap, capacity & food temperature safety before batching.
          </p>
        </div>

        <div className="space-y-2.5">
          <select
            value={orderA}
            onChange={(e) => setOrderA(Number(e.target.value))}
            className="w-full h-10 px-3 rounded-lg border border-zinc-300 text-xs"
          >
            <option value={0}>Select First Order</option>
            {orders.slice(0, 10).map((o) => (
              <option key={o.id} value={o.id}>
                {o.orderNumber} · {o.restaurantName} → {o.deliveryArea}
              </option>
            ))}
          </select>
          <select
            value={orderB}
            onChange={(e) => setOrderB(Number(e.target.value))}
            className="w-full h-10 px-3 rounded-lg border border-zinc-300 text-xs"
          >
            <option value={0}>Select Second Order</option>
            {orders.slice(0, 10).map((o) => (
              <option key={o.id} value={o.id}>
                {o.orderNumber} · {o.restaurantName} → {o.deliveryArea}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={evaluateMultiDelivery}
            className="w-full h-10 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold"
          >
            Evaluate Multi-Delivery Safety
          </button>
        </div>

        {evalError && <p className="text-xs text-red-600">{evalError}</p>}

        {batchEval && (
          <div
            className={`p-3.5 rounded-xl border text-xs space-y-1.5 ${
              batchEval.recommended
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-amber-200 bg-amber-50 text-amber-900'
            }`}
          >
            <p className="font-bold flex items-center gap-1.5">
              {batchEval.recommended ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              ) : (
                <ShieldAlert className="w-4 h-4 text-amber-600" />
              )}
              {batchEval.recommended ? 'Batching Recommended' : 'Separate Riders Advised'}
            </p>
            <p>{batchEval.foodQualityVerdict}</p>
            <p className="font-mono text-[11px] pt-1">
              Capacity: {batchEval.capacityCheck} · Pickup gap: {batchEval.pickupGapKm} km · Drop-off gap:{' '}
              {batchEval.dropoffGapKm} km · Detour: ~{batchEval.estimatedDetourMins} min
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
