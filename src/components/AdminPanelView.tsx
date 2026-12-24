import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  ShieldAlert,
  CreditCard,
  Layers,
  Plus,
  Check,
  X,
  Trash2,
  Database,
  Clock,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  BillingCycle,
  ChatUnlock,
  Payment,
  Profile,
  SafetyReport,
  ServiceCategory,
  ServiceOffering,
  Verification,
} from '../types';
import {
  formatMoney,
  formatRemainingTime,
  isUnlockActive,
  SEED_SAMPLE_POSTS,
  SEED_SAMPLE_PROFILES,
  SEED_SAMPLE_STORIES,
  SEED_SERVICES,
} from '../constants';
import { SafeImage } from './SafeImage';

interface AdminPanelViewProps {
  adminUid: string;
}

type AdminTab = 'verifications' | 'passes' | 'safety' | 'payments' | 'services';

export const AdminPanelView: React.FC<AdminPanelViewProps> = ({ adminUid }) => {
  const [tab, setTab] = useState<AdminTab>('verifications');
  const [verifications, setVerifications] = useState<Verification[]>([]);
  const [chatUnlocks, setChatUnlocks] = useState<ChatUnlock[]>([]);
  const [profilesMap, setProfilesMap] = useState<Record<string, Profile>>({});
  const [reports, setReports] = useState<SafetyReport[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [services, setServices] = useState<ServiceOffering[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState('');
  const [seeding, setSeeding] = useState(false);

  // Admin review note input per verification
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  // New service form
  const [showServiceForm, setShowServiceForm] = useState(false);
  const [srvName, setSrvName] = useState('');
  const [srvCategory, setSrvCategory] = useState<ServiceCategory>('membership');
  const [srvPriceDollars, setSrvPriceDollars] = useState('500');
  const [srvCycle, setSrvCycle] = useState<BillingCycle>('monthly');
  const [srvDesc, setSrvDesc] = useState('');
  const [srvFeatures, setSrvFeatures] = useState('');

  const loadAll = async () => {
    setLoading(true);
    try {
      const [vSnap, pSnap, rSnap, paySnap, srvSnap, uSnap] = await Promise.all([
        getDocs(query(collection(db, 'verifications'), limit(60))),
        getDocs(query(collection(db, 'profiles'), limit(100))),
        getDocs(query(collection(db, 'reports'), limit(60))),
        getDocs(query(collection(db, 'payments'), limit(60))),
        getDocs(query(collection(db, 'services'), limit(40))),
        getDocs(query(collection(db, 'chatUnlocks'), limit(80))),
      ]);

      setVerifications(vSnap.docs.map((d) => d.data() as Verification));
      const pMap: Record<string, Profile> = {};
      pSnap.docs.forEach((d) => {
        const data = d.data() as Profile;
        pMap[data.userId] = data;
      });
      setProfilesMap(pMap);
      setReports(rSnap.docs.map((d) => d.data() as SafetyReport));
      const payList = paySnap.docs.map((d) => d.data() as Payment);
      payList.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
      setPayments(payList);
      setServices(srvSnap.docs.map((d) => d.data() as ServiceOffering));
      const unlockList = uSnap.docs.map((d) => d.data() as ChatUnlock);
      unlockList.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
      setChatUnlocks(unlockList);
      setLoading(false);
    } catch (err) {
      setLoading(false);
      handleFirestoreError(err, OperationType.LIST, 'admin_panel');
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleSeedStarterData = async () => {
    setSeeding(true);
    try {
      const batch = writeBatch(db);
      for (const sample of SEED_SAMPLE_PROFILES) {
        batch.set(doc(db, 'profiles', sample.userId), {
          ...sample,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      for (const srv of SEED_SERVICES) {
        batch.set(doc(db, 'services', srv.serviceId), {
          ...srv,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      for (const post of SEED_SAMPLE_POSTS) {
        batch.set(doc(db, 'posts', post.postId), {
          ...post,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      const expiresAt = Timestamp.fromMillis(Date.now() + 24 * 60 * 60 * 1000);
      for (const story of SEED_SAMPLE_STORIES) {
        batch.set(doc(db, 'stories', story.storyId), {
          ...story,
          createdAt: serverTimestamp(),
          expiresAt,
        });
      }
      await batch.commit();
      setSeeding(false);
      setToast('Seeded 5 profiles, 5 feed posts, 5 stories, and 4 default services.');
      await loadAll();
    } catch (err) {
      setSeeding(false);
      handleFirestoreError(err, OperationType.WRITE, 'seed_data');
    }
  };

  const handleVerificationDecision = async (
    v: Verification,
    status: 'approved' | 'rejected'
  ) => {
    const adminNote = (reviewNotes[v.userId] || '').trim().slice(0, 300);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'verifications', v.userId), {
        status,
        adminNote: adminNote || (status === 'approved' ? 'Verified by admin.' : 'Please re-submit clearer documentation.'),
        reviewedBy: adminUid,
      });
      if (profilesMap[v.userId]) {
        batch.update(doc(db, 'profiles', v.userId), {
          verificationStatus: status,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      setToast(`${v.displayName} marked as ${status}.`);
      await loadAll();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `verifications/${v.userId}`);
    }
  };

  const handleReportStatus = async (
    r: SafetyReport,
    status: 'investigating' | 'resolved' | 'dismissed',
    suspendTarget = false
  ) => {
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'reports', r.reportId), {
        status,
        adminResolution: suspendTarget
          ? 'Account suspended by admin safety review.'
          : `Marked ${status} by admin.`,
        updatedAt: serverTimestamp(),
      });
      if (suspendTarget && profilesMap[r.reportedUserId]) {
        batch.update(doc(db, 'profiles', r.reportedUserId), {
          accountStatus: 'suspended',
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      setToast(
        suspendTarget
          ? `${r.reportedUserName} suspended and report resolved.`
          : `Report marked as ${status}.`
      );
      await loadAll();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `reports/${r.reportId}`);
    }
  };

  const handleToggleAccountStatus = async (p: Profile) => {
    const next = p.accountStatus === 'active' ? 'suspended' : 'active';
    try {
      await updateDoc(doc(db, 'profiles', p.userId), {
        accountStatus: next,
        updatedAt: serverTimestamp(),
      });
      setToast(`${p.displayName} account is now ${next}.`);
      await loadAll();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `profiles/${p.userId}`);
    }
  };

  const handlePaymentAction = async (
    pay: Payment,
    status: 'completed' | 'refunded' | 'disputed'
  ) => {
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'payments', pay.paymentId), {
        status,
        notes: `Updated to ${status} by admin.`,
        updatedAt: serverTimestamp(),
      });
      if (status === 'completed' && profilesMap[pay.userId]) {
        const lower = pay.serviceName.toLowerCase();
        if (lower.includes('plus')) {
          batch.update(doc(db, 'profiles', pay.userId), {
            membershipTier: 'plus',
            updatedAt: serverTimestamp(),
          });
        } else if (lower.includes('priority')) {
          batch.update(doc(db, 'profiles', pay.userId), {
            membershipTier: 'priority',
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
      setToast(`Payment ${pay.referenceCode} updated to ${status}.`);
      await loadAll();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `payments/${pay.paymentId}`);
    }
  };

  const handleToggleChatUnlock = async (u: ChatUnlock, status: 'active' | 'revoked') => {
    try {
      await updateDoc(doc(db, 'chatUnlocks', u.unlockId), {
        status,
        adminNote: status === 'revoked' ? 'Revoked by admin M-Pesa audit.' : 'Restored by admin.',
      });
      setToast(`Chat pass ${u.mpesaReceipt} marked ${status}.`);
      await loadAll();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `chatUnlocks/${u.unlockId}`);
    }
  };

  const handleCreateService = async (e: React.FormEvent) => {
    e.preventDefault();
    const priceCents = Math.round(Number.parseFloat(srvPriceDollars || '0') * 100);
    if (!Number.isFinite(priceCents) || priceCents < 0 || priceCents > 500000) return;
    const serviceId = `srv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const features = srvFeatures
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 8);
    try {
      await setDoc(doc(db, 'services', serviceId), {
        serviceId,
        name: srvName.trim().slice(0, 80),
        category: srvCategory,
        priceCents,
        billingCycle: srvCycle,
        description: srvDesc.trim().slice(0, 400),
        features,
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setSrvName('');
      setSrvDesc('');
      setSrvFeatures('');
      setShowServiceForm(false);
      setToast('Service created and published.');
      await loadAll();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `services/${serviceId}`);
    }
  };

  const handleToggleService = async (srv: ServiceOffering) => {
    try {
      await updateDoc(doc(db, 'services', srv.serviceId), {
        active: !srv.active,
        updatedAt: serverTimestamp(),
      });
      setToast(`${srv.name} ${!srv.active ? 'activated' : 'paused'}.`);
      await loadAll();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `services/${srv.serviceId}`);
    }
  };

  const handleDeleteService = async (serviceId: string) => {
    try {
      await deleteDoc(doc(db, 'services', serviceId));
      setToast('Service deleted.');
      await loadAll();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `services/${serviceId}`);
    }
  };

  const pendingVerifications = verifications.filter((v) => v.status === 'pending').length;
  const openReports = reports.filter((r) => r.status === 'open' || r.status === 'investigating').length;
  const completedRevenueCents = payments
    .filter((p) => p.status === 'completed')
    .reduce((acc, p) => acc + p.amountCents, 0);
  const pendingPaymentsCount = payments.filter((p) => p.status === 'pending').length;
  const activePassesCount = chatUnlocks.filter((u) => isUnlockActive(u)).length;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold text-[#050505] tracking-tight mb-1">
            Admin Console
          </h1>
          <p className="text-sm text-[#65676B]">
            Approve men & women profile verifications, manage safety reports, confirm payments, and edit platform services.
          </p>
        </div>

        <button
          onClick={handleSeedStarterData}
          disabled={seeding}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg border border-[#1877F2] text-[#1877F2] bg-white hover:bg-[#E7F3FF] whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Database className="w-3.5 h-3.5" />
          {seeding ? 'Seeding...' : 'Seed sample profiles & services'}
        </button>
      </div>

      {toast && (
        <div className="text-xs font-medium text-[#1877F2] bg-[#E7F3FF] border border-[#1877F2]/20 px-4 py-3 rounded-xl flex items-center justify-between">
          <span>{toast}</span>
          <button onClick={() => setToast('')} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E4E6EB] rounded-2xl p-5 shadow-xs">
          <p className="text-xs font-medium text-[#65676B] mb-1">Pending verifications</p>
          <p className="font-display text-3xl font-bold text-[#050505] tabular-nums">
            {pendingVerifications}
          </p>
        </div>
        <div className="bg-white border border-[#E4E6EB] rounded-2xl p-5 shadow-xs">
          <p className="text-xs font-medium text-[#65676B] mb-1">Open safety reports</p>
          <p className="font-display text-3xl font-bold text-[#050505] tabular-nums">
            {openReports}
          </p>
        </div>
        <div className="bg-white border border-[#E4E6EB] rounded-2xl p-5 shadow-xs">
          <p className="text-xs font-medium text-[#65676B] mb-1">Confirmed revenue</p>
          <p className="font-display text-3xl font-bold text-[#1877F2] tabular-nums">
            {formatMoney(completedRevenueCents)}
          </p>
        </div>
        <div className="bg-white border border-[#E4E6EB] rounded-2xl p-5 shadow-xs">
          <p className="text-xs font-medium text-[#65676B] mb-1">Pending payments</p>
          <p className="font-display text-3xl font-bold text-[#050505] tabular-nums">
            {pendingPaymentsCount}
          </p>
        </div>
      </div>

      {/* Segmented Admin Tabs */}
      <div className="flex items-center gap-1 p-1 bg-white border border-[#E4E6EB] rounded-xl overflow-x-auto max-w-fit">
        {(
          [
            ['verifications', 'Verifications', ShieldCheck],
            ['passes', `100 bob Passes (${activePassesCount})`, Clock],
            ['safety', 'Safety & Reports', ShieldAlert],
            ['payments', 'Payments', CreditCard],
            ['services', 'Services', Layers],
          ] as [AdminTab, string, React.ElementType][]
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === key
                ? 'bg-[#E7F3FF] text-[#1877F2]'
                : 'text-[#65676B] hover:bg-[#F0F2F5] hover:text-[#050505]'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="h-64 rounded-2xl bg-white border border-[#E4E6EB] animate-pulse" />
      ) : tab === 'verifications' ? (
        <div className="bg-white border border-[#E4E6EB] rounded-2xl overflow-hidden shadow-xs">
          <div className="px-6 py-4 border-b border-[#E4E6EB]">
            <h2 className="font-display text-xl font-bold text-[#050505]">
              Profile verification queue (women & men)
            </h2>
          </div>
          {verifications.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#65676B]">
              No verification submissions yet.
            </div>
          ) : (
            <div className="divide-y divide-[#E4E6EB]">
              {verifications.map((v) => (
                <div key={v.userId} className="p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="flex items-start gap-4">
                    {v.selfiePhotoUrl && (
                      <a
                        href={v.selfiePhotoUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="w-16 h-16 rounded-xl overflow-hidden border border-[#E4E6EB] shrink-0 block"
                        title="Open live selfie with pet"
                      >
                        <SafeImage
                          src={v.selfiePhotoUrl}
                          alt={`${v.displayName} verification selfie`}
                          className="w-full h-full object-cover"
                        />
                      </a>
                    )}
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-bold text-[#050505]">{v.displayName}</span>
                        <span className="text-[#65676B]">·</span>
                        <span className="text-xs capitalize text-[#65676B]">{v.gender}</span>
                        <span className="text-[#65676B]">·</span>
                        <span
                          className={`text-xs font-semibold capitalize ${
                            v.status === 'approved'
                              ? 'text-[#1877F2]'
                              : v.status === 'rejected'
                                ? 'text-[#E41E3F]'
                                : 'text-[#B45309]'
                          }`}
                        >
                          {v.status}
                        </span>
                      </div>
                      <p className="text-xs text-[#65676B] font-mono tabular-nums">
                        ID: {v.idType.replace(/_/g, ' ')} ending {v.idLast4} · Pose code: {v.poseCode}
                      </p>
                      <p className="text-xs text-[#65676B]">
                        Age 18+ confirmed · Pet photo attested · {v.selfiePhotoUrl ? 'Selfie attached' : 'No selfie attached'}
                        {v.notes ? ` · Note: "${v.notes}"` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                    <input
                      type="text"
                      value={reviewNotes[v.userId] || ''}
                      onChange={(e) =>
                        setReviewNotes((prev) => ({ ...prev, [v.userId]: e.target.value }))
                      }
                      placeholder="Reviewer note..."
                      maxLength={300}
                      className="px-3 py-1.5 text-xs bg-[#F0F2F5] border border-[#E4E6EB] rounded-lg w-full sm:w-48 focus:outline-none focus:ring-2 focus:ring-[#1877F2]/30"
                    />
                    <button
                      onClick={() => handleVerificationDecision(v, 'approved')}
                      className="inline-flex items-center justify-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#1877F2] text-white hover:bg-[#166FE5] cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" /> Approve
                    </button>
                    <button
                      onClick={() => handleVerificationDecision(v, 'rejected')}
                      className="inline-flex items-center justify-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#E41E3F] text-[#E41E3F] hover:bg-[#E41E3F]/8 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" /> Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : tab === 'passes' ? (
        <div className="bg-white border border-[#E4E6EB] rounded-2xl overflow-hidden shadow-xs">
          <div className="px-6 py-4 border-b border-[#E4E6EB]">
            <h2 className="font-display text-xl font-bold text-[#050505]">
              KSh 100 (24-hour) chat unlock audit
            </h2>
            <p className="text-xs text-[#65676B]">
              Every M-Pesa confirmation code unlocking a single profile for 24 hours. Revoke invalid receipts immediately.
            </p>
          </div>
          {chatUnlocks.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#65676B]">
              No chat unlock passes recorded yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#E4E6EB] text-left text-xs font-semibold text-[#65676B] bg-[#F0F2F5]/60">
                    <th className="px-6 py-3">Buyer</th>
                    <th className="px-6 py-3">Unlocked Profile</th>
                    <th className="px-6 py-3">M-Pesa</th>
                    <th className="px-6 py-3">Remaining</th>
                    <th className="px-6 py-3">Status</th>
                    <th className="px-6 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E6EB]">
                  {chatUnlocks.map((u) => {
                    const active = isUnlockActive(u);
                    return (
                      <tr key={u.unlockId} className="hover:bg-[#F0F2F5]/40">
                        <td className="px-6 py-3 font-semibold text-[#050505]">{u.buyerName}</td>
                        <td className="px-6 py-3 text-xs text-[#050505]">{u.targetName}</td>
                        <td className="px-6 py-3 font-mono text-xs text-[#65676B]">
                          {u.mpesaReceipt} · {u.mpesaPhone}
                        </td>
                        <td className="px-6 py-3 text-xs tabular-nums text-[#65676B]">
                          {u.status === 'revoked' ? 'Revoked' : formatRemainingTime(u.expiresAt)}
                        </td>
                        <td className="px-6 py-3 text-xs font-semibold capitalize">
                          <span className={active ? 'text-[#15803D]' : 'text-[#E41E3F]'}>
                            {active ? 'active' : u.status === 'revoked' ? 'revoked' : 'expired'}
                          </span>
                        </td>
                        <td className="px-6 py-3 text-right">
                          {u.status === 'active' ? (
                            <button
                              onClick={() => handleToggleChatUnlock(u, 'revoked')}
                              className="text-xs font-semibold text-[#E41E3F] hover:underline cursor-pointer"
                            >
                              Revoke
                            </button>
                          ) : (
                            <button
                              onClick={() => handleToggleChatUnlock(u, 'active')}
                              className="text-xs font-semibold text-[#1877F2] hover:underline cursor-pointer"
                            >
                              Restore
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : tab === 'safety' ? (
        <div className="space-y-6">
          <div className="bg-white border border-[#E4E6EB] rounded-2xl overflow-hidden shadow-xs">
            <div className="px-6 py-4 border-b border-[#E4E6EB]">
              <h2 className="font-display text-xl font-bold text-[#050505]">
                Safety reports
              </h2>
            </div>
            {reports.length === 0 ? (
              <div className="p-8 text-center text-sm text-[#65676B]">No safety reports submitted.</div>
            ) : (
              <div className="divide-y divide-[#E4E6EB]">
                {reports.map((r) => (
                  <div key={r.reportId} className="p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <p className="text-sm font-bold text-[#050505]">
                        {r.reportedUserName}{' '}
                        <span className="font-normal text-xs text-[#65676B]">
                          reported by {r.reporterName} · {r.category.replace(/_/g, ' ')} ·{' '}
                          <span className="capitalize font-semibold">{r.status}</span>
                        </span>
                      </p>
                      <p className="text-xs text-[#65676B] max-w-2xl">{r.details}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        onClick={() => handleReportStatus(r, 'investigating')}
                        className="px-3 py-1.5 text-xs font-semibold border border-[#E4E6EB] rounded-lg hover:bg-[#F0F2F5] cursor-pointer"
                      >
                        Investigate
                      </button>
                      <button
                        onClick={() => handleReportStatus(r, 'resolved')}
                        className="px-3 py-1.5 text-xs font-semibold bg-[#1877F2] text-white rounded-lg hover:bg-[#166FE5] cursor-pointer"
                      >
                        Resolve
                      </button>
                      <button
                        onClick={() => handleReportStatus(r, 'resolved', true)}
                        className="px-3 py-1.5 text-xs font-semibold bg-[#E41E3F] text-white rounded-lg hover:bg-[#C91A37] cursor-pointer"
                      >
                        Suspend user
                      </button>
                      <button
                        onClick={() => handleReportStatus(r, 'dismissed')}
                        className="px-3 py-1.5 text-xs font-semibold text-[#65676B] hover:text-[#050505] cursor-pointer"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white border border-[#E4E6EB] rounded-2xl overflow-hidden shadow-xs">
            <div className="px-6 py-4 border-b border-[#E4E6EB]">
              <h2 className="font-display text-xl font-bold text-[#050505]">
                Directory & account status
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#E4E6EB] text-left text-xs font-semibold text-[#65676B] bg-[#F0F2F5]/60">
                    <th className="px-6 py-3">Member</th>
                    <th className="px-6 py-3">Pet</th>
                    <th className="px-6 py-3">Verification</th>
                    <th className="px-6 py-3">Account</th>
                    <th className="px-6 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E6EB]">
                  {Object.values(profilesMap).map((p) => (
                    <tr key={p.userId} className="hover:bg-[#F0F2F5]/40">
                      <td className="px-6 py-3 font-semibold text-[#050505]">
                        {p.displayName} ({p.age})
                      </td>
                      <td className="px-6 py-3 text-xs text-[#65676B]">
                        {p.petName} · {p.petBreed}
                      </td>
                      <td className="px-6 py-3 text-xs capitalize text-[#65676B]">
                        {p.verificationStatus}
                      </td>
                      <td
                        className={`px-6 py-3 text-xs font-semibold capitalize ${
                          p.accountStatus === 'active' ? 'text-[#1877F2]' : 'text-[#E41E3F]'
                        }`}
                      >
                        {p.accountStatus}
                      </td>
                      <td className="px-6 py-3 text-right">
                        <button
                          onClick={() => handleToggleAccountStatus(p)}
                          className="text-xs font-semibold text-[#65676B] hover:text-[#050505] underline underline-offset-4 cursor-pointer"
                        >
                          {p.accountStatus === 'active' ? 'Suspend' : 'Restore'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : tab === 'payments' ? (
        <div className="bg-white border border-[#E4E6EB] rounded-2xl overflow-hidden shadow-xs">
          <div className="px-6 py-4 border-b border-[#E4E6EB]">
            <h2 className="font-display text-xl font-bold text-[#050505]">
              Payments ledger
            </h2>
          </div>
          {payments.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#65676B]">No payment records yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#E4E6EB] text-left text-xs font-semibold text-[#65676B] bg-[#F0F2F5]/60">
                    <th className="px-6 py-3">Ref</th>
                    <th className="px-6 py-3">Member</th>
                    <th className="px-6 py-3">Service</th>
                    <th className="px-6 py-3 text-right">Amount</th>
                    <th className="px-6 py-3">Status</th>
                    <th className="px-6 py-3 text-right">Manage</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E6EB]">
                  {payments.map((pay) => (
                    <tr key={pay.paymentId} className="hover:bg-[#F0F2F5]/40">
                      <td className="px-6 py-3 font-mono text-xs text-[#65676B] tabular-nums">
                        {pay.referenceCode}
                      </td>
                      <td className="px-6 py-3 font-semibold text-[#050505]">
                        {pay.userDisplayName}
                      </td>
                      <td className="px-6 py-3 text-xs text-[#65676B]">{pay.serviceName}</td>
                      <td className="px-6 py-3 text-right font-mono text-xs font-semibold text-[#050505] tabular-nums">
                        {formatMoney(pay.amountCents)}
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
                      <td className="px-6 py-3 text-right space-x-2 whitespace-nowrap">
                        {pay.status !== 'completed' && (
                          <button
                            onClick={() => handlePaymentAction(pay, 'completed')}
                            className="text-xs font-semibold text-[#1877F2] hover:underline cursor-pointer"
                          >
                            Confirm
                          </button>
                        )}
                        {pay.status !== 'refunded' && (
                          <button
                            onClick={() => handlePaymentAction(pay, 'refunded')}
                            className="text-xs font-semibold text-[#E41E3F] hover:underline cursor-pointer"
                          >
                            Refund
                          </button>
                        )}
                        {pay.status !== 'disputed' && (
                          <button
                            onClick={() => handlePaymentAction(pay, 'disputed')}
                            className="text-xs text-[#65676B] hover:underline cursor-pointer"
                          >
                            Dispute
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xl font-bold text-[#050505]">
              Platform services & pricing
            </h2>
            <button
              onClick={() => setShowServiceForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#1877F2] text-white hover:bg-[#166FE5] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add service
            </button>
          </div>

          {showServiceForm && (
            <form
              onSubmit={handleCreateService}
              className="bg-white border border-[#E4E6EB] rounded-2xl p-6 space-y-4 shadow-xs"
            >
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <input
                  type="text"
                  required
                  value={srvName}
                  onChange={(e) => setSrvName(e.target.value)}
                  maxLength={80}
                  placeholder="Service name"
                  className="sm:col-span-2 px-3 py-2 text-sm bg-[#F0F2F5] border border-[#E4E6EB] rounded-lg"
                />
                <select
                  value={srvCategory}
                  onChange={(e) => setSrvCategory(e.target.value as ServiceCategory)}
                  className="px-3 py-2 text-sm bg-[#F0F2F5] border border-[#E4E6EB] rounded-lg"
                >
                  <option value="membership">Membership</option>
                  <option value="verification">Verification</option>
                  <option value="playdate_pass">Playdate pass</option>
                  <option value="safety">Safety</option>
                </select>
                <input
                  type="number"
                  step="1"
                  min="0"
                  required
                  value={srvPriceDollars}
                  onChange={(e) => setSrvPriceDollars(e.target.value)}
                  placeholder="Price KES"
                  className="px-3 py-2 text-sm bg-[#F0F2F5] border border-[#E4E6EB] rounded-lg tabular-nums"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <select
                  value={srvCycle}
                  onChange={(e) => setSrvCycle(e.target.value as BillingCycle)}
                  className="px-3 py-2 text-sm bg-[#F0F2F5] border border-[#E4E6EB] rounded-lg"
                >
                  <option value="once">One-time</option>
                  <option value="monthly">Monthly</option>
                  <option value="yearly">Yearly</option>
                </select>
                <input
                  type="text"
                  value={srvFeatures}
                  onChange={(e) => setSrvFeatures(e.target.value)}
                  placeholder="Features (comma separated)"
                  className="sm:col-span-2 px-3 py-2 text-sm bg-[#F0F2F5] border border-[#E4E6EB] rounded-lg"
                />
              </div>
              <textarea
                rows={2}
                required
                value={srvDesc}
                onChange={(e) => setSrvDesc(e.target.value)}
                maxLength={400}
                placeholder="Service description..."
                className="w-full px-3 py-2 text-sm bg-[#F0F2F5] border border-[#E4E6EB] rounded-lg resize-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowServiceForm(false)}
                  className="px-4 py-2 text-xs font-semibold text-[#65676B] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#1877F2] text-white hover:bg-[#166FE5] cursor-pointer"
                >
                  Publish service
                </button>
              </div>
            </form>
          )}

          <div className="bg-white border border-[#E4E6EB] rounded-2xl overflow-hidden shadow-xs">
            {services.length === 0 ? (
              <div className="p-8 text-center text-sm text-[#65676B]">
                No services configured yet. Add one above or seed defaults.
              </div>
            ) : (
              <div className="divide-y divide-[#E4E6EB]">
                {services.map((srv) => (
                  <div
                    key={srv.serviceId}
                    className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div>
                      <p className="text-sm font-bold text-[#050505]">
                        {srv.name}{' '}
                        <span className="font-mono text-xs font-normal text-[#65676B] tabular-nums">
                          · {formatMoney(srv.priceCents)} ({srv.billingCycle})
                        </span>
                      </p>
                      <p className="text-xs text-[#65676B]">{srv.description}</p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <button
                        onClick={() => handleToggleService(srv)}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer ${
                          srv.active
                            ? 'border-[#1877F2] text-[#1877F2] bg-[#E7F3FF]'
                            : 'border-[#E4E6EB] text-[#65676B]'
                        }`}
                      >
                        {srv.active ? 'Active' : 'Paused'}
                      </button>
                      <button
                        onClick={() => handleDeleteService(srv.serviceId)}
                        aria-label="Delete service"
                        className="p-2 text-[#65676B] hover:text-[#E41E3F] cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
