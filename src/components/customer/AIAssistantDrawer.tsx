import React, { useRef, useState } from 'react';
import { Camera, Loader2, Send, Upload, X } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { FoodItem, Restaurant } from '../../types';
import { FoodImage } from '../shared/FoodImage';

interface AIAssistantDrawerProps {
  open: boolean;
  onClose: () => void;
  locationLabel: string;
  onOpenRestaurant: (restaurantId: number) => void;
  onQuickAddItem: (item: FoodItem) => void;
  onApplyCoupon: (code: string) => void;
}

interface AssistantResponse {
  reply: string;
  matchedItems: FoodItem[];
  matchedRestaurants: Restaurant[];
  suggestedCouponCode?: string;
  isAiGenerated?: boolean;
  dataPolicyNote?: string;
}

interface PhotoSearchResponse {
  detectedDish: string;
  detectedCuisine: string;
  confidence: string;
  explanation: string;
  matchedItems: FoodItem[];
  matchedRestaurants: Restaurant[];
  isAiGenerated?: boolean;
  dataPolicyNote?: string;
}

export const AIAssistantDrawer: React.FC<AIAssistantDrawerProps> = ({
  open,
  onClose,
  locationLabel,
  onOpenRestaurant,
  onQuickAddItem,
  onApplyCoupon,
}) => {
  const [mode, setMode] = useState<'chat' | 'photo'>('chat');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<{ q: string; res: AssistantResponse }[]>([]);

  // Photo search state (F06)
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [mimeType, setMimeType] = useState('image/jpeg');
  const [photoNote, setPhotoNote] = useState('');
  const [photoResult, setPhotoResult] = useState<PhotoSearchResponse | null>(null);

  if (!open) return null;

  const submitQuery = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || loading) return;
    setLoading(true);
    setError(null);
    setQuery('');
    try {
      const data = await apiFetch<AssistantResponse>('/api/ai/assistant', {
        method: 'POST',
        body: JSON.stringify({ query: trimmed, location: locationLabel }),
      });
      setHistory((prev) => [...prev, { q: trimmed, res: data }]);
    } catch (err: any) {
      setError(err?.message || 'Unable to reach AI Food Concierge.');
    } finally {
      setLoading(false);
    }
  };

  const handleSelectImage = (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please choose a valid image file (JPG, PNG, or WEBP).');
      return;
    }
    if (file.size > 4.5 * 1024 * 1024) {
      setError('Please upload an image under 4.5 MB.');
      return;
    }
    setError(null);
    setPhotoResult(null);
    setMimeType(file.type || 'image/jpeg');
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPreviewUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const runPhotoSearch = async () => {
    if (!previewUrl || loading) return;
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<PhotoSearchResponse>('/api/v2/ai/photo-search', {
        method: 'POST',
        body: JSON.stringify({
          imageBase64: previewUrl,
          mimeType,
          note: photoNote.trim() || undefined,
        }),
      });
      setPhotoResult(data);
    } catch (err: any) {
      setError(err?.message || 'Could not analyze food photo right now.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[2px]">
      <div className="w-full max-w-lg bg-white h-full flex flex-col shadow-2xl border-l border-zinc-200">
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-200">
          <div>
            <h2 className="text-base font-bold text-zinc-900">AI Food Assistant</h2>
            <p className="text-xs text-zinc-500">
              Live menus & visual dish finder · {locationLabel}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
            aria-label="Close AI Food Assistant"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Switcher: Free-text Chat vs Photo Food Search */}
        <div className="px-6 py-2.5 border-b border-zinc-200 bg-zinc-50 flex gap-2">
          <button
            type="button"
            onClick={() => {
              setMode('chat');
              setError(null);
            }}
            className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold transition-colors ${
              mode === 'chat'
                ? 'bg-zinc-900 text-white'
                : 'bg-white border border-zinc-200 text-zinc-700 hover:border-zinc-400'
            }`}
          >
            Ask Anything
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('photo');
              setError(null);
            }}
            className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
              mode === 'photo'
                ? 'bg-[#E21B70] text-white'
                : 'bg-white border border-zinc-200 text-zinc-700 hover:border-zinc-400'
            }`}
          >
            <Camera className="w-3.5 h-3.5" />
            Search by Photo
          </button>
        </div>

        {mode === 'chat' ? (
          <>
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
              {history.length === 0 && (
                <div className="rounded-xl bg-zinc-50 border border-zinc-200 p-4">
                  <p className="text-sm text-zinc-700 leading-relaxed">
                    Type your own craving, budget in BDT, dietary preference, or group meal request below. Every recommendation is matched directly to live Food Express menus and active vouchers.
                  </p>
                </div>
              )}

              {history.map((turn, idx) => (
                <div key={idx} className="space-y-4">
                  <div className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-zinc-900 text-white px-4 py-2.5 text-sm">
                      {turn.q}
                    </div>
                  </div>

                  <div className="space-y-3">
                    <div className="rounded-2xl rounded-bl-sm bg-zinc-50 border border-zinc-200 p-4 text-sm text-zinc-800 leading-relaxed space-y-2">
                      <p>{turn.res.reply}</p>
                      <p className="text-[11px] text-zinc-500 border-t border-zinc-200/70 pt-2">
                        {turn.res.dataPolicyNote ||
                          'AI-generated assistant response grounded strictly on verified Food Express partner menus.'}
                      </p>
                    </div>

                    {turn.res.suggestedCouponCode && (
                      <div className="flex items-center justify-between px-4 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs">
                        <span className="text-rose-900 font-medium">
                          Coupon code:{' '}
                          <strong className="font-mono">{turn.res.suggestedCouponCode}</strong>
                        </span>
                        <button
                          type="button"
                          onClick={() => onApplyCoupon(turn.res.suggestedCouponCode!)}
                          className="font-semibold text-rose-700 hover:underline whitespace-nowrap"
                        >
                          Apply to Cart
                        </button>
                      </div>
                    )}

                    {turn.res.matchedItems.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-xs font-medium text-zinc-500">Matched Dishes</p>
                        {turn.res.matchedItems.map((item) => (
                          <div
                            key={item.id}
                            className="flex items-center gap-3 p-2.5 rounded-xl border border-zinc-200 bg-white"
                          >
                            <FoodImage
                              src={item.imageUrl}
                              alt={item.name}
                              className="w-16 h-16 rounded-lg object-cover shrink-0"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-semibold text-zinc-900 truncate">{item.name}</p>
                              <p className="text-xs text-zinc-500 truncate">
                                {item.restaurantName} ·{' '}
                                <span className="font-mono tabular-nums">৳{item.basePrice}</span>
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => onQuickAddItem(item)}
                              className="px-3 py-1.5 text-xs font-semibold text-white bg-[#E21B70] hover:bg-[#c81662] rounded-lg transition-colors whitespace-nowrap shrink-0"
                            >
                              Add
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    {turn.res.matchedRestaurants.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-xs font-medium text-zinc-500">Matched Restaurants</p>
                        <div className="grid grid-cols-1 gap-2">
                          {turn.res.matchedRestaurants.map((rest) => (
                            <button
                              key={rest.id}
                              type="button"
                              onClick={() => {
                                onOpenRestaurant(rest.id);
                                onClose();
                              }}
                              className="flex items-center justify-between p-3 rounded-xl border border-zinc-200 hover:border-zinc-400 bg-white text-left transition-colors"
                            >
                              <div>
                                <p className="text-sm font-semibold text-zinc-900">{rest.name}</p>
                                <p className="text-xs text-zinc-500">
                                  {rest.area} · {rest.rating} ★ · {rest.avgPrepTimeMins} min
                                </p>
                              </div>
                              <span className="text-xs font-medium text-[#E21B70] whitespace-nowrap">
                                View Menu
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ))}

              {loading && (
                <div className="flex items-center gap-2.5 text-sm text-zinc-500 py-2">
                  <Loader2 className="w-4 h-4 animate-spin text-[#E21B70]" />
                  Searching live kitchen menus...
                </div>
              )}

              {error && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
                  {error}
                </div>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                submitQuery(query);
              }}
              className="p-4 border-t border-zinc-200 bg-white flex items-center gap-2"
            >
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Type what you want to eat, budget, or dietary note..."
                className="flex-1 h-11 px-4 rounded-xl border border-zinc-300 text-sm focus:outline-none focus:border-[#E21B70]"
              />
              <button
                type="submit"
                disabled={loading || !query.trim()}
                className="h-11 px-4 rounded-xl bg-[#E21B70] hover:bg-[#c81662] disabled:opacity-50 text-white text-sm font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <Send className="w-4 h-4" />
                Send
              </button>
            </form>
          </>
        ) : (
          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
            <div className="rounded-xl border border-dashed border-zinc-300 bg-zinc-50 p-5 text-center space-y-3">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => handleSelectImage(e.target.files?.[0])}
              />
              {previewUrl ? (
                <div className="space-y-3">
                  <img
                    src={previewUrl}
                    alt="Uploaded dish preview"
                    className="w-full h-48 object-cover rounded-xl border border-zinc-200"
                  />
                  <div className="flex justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-3 py-1.5 rounded-lg border border-zinc-200 bg-white text-xs font-semibold text-zinc-700"
                    >
                      Change Photo
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPreviewUrl(null);
                        setPhotoResult(null);
                      }}
                      className="px-3 py-1.5 rounded-lg border border-zinc-200 bg-white text-xs font-semibold text-zinc-500"
                    >
                      Clear
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <Camera className="w-8 h-8 text-[#E21B70] mx-auto" />
                  <div>
                    <p className="text-sm font-semibold text-zinc-900">Search Food by Photo</p>
                    <p className="text-xs text-zinc-500 mt-1">
                      Upload or take a photo of any dish to find matching items on live Food Express menus.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-zinc-900 text-white text-xs font-semibold hover:opacity-90"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Choose or Capture Photo
                  </button>
                </>
              )}
            </div>

            <div className="space-y-2">
              <input
                type="text"
                value={photoNote}
                onChange={(e) => setPhotoNote(e.target.value)}
                placeholder="Optional preference (e.g. spicy, under 400 BDT, nearby)"
                className="w-full h-10 px-3.5 rounded-xl border border-zinc-300 text-sm focus:outline-none focus:border-[#E21B70]"
              />
              <button
                type="button"
                disabled={!previewUrl || loading}
                onClick={runPhotoSearch}
                className="w-full h-11 rounded-xl bg-[#E21B70] hover:bg-[#c81662] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}
                {loading ? 'Recognizing Dish...' : 'Find Matching Dishes'}
              </button>
            </div>

            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
                {error}
              </div>
            )}

            {photoResult && (
              <div className="space-y-4 border-t border-zinc-200 pt-4">
                <div className="rounded-xl bg-zinc-50 border border-zinc-200 p-4 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-bold text-zinc-900">{photoResult.detectedDish}</p>
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200">
                      {photoResult.detectedCuisine} · {photoResult.confidence}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-600 leading-relaxed">{photoResult.explanation}</p>
                </div>

                {photoResult.matchedItems.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-zinc-500">Available Matches on Food Express</p>
                    {photoResult.matchedItems.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center gap-3 p-2.5 rounded-xl border border-zinc-200 bg-white"
                      >
                        <FoodImage
                          src={item.imageUrl}
                          alt={item.name}
                          className="w-16 h-16 rounded-lg object-cover shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold text-zinc-900 truncate">{item.name}</p>
                          <p className="text-xs text-zinc-500 truncate">
                            {item.restaurantName} ·{' '}
                            <span className="font-mono tabular-nums">৳{item.basePrice}</span>
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onQuickAddItem(item)}
                          className="px-3 py-1.5 text-xs font-semibold text-white bg-[#E21B70] hover:bg-[#c81662] rounded-lg whitespace-nowrap shrink-0"
                        >
                          Add
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {photoResult.matchedRestaurants.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-zinc-500">Matching Kitchens</p>
                    {photoResult.matchedRestaurants.map((rest) => (
                      <button
                        key={rest.id}
                        type="button"
                        onClick={() => {
                          onOpenRestaurant(rest.id);
                          onClose();
                        }}
                        className="w-full flex items-center justify-between p-3 rounded-xl border border-zinc-200 hover:border-zinc-400 bg-white text-left"
                      >
                        <div>
                          <p className="text-sm font-semibold text-zinc-900">{rest.name}</p>
                          <p className="text-xs text-zinc-500">
                            {rest.area} · {rest.rating} ★
                          </p>
                        </div>
                        <span className="text-xs font-semibold text-[#E21B70]">Open Menu</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
