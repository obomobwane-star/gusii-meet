import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { initializeApp, cert, getApps, getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue, Timestamp } from 'firebase-admin/firestore';

dotenv.config();

const app = express();
app.use(cors({ origin: process.env.FRONTEND_URL?.split(',') || true }));
app.use(express.json());

const required = [
  'FIREBASE_SERVICE_ACCOUNT_JSON',
  'DARAJA_CONSUMER_KEY',
  'DARAJA_CONSUMER_SECRET',
  'MPESA_PASSKEY',
  'MPESA_CALLBACK_URL'
];

const missing = required.filter((key) => !process.env[key]);
if (missing.length) {
  console.warn('Missing environment variables:', missing.join(', '));
}

const serviceAccount = process.env.FIREBASE_SERVICE_ACCOUNT_JSON
  ? JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON)
  : null;

if (serviceAccount && !getApps().length) {
  initializeApp({ credential: cert(serviceAccount) });
}

const db = serviceAccount
  ? getFirestore(getApp(), process.env.FIRESTORE_DATABASE_ID || '(default)')
  : null;

const PACKAGES = {
  premium: { name: 'Premium', amount: 100, type: 'credits', credits: 1 },
  gold: { name: 'Gold', amount: 400, type: 'credits', credits: 5 },
  weekly_ladies: { name: 'Weekly Ladies', amount: 1000, type: 'unlimited', days: 7, ladies: true },
  monthly_ladies: { name: 'Monthly Ladies', amount: 2000, type: 'unlimited', days: 30, ladies: true },
  vvip: { name: 'VVIP', amount: 3000, type: 'unlimited', days: 30 }
};

const SHORT_CODE = '6229510';
const TILL_NUMBER = '8290768';
const DARAJA_BASE = 'https://api.safaricom.co.ke';

function normalizePhone(value) {
  let phone = String(value || '').replace(/\D/g, '');
  if (phone.startsWith('0')) phone = '254' + phone.slice(1);
  if (phone.startsWith('7') || phone.startsWith('1')) phone = '254' + phone;
  if (!/^254[17]\d{8}$/.test(phone)) throw new Error('Enter a valid Kenyan M-Pesa number.');
  return phone;
}

function timestamp() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(new Date());
  const v = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${v.year}${v.month}${v.day}${v.hour}${v.minute}${v.second}`;
}

async function authenticate(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    if (!header.startsWith('Bearer ')) return res.status(401).json({ error: 'Sign in is required.' });
    req.user = await getAuth().verifyIdToken(header.slice(7));
    next();
  } catch {
    res.status(401).json({ error: 'Your session is invalid. Please sign in again.' });
  }
}

async function darajaToken() {
  const credentials = Buffer.from(
    `${process.env.DARAJA_CONSUMER_KEY}:${process.env.DARAJA_CONSUMER_SECRET}`
  ).toString('base64');

  const response = await fetch(`${DARAJA_BASE}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: { Authorization: `Basic ${credentials}` }
  });
  const data = await response.json();
  if (!response.ok || !data.access_token) throw new Error('Could not authenticate with Safaricom.');
  return data.access_token;
}

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'Gusii Meet Payments' });
});

app.post('/api/payments/stk', authenticate, async (req, res) => {
  try {
    const { packageId } = req.body;
    const pack = PACKAGES[packageId];
    if (!pack) return res.status(400).json({ error: 'Invalid package.' });

    const profileSnap = await db.collection('profiles').doc(req.user.uid).get();
    if (!profileSnap.exists) return res.status(404).json({ error: 'Your profile was not found.' });

    const profile = profileSnap.data();
    if (pack.ladies && profile.gender !== 'woman') {
      return res.status(403).json({ error: 'This package is only available to female accounts.' });
    }

    const phone = normalizePhone(req.body.phone);
    const paymentRef = db.collection('payments').doc();
    const now = timestamp();
    const password = Buffer.from(`${SHORT_CODE}${process.env.MPESA_PASSKEY}${now}`).toString('base64');

    await paymentRef.set({
      paymentId: paymentRef.id,
      userId: req.user.uid,
      packageId,
      serviceName: pack.name,
      amountKes: pack.amount,
      amountCents: pack.amount * 100,
      currency: 'KES',
      paymentMethod: 'mpesa',
      mpesaPhone: phone,
      status: 'pending',
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    });

    const token = await darajaToken();
    const response = await fetch(`${DARAJA_BASE}/mpesa/stkpush/v1/processrequest`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        BusinessShortCode: SHORT_CODE,
        Password: password,
        Timestamp: now,
        TransactionType: 'CustomerBuyGoodsOnline',
        Amount: pack.amount,
        PartyA: phone,
        PartyB: TILL_NUMBER,
        PhoneNumber: phone,
        CallBackURL: process.env.MPESA_CALLBACK_URL,
        AccountReference: `GUSIIMEET-${packageId}`,
        TransactionDesc: `${pack.name} package`
      })
    });

    const result = await response.json();
    if (!response.ok || result.ResponseCode !== '0') {
      await paymentRef.update({
        status: 'failed',
        failureReason: result.errorMessage || result.ResponseDescription || 'STK request failed',
        updatedAt: FieldValue.serverTimestamp()
      });
      return res.status(502).json({ error: result.errorMessage || result.ResponseDescription || 'Safaricom rejected the payment request.' });
    }

    await paymentRef.update({
      merchantRequestId: result.MerchantRequestID,
      checkoutRequestId: result.CheckoutRequestID,
      updatedAt: FieldValue.serverTimestamp()
    });

    res.json({
      success: true,
      paymentId: paymentRef.id,
      message: 'STK Push sent. Enter your M-Pesa PIN on your phone to complete payment.'
    });
  } catch (error) {
    console.error('STK error:', error);
    res.status(500).json({ error: error.message || 'Could not start payment.' });
  }
});

app.post('/api/payments/callback', async (req, res) => {
  res.json({ ResultCode: 0, ResultDesc: 'Accepted' });

  try {
    const callback = req.body?.Body?.stkCallback;
    if (!callback?.CheckoutRequestID) return;

    const snapshot = await db.collection('payments')
      .where('checkoutRequestId', '==', callback.CheckoutRequestID)
      .limit(1).get();

    if (snapshot.empty) return;

    const paymentDoc = snapshot.docs[0];
    const payment = paymentDoc.data();

    if (payment.status === 'completed') return;

    if (Number(callback.ResultCode) !== 0) {
      await paymentDoc.ref.update({
        status: 'failed',
        failureReason: callback.ResultDesc || 'Payment was not completed',
        updatedAt: FieldValue.serverTimestamp()
      });
      return;
    }

    const items = callback.CallbackMetadata?.Item || [];
    const metadata = Object.fromEntries(items.map((item) => [item.Name, item.Value]));
    const pack = PACKAGES[payment.packageId];
    const receipt = metadata.MpesaReceiptNumber;
    const amount = Number(metadata.Amount);
    const phone = String(metadata.PhoneNumber || '');

    if (!pack || !receipt || amount !== pack.amount || phone !== payment.mpesaPhone) {
      console.error('Payment callback validation failed:', paymentDoc.id);
      return;
    }

    await db.runTransaction(async (tx) => {
      const fresh = await tx.get(paymentDoc.ref);
      if (fresh.data()?.status === 'completed') return;

      const entitlementRef = db.collection('userEntitlements').doc(payment.userId);
      const entitlementSnap = await tx.get(entitlementRef);
      const existing = entitlementSnap.exists ? entitlementSnap.data() : {};

      const now = Timestamp.now();
      const currentExpiry = existing.expiresAt?.toDate?.() || new Date(0);
      const base = currentExpiry > now.toDate() ? currentExpiry : now.toDate();
      const expiresAt = pack.type === 'unlimited'
        ? Timestamp.fromDate(new Date(base.getTime() + pack.days * 86400000))
        : (existing.expiresAt || null);

      const entitlement = {
        userId: payment.userId,
        packageId: payment.packageId,
        packageName: pack.name,
        unlimited: pack.type === 'unlimited',
        remainingUnlocks: pack.type === 'credits'
          ? Number(existing.remainingUnlocks || 0) + pack.credits
          : null,
        expiresAt,
        ladiesMatching: Boolean(pack.ladies),
        lastPaymentId: paymentDoc.id,
        lastMpesaReceipt: receipt,
        updatedAt: FieldValue.serverTimestamp()
      };

      tx.set(entitlementRef, entitlement, { merge: true });
      tx.update(paymentDoc.ref, {
        status: 'completed',
        mpesaReceipt: receipt,
        mpesaPhone: phone,
        paidAmountKes: amount,
        paidAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      });
    });
  } catch (error) {
    console.error('M-Pesa callback processing error:', error);
  }
});

app.post('/api/unlocks', authenticate, async (req, res) => {
  try {
    const buyerId = req.user.uid;
    const targetId = String(req.body.targetUserId || '');
    if (!targetId || targetId === buyerId) {
      return res.status(400).json({ error: 'Invalid profile to unlock.' });
    }

    const unlockRef = db.collection('chatUnlocks').doc(`${buyerId}_${targetId}`);
    const entitlementRef = db.collection('userEntitlements').doc(buyerId);
    const buyerRef = db.collection('profiles').doc(buyerId);
    const targetRef = db.collection('profiles').doc(targetId);

    const result = await db.runTransaction(async (tx) => {
      const [unlockSnap, entitlementSnap, buyerSnap, targetSnap] = await Promise.all([
        tx.get(unlockRef), tx.get(entitlementRef), tx.get(buyerRef), tx.get(targetRef)
      ]);

      if (!buyerSnap.exists || !targetSnap.exists) throw new Error('Profile not found.');

      const buyer = buyerSnap.data();
      const target = targetSnap.data();
      const entitlement = entitlementSnap.data();

      if (!entitlement) throw new Error('Purchase an unlock package first.');

      const activeUnlock = unlockSnap.exists &&
        unlockSnap.data().status === 'active' &&
        unlockSnap.data().expiresAt?.toDate?.() > new Date();

      if (activeUnlock) return unlockSnap.data();

      const unlimited = entitlement.unlimited === true &&
        entitlement.expiresAt?.toDate?.() > new Date();

      if (!unlimited && Number(entitlement.remainingUnlocks || 0) < 1) {
        throw new Error('Your profile unlock credits are used up or expired. Please buy another package.');
      }

      if (!unlimited) {
        tx.update(entitlementRef, {
          remainingUnlocks: FieldValue.increment(-1),
          updatedAt: FieldValue.serverTimestamp()
        });
      }

      const unlock = {
        unlockId: unlockRef.id,
        buyerId,
        buyerName: buyer.displayName || 'Member',
        targetUserId: targetId,
        targetName: target.displayName || 'Member',
        targetPhoto: target.primaryPhotoUrl || '',
        amountKes: 100,
        currency: 'KES',
        mpesaPhone: entitlement.lastMpesaPhone || '',
        mpesaReceipt: entitlement.lastMpesaReceipt || 'PACKAGE',
        status: 'active',
        createdAt: FieldValue.serverTimestamp(),
        expiresAt: Timestamp.fromDate(new Date(Date.now() + 86400000))
      };

      tx.set(unlockRef, unlock);
      return unlock;
    });

    res.json({ success: true, unlock: result });
  } catch (error) {
    res.status(400).json({ error: error.message || 'Could not unlock this profile.' });
  }
});

app.use(express.static('dist'));
app.get('*', (req, res, next) => { if (req.path.startsWith('/api/')) return next(); res.sendFile('index.html', { root: 'dist' }); });

const port = Number(process.env.PORT || 10000);
app.listen(port, () => console.log(`Gusii Meet payment API listening on ${port}`));


