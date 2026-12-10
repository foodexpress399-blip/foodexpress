import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, Loader2, QrCode, X } from 'lucide-react';
import { apiFetch } from '../../lib/api';

interface RestaurantQRModalProps {
  restaurantIdOrSlug: number | string | null;
  onClose: () => void;
}

interface QrPayload {
  restaurantId: number;
  restaurantName: string;
  slug: string;
  menuUrl: string;
  qrDataUrl: string;
}

export const RestaurantQRModal: React.FC<RestaurantQRModalProps> = ({
  restaurantIdOrSlug,
  onClose,
}) => {
  const [data, setData] = useState<QrPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!restaurantIdOrSlug) return;
    setLoading(true);
    setError(null);
    apiFetch<QrPayload>(`/api/v2/restaurants/${restaurantIdOrSlug}/qr`)
      .then((res) => setData(res))
      .catch((err) => setError(err?.message || 'Unable to generate QR code.'))
      .finally(() => setLoading(false));
  }, [restaurantIdOrSlug]);

  if (!restaurantIdOrSlug) return null;

  const copyLink = async () => {
    if (!data) return;
    try {
      await navigator.clipboard.writeText(data.menuUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-white border border-zinc-200 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-zinc-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <QrCode className="w-4 h-4 text-[#E21B70]" />
            <h3 className="text-sm font-bold text-zinc-900">Digital Restaurant QR Menu</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-100"
            aria-label="Close QR Menu"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 text-center space-y-4">
          {loading ? (
            <div className="py-12 flex flex-col items-center gap-2 text-zinc-500">
              <Loader2 className="w-6 h-6 animate-spin text-[#E21B70]" />
              <span className="text-xs">Generating scannable QR menu...</span>
            </div>
          ) : error ? (
            <div className="rounded-xl bg-red-50 border border-red-200 p-4 text-xs text-red-700">
              {error}
            </div>
          ) : data ? (
            <>
              <div>
                <p className="text-base font-bold text-zinc-900">{data.restaurantName}</p>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Scan on any phone to open the live dine-in or takeaway menu
                </p>
              </div>
              <div className="inline-block p-3 rounded-2xl bg-white border border-zinc-200 shadow-sm">
                <img
                  src={data.qrDataUrl}
                  alt={`QR Menu for ${data.restaurantName}`}
                  className="w-56 h-56 mx-auto"
                />
              </div>
              <div className="rounded-xl bg-zinc-50 border border-zinc-200 px-3 py-2 flex items-center justify-between gap-2 text-left">
                <span className="text-[11px] font-mono text-zinc-600 truncate">{data.menuUrl}</span>
                <button
                  type="button"
                  onClick={copyLink}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-zinc-200 text-xs font-semibold text-zinc-800 shrink-0"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
              <div className="flex gap-2 pt-1">
                <a
                  href={data.qrDataUrl}
                  download={`${data.slug}-qr-menu.png`}
                  className="flex-1 h-10 rounded-xl bg-[#E21B70] hover:bg-[#c81662] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download PNG
                </a>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="flex-1 h-10 rounded-xl border border-zinc-200 bg-white text-xs font-semibold text-zinc-800 hover:bg-zinc-50"
                >
                  Print Table Card
                </button>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
};
