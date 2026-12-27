import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  updateProfile,
  signOut,
  type User,
} from 'firebase/auth';
import { getFirestore, doc, getDocFromServer } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

export const signInWithGoogle = () => signInWithPopup(auth, googleAuthProvider);
export const logOut = () => signOut(auth);

export const hasPasswordProvider = (user: User | null | undefined): boolean =>
  Boolean(user?.providerData?.some((p) => p.providerId === 'password'));

export const signInWithCredentials = async (email: string, password: string): Promise<User> => {
  const cleanEmail = email.trim().toLowerCase();
  const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
  return cred.user;
};

export const registerDriverWithCredentials = async (
  email: string,
  password: string,
  fullName: string,
): Promise<User> => {
  const cleanEmail = email.trim().toLowerCase();
  const cleanName = fullName.trim().slice(0, 120);
  const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
  if (cleanName) {
    await updateProfile(cred.user, { displayName: cleanName }).catch(() => {
      // Non-fatal profile display name update
    });
  }
  await sendEmailVerification(cred.user).catch((err) => {
    console.warn('Could not send verification email automatically:', err);
  });
  return cred.user;
};

export const resendVerificationEmail = async (): Promise<void> => {
  if (!auth.currentUser) {
    throw new Error('No signed-in user to verify.');
  }
  await sendEmailVerification(auth.currentUser);
};

export const requestPasswordReset = async (email: string): Promise<void> => {
  const cleanEmail = email.trim().toLowerCase();
  await sendPasswordResetEmail(auth, cleanEmail);
};

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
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
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function formatUserFriendlyError(error: unknown, isUrdu = false): string {
  const raw = error instanceof Error ? error.message : String(error);
  if (raw.includes('Quota exceeded')) {
    return isUrdu
      ? 'آج کی ڈیٹابیس حد پوری ہو گئی ہے۔ براہِ کرم کل دوبارہ کوشش کریں۔'
      : 'Daily database quota has been reached. Quota resets tomorrow (midnight Pacific).';
  }
  if (raw.includes('permission-denied') || raw.includes('Missing or insufficient permissions')) {
    return isUrdu
      ? 'آپ کو اس عمل کی اجازت نہیں ہے۔ براہِ کرم دوبارہ سائن ان کریں۔'
      : 'You do not have permission for this action. Please sign in with an authorized account.';
  }
  if (raw.includes('offline') || raw.includes('unavailable') || raw.includes('network')) {
    return isUrdu
      ? 'انٹرنیٹ کنکشن دستیاب نہیں ہے۔ براہِ کرم کنکشن چیک کریں۔'
      : 'Network connection is unavailable. Please check your internet and try again.';
  }
  if (raw.includes('popup-closed-by-user')) {
    return isUrdu
      ? 'سائن ان ونڈو بند ہو گئی۔ براہِ کرم دوبارہ کوشش کریں۔'
      : 'Sign-in window was closed before completing.';
  }
  if (
    raw.includes('auth/invalid-credential') ||
    raw.includes('auth/wrong-password') ||
    raw.includes('auth/user-not-found')
  ) {
    return isUrdu
      ? 'ای میل یا پاس ورڈ غلط ہے۔'
      : 'Invalid email or password.';
  }
  if (raw.includes('auth/email-already-in-use')) {
    return isUrdu
      ? 'اس ای میل پر اکاؤنٹ پہلے سے موجود ہے۔ سائن ان کریں یا پاس ورڈ ری سیٹ کریں۔'
      : 'An account with this email already exists. Try signing in or reset your password.';
  }
  if (raw.includes('auth/weak-password')) {
    return isUrdu
      ? 'پاس ورڈ کم از کم 6 حروف کا ہونا چاہیے۔'
      : 'Password must be at least 6 characters.';
  }
  if (raw.includes('auth/invalid-email')) {
    return isUrdu
      ? 'براہِ کرم درست ای میل ایڈریس درج کریں۔'
      : 'Please enter a valid email address.';
  }
  if (raw.includes('auth/too-many-requests')) {
    return isUrdu
      ? 'بہت زیادہ کوششیں کی گئیں۔ براہِ کرم تھوڑی دیر بعد دوبارہ کوشش کریں۔'
      : 'Too many attempts. Please wait a minute and try again.';
  }
  if (raw.includes('auth/operation-not-allowed')) {
    return isUrdu
      ? 'ای میل/پاس ورڈ لاگ ان ابھی فعال نہیں ہے۔ فائر بیس کنسول میں اسے فعال کریں۔'
      : 'Email/Password sign-in is not enabled yet. Enable it in Firebase Console → Authentication → Sign-in method.';
  }
  if (raw.includes('auth/user-disabled')) {
    return isUrdu
      ? 'یہ اکاؤنٹ معطل کر دیا گیا ہے۔ براہِ کرم ایڈمن سے رابطہ کریں۔'
      : 'This account has been disabled. Please contact the administrator.';
  }
  if (
    raw.includes('Only the assigned driver') ||
    raw.includes('Cannot start') ||
    raw.includes('must be CONFIRMED') ||
    raw.includes('already in progress') ||
    raw.includes('Cannot cancel') ||
    raw.includes('Cannot revert') ||
    raw.includes('Booking record no longer exists') ||
    raw.includes('no longer waiting') ||
    raw.includes('no longer open') ||
    raw.includes('already been assigned')
  ) {
    return raw;
  }
  return isUrdu
    ? 'عمل مکمل نہیں ہو سکا۔ براہِ کرم دوبارہ کوشش کریں۔'
    : 'Could not complete the request. Please try again.';
}

let connectionTested = false;
export async function testConnection(): Promise<void> {
  if (connectionTested) return;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'config', 'pilot'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
