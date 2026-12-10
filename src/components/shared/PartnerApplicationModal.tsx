import React, { useState } from 'react';
import { Bike, CheckCircle2, Loader2, ShoppingBasket, Store, X } from 'lucide-react';
import { apiFetch } from '../../lib/api';

interface PartnerApplicationModalProps {
  open: boolean;
  initialType?: 'restaurant' | 'mart_vendor' | 'rider';
  onClose: () => void;
  onSubmitted?: (message: string) => void;
}

export const PartnerApplicationModal: React.FC<PartnerApplicationModalProps> = ({
  open,
  initialType = 'restaurant',
  onClose,
  onSubmitted,
}) => {
  const [partnerType, setPartnerType] = useState<'restaurant' | 'mart_vendor' | 'rider'>(initialType);
  const [applicantName, setApplicantName] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [zoneName, setZoneName] = useState('');
  const [docType, setDocType] = useState('Trade License / National ID');
  const [docNumber, setDocNumber] = useState('');
  const [vehicleType, setVehicleType] = useState('Motorbike');
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [emergencyContact, setEmergencyContact] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ applicationNumber: string }>('/api/partner-applications', {
        method: 'POST',
        body: JSON.stringify({
          partnerType,
          applicantName: applicantName.trim(),
          businessName: partnerType === 'rider' ? '' : businessName.trim(),
          phone: phone.trim(),
          email: email.trim(),
          address: address.trim(),
          zoneName: zoneName.trim(),
          documentsJson: docNumber.trim()
            ? [{ docType: docType.trim(), docNumber: docNumber.trim() }]
            : [],
          vehicleInfoJson:
            partnerType === 'rider'
              ? {
                  vehicleType,
                  vehicleNumber: vehicleNumber.trim(),
                  nationalId: docNumber.trim(),
                  emergencyContact: emergencyContact.trim(),
                }
              : null,
        }),
      });
      setSubmittedRef(res.applicationNumber);
      onSubmitted?.(
        `Partner application ${res.applicationNumber} submitted for Super Admin review.`
      );
    } catch (err: any) {
      setError(err?.message || 'Unable to submit application right now.');
    } finally {
      setSubmitting(false);
    }
  };

  const resetAndClose = () => {
    setSubmittedRef(null);
    setError(null);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 shadow-2xl overflow-hidden my-6">
        <div className="px-6 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#E21B70]">
              Food Express Partner Onboarding
            </p>
            <h2 className="text-lg font-extrabold text-zinc-900 dark:text-white">
              Apply as a Partner or Rider
            </h2>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-500"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6">
          {submittedRef ? (
            <div className="text-center py-6 space-y-3">
              <CheckCircle2 className="w-11 h-11 text-emerald-600 mx-auto" />
              <h3 className="text-base font-extrabold text-zinc-900 dark:text-white">
                Application Received ({submittedRef})
              </h3>
              <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed max-w-sm mx-auto">
                Your registration has been sent directly to the Food Express Super Admin Control Center.
                Only approved and verified partners become operational after document review.
              </p>
              <button
                type="button"
                onClick={resetAndClose}
                className="mt-2 px-5 py-2.5 rounded-xl bg-[#E21B70] text-white text-xs font-semibold"
              >
                Done
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
              <div className="grid grid-cols-3 gap-2">
                {[
                  { key: 'restaurant', label: 'Restaurant', icon: Store },
                  { key: 'mart_vendor', label: 'Mart Vendor', icon: ShoppingBasket },
                  { key: 'rider', label: 'Delivery Rider', icon: Bike },
                ].map((opt) => {
                  const Icon = opt.icon;
                  const active = partnerType === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setPartnerType(opt.key as any)}
                      className={`p-2.5 rounded-xl border font-semibold flex flex-col items-center gap-1.5 transition-colors ${
                        active
                          ? 'border-[#E21B70] bg-[#E21B70]/10 text-[#E21B70]'
                          : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              {error && (
                <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300">
                  {error}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  required
                  placeholder={partnerType === 'rider' ? 'Full Name *' : 'Owner Full Name *'}
                  value={applicantName}
                  onChange={(e) => setApplicantName(e.target.value)}
                  className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
                {partnerType !== 'rider' && (
                  <input
                    required
                    placeholder={partnerType === 'mart_vendor' ? 'Mart Store Name *' : 'Restaurant Name *'}
                    value={businessName}
                    onChange={(e) => setBusinessName(e.target.value)}
                    className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                  />
                )}
                <input
                  required
                  placeholder="Mobile Number *"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
                <input
                  type="email"
                  placeholder="Email Address (Optional)"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
                <input
                  required
                  placeholder="Street Address *"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 sm:col-span-2"
                />
                <input
                  placeholder="Operating Zone / Area (e.g., Gulshan, Dhanmondi)"
                  value={zoneName}
                  onChange={(e) => setZoneName(e.target.value)}
                  className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
                <input
                  placeholder={partnerType === 'rider' ? 'National ID (NID) Number' : 'Trade License / NID Number'}
                  value={docNumber}
                  onChange={(e) => setDocNumber(e.target.value)}
                  className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
                {partnerType === 'rider' && (
                  <>
                    <select
                      value={vehicleType}
                      onChange={(e) => setVehicleType(e.target.value)}
                      className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                    >
                      <option value="Motorbike">Motorbike</option>
                      <option value="Bicycle">Bicycle</option>
                      <option value="E-Bike">E-Bike</option>
                      <option value="Scooter">Scooter</option>
                    </select>
                    <input
                      placeholder="Vehicle Registration Number"
                      value={vehicleNumber}
                      onChange={(e) => setVehicleNumber(e.target.value)}
                      className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                    />
                    <input
                      placeholder="Emergency Contact (Name & Phone)"
                      value={emergencyContact}
                      onChange={(e) => setEmergencyContact(e.target.value)}
                      className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 sm:col-span-2"
                    />
                  </>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={resetAndClose}
                  className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 rounded-lg bg-[#E21B70] hover:bg-[#c81662] text-white font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Submit for Admin Approval
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
