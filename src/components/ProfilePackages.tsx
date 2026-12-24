import React, { useEffect, useState } from 'react';
import { auth, db } from '../firebase';
import { doc, onSnapshot } from 'firebase/firestore';
import { Profile } from '../types';

interface Props {
  currentUserProfile: Profile;
}

const packages = [
  { id: 'premium', name: 'Premium', price: 100, detail: '1 profile unlock' },
  { id: 'gold', name: 'Gold', price: 400, detail: '5 profile unlocks' },
  { id: 'weekly_ladies', name: 'Weekly Ladies', price: 1000, detail: '7 days unlimited unlocks + VVIP matching', ladies: true },
  { id: 'monthly_ladies', name: 'Monthly Ladies', price: 2000, detail: '30 days unlimited unlocks + VVIP matching', ladies: true },
  { id: 'vvip', name: 'VVIP', price: 3000, detail: '30 days unlimited profile unlocks' },
];

export const ProfilePackages: React.FC<Props> = ({ currentUserProfile }) => {
  const [phone, setPhone] = useState('');
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [paymentId, setPaymentId] = useState('');

  useEffect(() => {
    if (!paymentId) return;
    return onSnapshot(doc(db, 'payments', paymentId), (snap) => {
      if (!snap.exists()) return;
      const status = snap.data().status;
      if (status === 'completed') {
        setMessage('Payment confirmed. Your package is now active.');
        setBusy(false);
        setPaymentId('');
      } else if (status === 'failed' || status === 'cancelled') {
        setMessage('Payment was not completed. Please try again.');
        setBusy(false);
        setPaymentId('');
      }
    });
  }, [paymentId]);

  const pay = async () => {
    if (!selected || !phone.trim() || busy) {
      setMessage('Enter your M-Pesa phone number.');
      return;
    }
    const user = auth.currentUser;
    if (!user) {
      setMessage('Please sign in again before making payment.');
      return;
    }
    setBusy(true);
    setMessage('Sending STK Push request...');
    try {
      const token = await user.getIdToken();
      const baseUrl = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
      const response = await fetch(`${baseUrl}/api/payments/stk`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ packageId: selected, phone: phone.trim() }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || result.message || 'Could not start payment.');
      if (result.paymentId) setPaymentId(result.paymentId);
      setMessage(result.message || 'STK Push sent. Enter your M-Pesa PIN on your phone and wait for confirmation.');
      if (!result.paymentId) setBusy(false);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Payment request failed.');
      setBusy(false);
    }
  };

  return (
    <section className="mb-8 rounded-2xl border border-[#E4E6EB] bg-white p-5">
      <div className="mb-4">
        <h2 className="text-xl font-bold text-[#050505]">Profile unlock packages</h2>
        <p className="mt-1 text-sm text-gray-600">Pay securely through M-Pesa STK Push.</p>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {packages.filter((item) => !item.ladies || currentUserProfile.gender === 'woman').map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => { setSelected(item.id); setMessage(''); }}
            className={`rounded-xl border p-4 text-left transition ${selected === item.id ? 'border-[#7C3AED] bg-purple-50' : 'border-gray-200 hover:border-purple-300'}`}
          >
            <span className="block font-bold text-gray-900">{item.name}</span>
            <span className="my-2 block text-2xl font-extrabold">KSh {item.price.toLocaleString('en-KE')}</span>
            <span className="text-sm text-gray-600">{item.detail}</span>
          </button>
        ))}
      </div>
      {selected && (
        <div className="mt-5 max-w-md space-y-3">
          <label className="block text-sm font-semibold">M-Pesa phone number</label>
          <input
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            placeholder="07XXXXXXXX or 2547XXXXXXXX"
            className="w-full rounded-xl border border-gray-300 px-4 py-3"
            inputMode="tel"
          />
          <button
            type="button"
            disabled={busy}
            onClick={pay}
            className="w-full rounded-xl bg-[#16A34A] px-5 py-3 font-bold text-white disabled:opacity-50"
          >
            {busy ? 'Waiting for payment...' : `Pay KSh ${packages.find((item) => item.id === selected)?.price.toLocaleString('en-KE')} with M-Pesa`}
          </button>
        </div>
      )}
      {message && <p className="mt-4 text-sm font-medium text-gray-700" role="status">{message}</p>}
    </section>
  );
};
