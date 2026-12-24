import React, { useState } from 'react';
import { X, Lock, Smartphone, ShieldCheck, Clock, CheckCircle2 } from 'lucide-react';
import { doc, getDoc, serverTimestamp, setDoc, Timestamp, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { ChatUnlock, Profile } from '../types';
import { CHAT_UNLOCK_KES, MPESA_BUSINESS_NAME, MPESA_TILL_NUMBER } from '../constants';
import { SafeImage } from './SafeImage';

export interface UnlockableTarget {
  userId: string;
  displayName: string;
  photoUrl: string;
  petLabel?: string;
}

interface ChatUnlockModalProps {
  isOpen: boolean;
  onClose: () => void;
  buyer: Profile;
  target: UnlockableTarget;
  onUnlocked: (unlock: ChatUnlock) => void;
}

export const ChatUnlockModal: React.FC<ChatUnlockModalProps> = ({
  isOpen,
  onClose,
  buyer,
  target,
  onUnlocked,
}) => {
  const [mpesaPhone, setMpesaPhone] = useState('');
  const [mpesaReceipt, setMpesaReceipt] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const normalizePhone = (raw: string) => raw.replace(/\s|-/g, '').trim();
  const normalizeReceipt = (raw: string) => raw.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().trim();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (buyer.userId === target.userId) {
      setError('You cannot buy a chat pass for your own profile.');
      return;
    }

    const cleanPhone = normalizePhone(mpesaPhone);
    const cleanReceipt = normalizeReceipt(mpesaReceipt);

    if (!/^[0-9+]{9,16}$/.test(cleanPhone)) {
      setError('Enter a valid M-Pesa phone number (e.g. 0712345678 or 254712345678).');
      return;
    }
    if (!/^[A-Z0-9]{6,20}$/.test(cleanReceipt)) {
      setError('Enter the M-Pesa confirmation code (6–20 letters/digits, e.g. TKD4X89KLM).');
      return;
    }

    setSubmitting(true);
    const unlockId = `${buyer.userId}_${target.userId}`;
    const unlockRef = doc(db, 'chatUnlocks', unlockId);
    const expiresAt = Timestamp.fromMillis(Date.now() + 24 * 60 * 60 * 1000);
    const safeTargetPhoto = (
      target.photoUrl.startsWith('/src/assets/images/') || target.photoUrl.startsWith('https://')
        ? target.photoUrl
        : buyer.primaryPhotoUrl
    ).slice(0, 1000);

    try {
      const existingSnap = await getDoc(unlockRef);
      if (existingSnap.exists()) {
        const existingData = existingSnap.data() as ChatUnlock;
        if (existingData.status === 'revoked') {
          setSubmitting(false);
          setError('This chat pass was flagged by admin review. Contact support before renewing.');
          return;
        }
        const stillActive =
          existingData.expiresAt &&
          typeof existingData.expiresAt.toMillis === 'function' &&
          existingData.expiresAt.toMillis() > Date.now();
        if (stillActive) {
          setSubmitting(false);
          onUnlocked(existingData);
          onClose();
          return;
        }
        await updateDoc(unlockRef, {
          buyerName: buyer.displayName.slice(0, 60),
          targetName: target.displayName.slice(0, 60),
          targetPhoto: safeTargetPhoto,
          mpesaPhone: cleanPhone,
          mpesaReceipt: cleanReceipt,
          status: 'active',
          createdAt: serverTimestamp(),
          expiresAt,
        });
      } else {
        await setDoc(unlockRef, {
          unlockId,
          buyerId: buyer.userId,
          buyerName: buyer.displayName.slice(0, 60),
          targetUserId: target.userId,
          targetName: target.displayName.slice(0, 60),
          targetPhoto: safeTargetPhoto,
          amountKes: CHAT_UNLOCK_KES,
          currency: 'KES',
          mpesaPhone: cleanPhone,
          mpesaReceipt: cleanReceipt,
          status: 'active',
          createdAt: serverTimestamp(),
          expiresAt,
        });
      }

      const unlockedRecord: ChatUnlock = {
        unlockId,
        buyerId: buyer.userId,
        buyerName: buyer.displayName.slice(0, 60),
        targetUserId: target.userId,
        targetName: target.displayName.slice(0, 60),
        targetPhoto: safeTargetPhoto,
        amountKes: CHAT_UNLOCK_KES,
        currency: 'KES',
        mpesaPhone: cleanPhone,
        mpesaReceipt: cleanReceipt,
        status: 'active',
        expiresAt,
      };
      setSubmitting(false);
      setMpesaPhone('');
      setMpesaReceipt('');
      onUnlocked(unlockedRecord);
      onClose();
    } catch (err) {
      setSubmitting(false);
      setError('Could not unlock chat right now. Confirm your details and try again.');
      handleFirestoreError(err, OperationType.WRITE, `chatUnlocks/${unlockId}`);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Unlock 24-hour chat pass"
    >
      <div className="bg-white border border-[#E4E6EB] rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-12 h-12 rounded-full overflow-hidden border-2 border-[#1877F2] shrink-0">
              <SafeImage
                src={target.photoUrl}
                alt={target.displayName}
                className="w-full h-full object-cover"
              />
            </div>
            <div className="min-w-0">
              <h3 className="text-lg font-bold text-[#050505] truncate">
                Chat with {target.displayName}
              </h3>
              <p className="text-xs text-[#65676B] truncate">
                {target.petLabel || 'Verified Gusii Meet member'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close chat unlock"
            className="p-2 rounded-full text-[#65676B] hover:bg-[#F0F2F5] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="rounded-xl bg-[#E7F3FF] border border-[#1877F2]/25 p-4 flex items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-[#1877F2] flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" />
              24-hour chat pass · this profile only
            </p>
            <p className="text-[11px] text-[#050505]/80 mt-0.5">
              Browsing feeds, photos & profiles is always free.
            </p>
          </div>
          <div className="text-right shrink-0">
            <p className="text-xl font-extrabold text-[#1877F2] leading-none tabular-nums">
              KSh {CHAT_UNLOCK_KES}
            </p>
            <p className="text-[10px] font-semibold text-[#65676B] mt-0.5">100 bob / 1 day</p>
          </div>
        </div>

        <div className="rounded-xl bg-[#F0F2F5] border border-[#E4E6EB] p-3.5 space-y-1.5 text-xs text-[#050505]">
          <p className="font-bold flex items-center gap-1.5 text-[#15803D]">
            <Smartphone className="w-4 h-4" />
            M-Pesa Buy Goods steps (demo verification)
          </p>
          <ol className="list-decimal list-inside space-y-1 text-[#65676B]">
            <li>Open M-Pesa → Lipa na M-Pesa → Buy Goods</li>
            <li>
              Till Number: <strong className="font-mono text-[#050505]">{MPESA_TILL_NUMBER}</strong> ({MPESA_BUSINESS_NAME})
            </li>
            <li>
              Enter Amount: <strong className="text-[#050505]">KSh 100</strong>
            </li>
            <li>Paste your phone number & confirmation code below</li>
          </ol>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-[#050505] mb-1">
              M-Pesa phone number
            </label>
            <input
              type="tel"
              required
              maxLength={16}
              value={mpesaPhone}
              onChange={(e) => setMpesaPhone(e.target.value)}
              placeholder="e.g. 0712345678"
              className="w-full px-3.5 py-2.5 text-sm bg-[#F0F2F5] border border-[#E4E6EB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1877F2]/30"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#050505] mb-1">
              M-Pesa confirmation code
            </label>
            <input
              type="text"
              required
              maxLength={20}
              value={mpesaReceipt}
              onChange={(e) => setMpesaReceipt(e.target.value.toUpperCase())}
              placeholder="e.g. TKD4X89KLM"
              className="w-full px-3.5 py-2.5 text-sm font-mono uppercase bg-[#F0F2F5] border border-[#E4E6EB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1877F2]/30"
            />
          </div>

          <div className="flex items-start gap-2 text-[11px] text-[#65676B] leading-snug">
            <ShieldCheck className="w-4 h-4 text-[#1877F2] shrink-0 mt-0.5" />
            <span>
              This pass unlocks chat strictly with <strong>{target.displayName}</strong> for 24 hours. Admins audit every M-Pesa code and can revoke invalid receipts.
            </span>
          </div>

          {error && (
            <p className="text-xs text-[#E41E3F] bg-[#FEE4E2] px-3 py-2 rounded-lg">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-semibold text-[#65676B] hover:text-[#050505] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 text-sm font-bold rounded-lg bg-[#15803D] hover:bg-[#166534] text-white disabled:opacity-50 cursor-pointer"
            >
              {submitting ? (
                <>
                  <Lock className="w-4 h-4" />
                  Unlocking...
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  Unlock 24h · KSh {CHAT_UNLOCK_KES}
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
