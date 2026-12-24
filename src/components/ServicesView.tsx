import React, { useEffect, useState } from 'react';
import { ProfilePackages } from './ProfilePackages';
import { Check, CreditCard, ShieldCheck, X, Receipt } from 'lucide-react';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { Payment, PaymentMethod, Profile, ServiceCategory, ServiceOffering } from '../types';
import { CHAT_UNLOCK_KES, formatMoney, generateShortCode, MPESA_BUSINESS_NAME, MPESA_TILL_NUMBER } from '../constants';

interface ServicesViewProps {
  currentUserProfile: Profile;
}

const CATEGORY_LABELS: Record<ServiceCategory | 'all', string> = {
  all: 'All services',
  membership: 'Memberships',
  verification: 'Verification',
  playdate_pass: 'Playdate passes',
  safety: 'Safety plans',
};

const PAYMENT_METHODS: { value: PaymentMethod; label: string }[] = [
  { value: 'mpesa', label: 'M-Pesa Buy Goods (KES)' },
  { value: 'card_sandbox', label: 'Card (sandbox checkout)' },
  { value: 'bank_transfer', label: 'Bank transfer request' },
];

export const ServicesView: React.FC<ServicesViewProps> = ({ currentUserProfile }) => {
  const [services, setServices] = useState<ServiceOffering[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);
  const [categoryFilter, setCategoryFilter] = useState<ServiceCategory | 'all'>('all');
  const [selectedService, setSelectedService] = useState<ServiceOffering | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('mpesa');
  const [mpesaPhone, setMpesaPhone] = useState('');
  const [mpesaReceipt, setMpesaReceipt] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState('');

  const loadData = async () => {
    setLoading(true);
    try {
      const [srvSnap, paySnap] = await Promise.all([
        getDocs(query(collection(db, 'services'), where('active', '==', true), limit(30))),
        getDocs(
          query(
            collection(db, 'payments'),
            where('userId', '==', currentUserProfile.userId),
            limit(50)
          )
        ),
      ]);
      setServices(srvSnap.docs.map((d) => d.data() as ServiceOffering));
      const pList = paySnap.docs.map((d) => d.data() as Payment);
      pList.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
      setPayments(pList);
      setLoading(false);
    } catch (err) {
      setLoading(false);
      handleFirestoreError(err, OperationType.LIST, 'services');
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUserProfile.userId]);

  const filtered = services.filter((s) =>
    categoryFilter === 'all' ? true : s.category === categoryFilter
  );

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedService || submitting) return;
    setSubmitting(true);
    const paymentId = `pay_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const refCode = generateShortCode('KP', 6);
    try {
      await setDoc(doc(db, 'payments', paymentId), {
        paymentId,
        userId: currentUserProfile.userId,
        userDisplayName: currentUserProfile.displayName.slice(0, 60),
        serviceId: selectedService.serviceId,
        serviceName: selectedService.name.slice(0, 80),
        amountCents: selectedService.priceCents,
        currency: 'KES',
        paymentMethod,
        ...(mpesaPhone.trim() ? { mpesaPhone: mpesaPhone.trim().slice(0, 20) } : {}),
        ...(mpesaReceipt.trim() ? { mpesaReceipt: mpesaReceipt.trim().toUpperCase().slice(0, 40) } : {}),
        referenceCode: mpesaReceipt.trim() ? mpesaReceipt.trim().toUpperCase().slice(0, 40) : refCode,
        status: 'pending',
        ...(notes.trim() ? { notes: notes.trim().slice(0, 300) } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setSubmitting(false);
      setSelectedService(null);
      setNotes('');
      setMpesaPhone('');
      setMpesaReceipt('');
      setToast(`Payment request submitted for admin confirmation.`);
      await loadData();
    } catch (err) {
      setSubmitting(false);
      handleFirestoreError(err, OperationType.CREATE, `payments/${paymentId}`);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold text-[#050505] tracking-tight mb-1">
            Memberships & Services
          </h1>
          <p className="text-sm text-[#65676B]">
            Current plan:{' '}
            <strong className="text-[#050505] capitalize">{currentUserProfile.membershipTier}</strong>
            {' · '}
            Direct chat unlocks are KSh {CHAT_UNLOCK_KES} (100 bob) per profile for 24 hours via M-Pesa.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-white border border-[#E4E6EB] rounded-xl overflow-x-auto max-w-full">
          {(Object.keys(CATEGORY_LABELS) as (ServiceCategory | 'all')[]).map((cat) => (
            <button
              key={cat}
              onClick={() => setCategoryFilter(cat)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                categoryFilter === cat
                  ? 'bg-[#E7F3FF] text-[#1877F2]'
                  : 'text-[#65676B] hover:bg-[#F0F2F5] hover:text-[#050505]'
              }`}
            >
              {CATEGORY_LABELS[cat]}
            </button>
          ))}
        </div>
      </div>

      {toast && (
        <div className="text-xs font-medium text-[#1877F2] bg-[#E7F3FF] border border-[#1877F2]/20 px-4 py-3 rounded-xl flex items-center justify-between">
          <span>{toast}</span>
          <button onClick={() => setToast('')} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-72 rounded-2xl bg-white border border-[#E4E6EB] animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white border border-[#E4E6EB] rounded-2xl p-10 text-center">
          <p className="text-sm font-semibold text-[#050505] mb-1">No active services available yet</p>
          <p className="text-xs text-[#65676B]">
            Admins can publish membership tiers, express verification, and park playdate passes from the Admin console.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
          {filtered.map((srv) => (
            <article
              key={srv.serviceId}
              className="bg-white border border-[#E4E6EB] rounded-2xl p-6 flex flex-col justify-between shadow-xs"
            >
              <div>
                <p className="text-xs font-semibold text-[#1877F2] mb-1 capitalize">
                  {CATEGORY_LABELS[srv.category]}
                </p>
                <h3 className="font-display text-xl font-bold text-[#050505] mb-2">
                  {srv.name}
                </h3>
                <div className="flex items-baseline gap-1 mb-3 tabular-nums">
                  <span className="text-2xl font-bold text-[#050505]">
                    {formatMoney(srv.priceCents)}
                  </span>
                  <span className="text-xs text-[#65676B]">
                    {srv.billingCycle === 'once' ? 'one-time' : `/ ${srv.billingCycle === 'monthly' ? 'mo' : 'yr'}`}
                  </span>
                </div>
                <p className="text-sm text-[#65676B] leading-relaxed mb-5">
                  {srv.description}
                </p>
                {srv.features.length > 0 && (
                  <ul className="space-y-2 mb-6">
                    {srv.features.map((feat, idx) => (
                      <li key={idx} className="flex items-start gap-2 text-xs text-[#050505]">
                        <Check className="w-3.5 h-3.5 text-[#1877F2] shrink-0 mt-0.5" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <button
                onClick={() => setSelectedService(srv)}
                className="w-full py-2.5 px-4 text-sm font-semibold rounded-lg bg-[#1877F2] text-white hover:bg-[#166FE5] transition-colors cursor-pointer"
              >
                Select & pay
              </button>
            </article>
          ))}
        </div>
      )}

      <ProfilePackages currentUserProfile={currentUserProfile} />

      {/* Payment History Table */}
      <section className="bg-white border border-[#E4E6EB] rounded-2xl overflow-hidden shadow-xs">
        <div className="px-6 py-4 border-b border-[#E4E6EB] flex items-center gap-2.5">
          <Receipt className="w-4 h-4 text-[#1877F2]" />
          <h2 className="font-display text-xl font-bold text-[#050505]">Payment history</h2>
        </div>

        {payments.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#65676B]">
            No payment records yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#E4E6EB] text-left text-xs text-[#65676B] font-semibold bg-[#F0F2F5]/60">
                  <th className="px-6 py-3">Reference</th>
                  <th className="px-6 py-3">Service</th>
                  <th className="px-6 py-3">Method</th>
                  <th className="px-6 py-3">Status</th>
                  <th className="px-6 py-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E6EB]">
                {payments.map((pay) => (
                  <tr key={pay.paymentId} className="hover:bg-[#F0F2F5]/60">
                    <td className="px-6 py-3 font-mono text-xs text-[#65676B] tabular-nums">
                      {pay.referenceCode}
                    </td>
                    <td className="px-6 py-3 font-semibold text-[#050505]">{pay.serviceName}</td>
                    <td className="px-6 py-3 text-xs text-[#65676B] capitalize">
                      {pay.paymentMethod.replace(/_/g, ' ')}
                    </td>
                    <td className="px-6 py-3 text-xs font-semibold capitalize">
                      <span
                        className={
                          pay.status === 'completed'
                            ? 'text-[#1877F2]'
                            : pay.status === 'refunded' || pay.status === 'disputed'
                              ? 'text-[#E41E3F]'
                              : 'text-[#B45309]'
                        }
                      >
                        {pay.status}
                      </span>
                    </td>
                    <td className="px-6 py-3 text-right font-mono text-xs font-semibold text-[#050505] tabular-nums">
                      {formatMoney(pay.amountCents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Checkout Modal */}
      {selectedService && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-[#E4E6EB] rounded-2xl max-w-md w-full p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4 mb-5">
              <div>
                <h3 className="font-display text-2xl font-bold text-[#050505]">
                  {selectedService.name}
                </h3>
                <p className="text-sm text-[#65676B] tabular-nums">
                  Total due: <strong className="text-[#050505]">{formatMoney(selectedService.priceCents, 'KES')}</strong> (KES)
                </p>
              </div>
              <button
                onClick={() => setSelectedService(null)}
                className="p-2 rounded-full text-[#65676B] hover:bg-[#F0F2F5] cursor-pointer"
                aria-label="Close checkout"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCheckout} className="space-y-4">
              <div className="flex items-start gap-2.5 p-3 rounded-lg bg-[#E7F3FF] border border-[#1877F2]/20 text-xs text-[#050505]">
                <ShieldCheck className="w-4 h-4 text-[#1877F2] shrink-0 mt-0.5" />
                <span>
                  Demo/manual payment verification: Till <strong>{MPESA_TILL_NUMBER}</strong> ({MPESA_BUSINESS_NAME}). No automatic card charge happens here — an admin confirms every receipt.
                </span>
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#050505] mb-1.5">Payment method</label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                  className="w-full px-3.5 py-2.5 text-sm bg-[#F0F2F5] border border-[#E4E6EB] rounded-lg text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]/30"
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>

              {paymentMethod === 'mpesa' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#050505] mb-1">M-Pesa phone</label>
                    <input
                      type="tel"
                      value={mpesaPhone}
                      onChange={(e) => setMpesaPhone(e.target.value)}
                      maxLength={20}
                      placeholder="0712345678"
                      className="w-full px-3 py-2 text-sm bg-[#F0F2F5] border border-[#E4E6EB] rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#050505] mb-1">Confirmation code</label>
                    <input
                      type="text"
                      value={mpesaReceipt}
                      onChange={(e) => setMpesaReceipt(e.target.value.toUpperCase())}
                      maxLength={40}
                      placeholder="TKD4X89KLM"
                      className="w-full px-3 py-2 text-sm font-mono uppercase bg-[#F0F2F5] border border-[#E4E6EB] rounded-lg"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-sm font-semibold text-[#050505] mb-1.5">
                  Booking note / preferred date & location (optional)
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  maxLength={300}
                  placeholder="e.g., Requesting Saturday morning Milimani Garden Cafe session in Kisii"
                  className="w-full px-3.5 py-2 text-sm bg-[#F0F2F5] border border-[#E4E6EB] rounded-lg text-[#050505] resize-none focus:outline-none focus:ring-2 focus:ring-[#1877F2]/30"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setSelectedService(null)}
                  className="px-4 py-2 text-sm font-semibold text-[#65676B] hover:text-[#050505] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg bg-[#1877F2] text-white hover:bg-[#166FE5] disabled:opacity-50 cursor-pointer"
                >
                  <CreditCard className="w-4 h-4" />
                  {submitting ? 'Recording...' : `Submit ${formatMoney(selectedService.priceCents)}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

