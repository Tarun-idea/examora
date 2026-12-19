/**
 * Firebase Client SDK Initialization & Helpers
 */
import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged, User as FirebaseUser } from 'firebase/auth';
import { getFirestore, initializeFirestore, doc, getDoc, getDocFromServer, setDoc, onSnapshot, setLogLevel } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

// Silence verbose connection warnings during token service propagation/offline mode
setLogLevel('silent');

// Initialize Firebase App
export const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

// Initialize Auth
export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();
export const cloudSyncAuthProvider = new GoogleAuthProvider();

export const SCOPES = [
  'https://www.googleapis.com/auth/gmail.send',
];

SCOPES.forEach((scope) => {
  googleAuthProvider.addScope(scope);
});

// Flag to indicate if we are in the middle of a sign-in flow.
let isSigningIn = false;
// Cache the access token in memory only (never in localStorage or sessionStorage).
let cachedAccessToken: string | null = null;

export const getCurrentFirebaseUser = (): FirebaseUser | null => {
  return auth.currentUser;
};

export const onFirebaseAuthChange = (
  callback: (user: FirebaseUser | null) => void
): (() => void) => {
  return onAuthStateChanged(auth, callback);
};

// Lightweight Google Sign-In strictly for Firestore Cloud Backup & Restore (no Gmail scope required)
export const signInWithGoogleForCloudSync = async (
  forceSelectAccount = false
): Promise<FirebaseUser> => {
  if (!forceSelectAccount && auth.currentUser && auth.currentUser.emailVerified) {
    return auth.currentUser;
  }
  cloudSyncAuthProvider.setCustomParameters({ prompt: 'select_account' });
  const result = await signInWithPopup(auth, cloudSyncAuthProvider);
  return result.user;
};

// Initialize auth state listener. Call this on app load.
export const initAuth = (
  onAuthSuccess?: (user: FirebaseUser, token: string) => void,
  onAuthFailure?: () => void
) => {
  return onAuthStateChanged(auth, async (user: FirebaseUser | null) => {
    if (user) {
      if (cachedAccessToken) {
        if (onAuthSuccess) onAuthSuccess(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        if (onAuthFailure) onAuthFailure();
      }
    } else {
      cachedAccessToken = null;
      if (onAuthFailure) onAuthFailure();
    }
  });
};

// Must be called directly from a button click or user interaction (no prior awaits)
export const googleSignIn = async (): Promise<{ user: FirebaseUser; accessToken: string } | null> => {
  if (isSigningIn) {
    return null;
  }
  try {
    isSigningIn = true;
    googleAuthProvider.setCustomParameters({ prompt: 'select_account' });
    // Call signInWithPopup synchronously in the first tick of the click handler
    const popupPromise = signInWithPopup(auth, googleAuthProvider);
    const result = await popupPromise;
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Failed to get access token from Google Sign-In');
    }

    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } catch (error: any) {
    const code = error?.code;
    if (
      code === 'auth/popup-closed-by-user' ||
      code === 'auth/cancelled-popup-request' ||
      code === 'auth/popup-blocked'
    ) {
      // Expected user dismissal or browser popup block — handled inline by callers without console error
      throw error;
    }
    console.warn('Google Sign-In failed:', code || error?.message || error);
    throw error;
  } finally {
    isSigningIn = false;
  }
};

export const getCachedAccessToken = (): string | null => {
  return cachedAccessToken;
};

export const getAccessToken = async (): Promise<string | null> => {
  return cachedAccessToken;
};

export const logout = async () => {
  await signOut(auth);
  cachedAccessToken = null;
};

/**
 * Encode RFC 2822 email message to base64url format required by Gmail API
 */
function escapeEmailHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function encodeMimeMessageBase64Url(to: string, subject: string, htmlBody: string): string {
  const safeTo = String(to || '').replace(/[\r\n]+/g, '').trim();
  const safeSubject = String(subject || '').replace(/[\r\n]+/g, ' ').trim();
  const mimeMessage = [
    `To: ${safeTo}`,
    `Subject: =?utf-8?B?${btoa(unescape(encodeURIComponent(safeSubject)))}?=`,
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset="UTF-8"',
    '',
    htmlBody,
  ].join('\r\n');

  return btoa(unescape(encodeURIComponent(mimeMessage)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/**
 * Send an email via the Gmail API (https://gmail.googleapis.com/gmail/v1/users/me/messages/send)
 * Calls googleSignIn() synchronously on the first tick if no token is cached so popups are not blocked.
 */
export async function sendGmailMessage(params: {
  to: string;
  subject: string;
  htmlBody: string;
}): Promise<{ success: boolean; messageId?: string; error?: string }> {
  try {
    let token = cachedAccessToken;
    if (!token) {
      // Trigger popup synchronously before any async work to preserve user gesture activation
      const signInPromise = googleSignIn();
      const signInResult = await signInPromise;
      token = signInResult?.accessToken || null;
    }

    if (!token) {
      return {
        success: false,
        error: 'Google account authorization is required to send emails via Gmail.',
      };
    }

    const raw = encodeMimeMessageBase64Url(params.to, params.subject, params.htmlBody);

    const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ raw }),
    });

    if (response.status === 401 || response.status === 403) {
      cachedAccessToken = null;
      return {
        success: false,
        error: 'Gmail permission was not granted or session expired. Please click Send again and check the Gmail permission box in the Google sign-in window.',
      };
    }

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      return {
        success: false,
        error: errData?.error?.message || `Gmail API error (${response.status})`,
      };
    }

    const data = await response.json();
    return {
      success: true,
      messageId: data.id,
    };
  } catch (err: any) {
    let friendly = err?.message || 'Failed to send email via Gmail.';
    if (
      err?.code === 'auth/popup-closed-by-user' ||
      err?.code === 'auth/cancelled-popup-request'
    ) {
      friendly = 'Google sign-in popup was closed before completing Gmail authorization.';
    } else if (err?.code === 'auth/popup-blocked') {
      friendly =
        'Chrome blocked the Google sign-in popup. Please click the popup-blocked icon in the right side of your Chrome address bar to allow popups, then click Confirm & Send Email again.';
    }
    return {
      success: false,
      error: friendly,
    };
  }
}

export async function sendAdminOtpGmail(
  recipientEmail: string,
  otpCode: string
): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const safeTo = String(recipientEmail || '').replace(/[\r\n]+/g, '').trim();
  const safeEmailHtml = escapeEmailHtml(safeTo);
  const safeOtpHtml = escapeEmailHtml(String(otpCode || '').trim());
  const subject = `ExamFlow Admin Password Reset Code: ${String(otpCode || '').replace(/[\r\n]+/g, '').trim()}`;
  const htmlBody = `
    <div style="font-family: Inter, -apple-system, BlinkMacSystemFont, sans-serif; max-width: 520px; margin: 0 auto; padding: 28px; border-radius: 16px; border: 1px solid #DCE7FF; background-color: #F8FAFF; color: #0B1B3D;">
      <div style="font-size: 22px; font-weight: 900; color: #0052D4; margin-bottom: 8px;">
        ExamFlow Security Verification
      </div>
      <p style="font-size: 14px; color: #4A5E8C; line-height: 1.5; margin-bottom: 20px;">
        You requested a one-time verification code (OTP) to reset your ExamFlow Administrator password for <strong>${safeEmailHtml}</strong>.
      </p>
      <div style="background-color: #FFFFFF; border: 2px solid #0066FF; border-radius: 12px; padding: 18px; text-align: center; margin-bottom: 20px;">
        <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 1px; color: #52658F; font-weight: 700; margin-bottom: 6px;">
          Your 6-Digit Verification Code
        </div>
        <div style="font-size: 32px; font-weight: 900; letter-spacing: 6px; color: #0052D4; font-family: monospace;">
          ${safeOtpHtml}
        </div>
      </div>
      <p style="font-size: 12px; color: #6B7E9E; line-height: 1.5; margin: 0;">
        This code is valid for 10 minutes. Enter this code on the ExamFlow login screen to set your new password.
      </p>
    </div>
  `;

  return sendGmailMessage({
    to: safeTo,
    subject,
    htmlBody,
  });
}

// Initialize Firestore with Database ID from config (auto-detect long polling for iframe/proxy resilience)
const firestoreDatabaseId =
  (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId ||
  'ai-studio-2008-02d43818-3203-4254-81eb-0898309acdc4';

function createFirestoreClient() {
  try {
    return initializeFirestore(
      app,
      { experimentalAutoDetectLongPolling: true },
      firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firestoreDatabaseId);
  }
}

export const db = createFirestoreClient();

// Error logging conforming to Firebase skill
export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

function isTransientFirestoreNetworkError(error: unknown): boolean {
  const msg = (error instanceof Error ? error.message : String(error || '')).toLowerCase();
  const code = String((error as { code?: string })?.code || '').toLowerCase();
  return (
    code === 'unavailable' ||
    code === 'cancelled' ||
    msg.includes('client is offline') ||
    msg.includes('timed out') ||
    msg.includes('token-service-api') ||
    msg.includes('network-request-failed') ||
    msg.includes('failed to fetch') ||
    msg.includes('could not reach cloud firestore backend')
  );
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  // Express /api/state handles live synchronization whenever direct browser-to-Firestore is transiently offline
  if (!isTransientFirestoreNetworkError(error)) {
    console.warn('Firestore Operation Info:', JSON.stringify(errInfo));
  }
  return errInfo;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs = 8000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('Firestore request timed out'));
    }, timeoutMs);
    promise
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

export type FirestoreFetchResult =
  | {
      status: 'found';
      updatedAt: number;
      state: Record<string, any>;
      email: string | null;
    }
  | {
      status: 'empty' | 'permission-denied' | 'offline' | 'error';
      errorMessage: string;
      email: string | null;
    };

export type FirestorePushResult =
  | {
      ok: true;
      updatedAt: number;
      byteLength: number;
      email: string | null;
    }
  | {
      ok: false;
      reason: 'permission-denied' | 'offline' | 'too-large' | 'unauthenticated' | 'error';
      errorMessage: string;
      email: string | null;
    };

function isPermissionDeniedError(error: unknown): boolean {
  const code = String((error as { code?: string })?.code || '').toLowerCase();
  const msg = (error instanceof Error ? error.message : String(error || '')).toLowerCase();
  return code === 'permission-denied' || msg.includes('missing or insufficient permissions');
}

// Test connection on boot per Firebase skill guidelines (non-blocking, bounded timeout)
export async function testFirestoreConnection() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  try {
    await withTimeout(getDocFromServer(doc(db, 'test', 'connection')), 8000);
  } catch (error: any) {
    if (error instanceof Error && error.message.toLowerCase().includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

export async function fetchFirestoreSyncStateDetailed(): Promise<FirestoreFetchResult> {
  const email = auth.currentUser?.email || null;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      status: 'offline',
      errorMessage: 'Browser appears offline. Please check your internet connection.',
      email,
    };
  }
  try {
    const docRef = doc(db, 'examflow_sync', 'live_state');
    let snap;
    try {
      snap = await withTimeout(getDocFromServer(docRef), 10000);
    } catch (serverErr) {
      if (isPermissionDeniedError(serverErr)) {
        throw serverErr;
      }
      if (isTransientFirestoreNetworkError(serverErr)) {
        return {
          status: 'offline',
          errorMessage: 'Could not reach Cloud Firestore right now. Please try again in a moment.',
          email,
        };
      }
      snap = await withTimeout(getDoc(docRef), 5000);
    }
    if (!snap || !snap.exists()) {
      return {
        status: 'empty',
        errorMessage: 'No saved cloud backup document (examflow_sync/live_state) was found in Firestore.',
        email,
      };
    }
    const data = snap.data();
    if (data && typeof data.payloadJson === 'string') {
      const parsed = JSON.parse(data.payloadJson);
      return {
        status: 'found',
        updatedAt: Number(data.updatedAt || Date.now()),
        state: parsed,
        email,
      };
    }
    return {
      status: 'empty',
      errorMessage: 'The Firestore cloud backup document exists but contains no state payload.',
      email,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'examflow_sync/live_state');
    if (isPermissionDeniedError(error)) {
      return {
        status: 'permission-denied',
        errorMessage: email
          ? `Google account "${email}" does not have Firestore Admin read access. Please sign in with the authorized Administrator Google account.`
          : 'Sign-in with the authorized Administrator Google account is required to read Firestore Cloud Backup.',
        email,
      };
    }
    if (isTransientFirestoreNetworkError(error)) {
      return {
        status: 'offline',
        errorMessage: 'Could not reach Cloud Firestore right now. Please try again.',
        email,
      };
    }
    return {
      status: 'error',
      errorMessage: error instanceof Error ? error.message : 'Failed to fetch Firestore Cloud Backup.',
      email,
    };
  }
}

export async function fetchFirestoreSyncState(): Promise<{ updatedAt: number; state: Record<string, any> } | null> {
  const res = await fetchFirestoreSyncStateDetailed();
  if (res.status === 'found') {
    return { updatedAt: res.updatedAt, state: res.state };
  }
  return null;
}

function utf8ByteLength(value: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(value).length;
  }
  return value.length;
}

function buildCompactCloudPayload(stateObj: Record<string, any>): string {
  const firstPass = JSON.stringify(stateObj);
  if (utf8ByteLength(firstPass) <= 940000) return firstPass;

  // Compact oversized inline base64 logos or activity logs if payload approaches Firestore's 1MB limit
  const trimmed: Record<string, any> = {
    ...stateObj,
    activities: Array.isArray(stateObj.activities) ? stateObj.activities.slice(0, 15) : [],
  };
  if (
    trimmed.settings &&
    typeof trimmed.settings.collegeLogoUrl === 'string' &&
    trimmed.settings.collegeLogoUrl.startsWith('data:image/') &&
    trimmed.settings.collegeLogoUrl.length > 8000
  ) {
    trimmed.settings = {
      ...trimmed.settings,
      collegeLogoUrl: '/assets/panimalar-crest.png',
    };
  }
  return JSON.stringify(trimmed);
}

export async function pushFirestoreSyncStateDetailed(
  stateObj: Record<string, any>
): Promise<FirestorePushResult> {
  const email = auth.currentUser?.email || null;
  if (!auth.currentUser || !auth.currentUser.emailVerified) {
    return {
      ok: false,
      reason: 'unauthenticated',
      errorMessage: 'Please sign in with your verified Google Admin account first.',
      email,
    };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      reason: 'offline',
      errorMessage: 'Browser is offline; cloud backup will retry when online.',
      email,
    };
  }
  try {
    const payloadJson = buildCompactCloudPayload(stateObj);
    const payloadBytes = utf8ByteLength(payloadJson);
    if (payloadBytes > 940000) {
      return {
        ok: false,
        reason: 'too-large',
        errorMessage: `Backup payload (${Math.round(payloadBytes / 1024)} KB) exceeds the 940 KB single-document Firestore limit. Use JSON Export Backup to save an offline copy.`,
        email,
      };
    }
    const updatedAt = Date.now();
    const docRef = doc(db, 'examflow_sync', 'live_state');
    await withTimeout(
      setDoc(docRef, {
        updatedAt,
        payloadJson,
      }),
      10000
    );
    return {
      ok: true,
      updatedAt,
      byteLength: payloadBytes,
      email,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'examflow_sync/live_state');
    if (isPermissionDeniedError(error)) {
      return {
        ok: false,
        reason: 'permission-denied',
        errorMessage: email
          ? `Google account "${email}" cannot write to Firestore. Please sign in with the authorized Administrator Google account.`
          : 'Sign-in with the authorized Administrator Google account is required to write to Firestore.',
        email,
      };
    }
    if (isTransientFirestoreNetworkError(error)) {
      return {
        ok: false,
        reason: 'offline',
        errorMessage: 'Cloud Firestore is temporarily unreachable. Please retry.',
        email,
      };
    }
    return {
      ok: false,
      reason: 'error',
      errorMessage: error instanceof Error ? error.message : 'Failed to save cloud backup.',
      email,
    };
  }
}

export async function pushFirestoreSyncState(stateObj: Record<string, any>): Promise<boolean> {
  const res = await pushFirestoreSyncStateDetailed(stateObj);
  return res.ok;
}

export function listenToFirestoreSyncState(
  onReceiveState: (remoteState: Record<string, any>, updatedAt: number) => void
): () => void {
  try {
    const docRef = doc(db, 'examflow_sync', 'live_state');
    return onSnapshot(
      docRef,
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data();
        if (data && typeof data.payloadJson === 'string') {
          try {
            const parsed = JSON.parse(data.payloadJson);
            onReceiveState(parsed, Number(data.updatedAt || Date.now()));
          } catch {
            // ignore malformed JSON
          }
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'examflow_sync/live_state');
      }
    );
  } catch {
    return () => {};
  }
}



