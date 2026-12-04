import { initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  linkWithPopup,
  onAuthStateChanged,
  reauthenticateWithPopup,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  initializeFirestore,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import firebaseJson from '../../firebase.json';
import type {
  ChatMessage,
  CodingProject,
  Conversation,
  ExecutionPlan,
  GeneratedArtifact,
  ProjectFile,
  PublishedSite,
  UserPreferences,
  UserProfile,
} from '../types/luna';

const app = initializeApp(firebaseConfig);
const firestoreDatabaseId =
  (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId ||
  (firebaseJson as { firestore?: { database?: string } }).firestore?.database;

function createFirestoreInstance() {
  const settings =
    typeof window !== 'undefined' ? { experimentalForceLongPolling: true } : {};
  try {
    return firestoreDatabaseId
      ? initializeFirestore(app, settings, firestoreDatabaseId)
      : initializeFirestore(app, settings);
  } catch {
    return firestoreDatabaseId ? getFirestore(app, firestoreDatabaseId) : getFirestore(app);
  }
}

export const db = createFirestoreInstance();
export const auth = getAuth(app);

export const DEFAULT_PREFERENCES: UserPreferences = {
  theme: 'system',
  language: 'en',
  defaultModel: 'gemini-3.1-flash-lite',
  responseStyle: 'balanced',
  voiceName: 'Kore',
  voiceSpeed: 1.0,
  notificationsEnabled: true,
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
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function logFirestoreError(error: unknown, operationType: OperationType, path: string | null): void {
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
  console.error('Firestore Error: ', JSON.stringify(errInfo));
}

function toTimestampMillis(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (typeof val === 'object' && val !== null && 'toMillis' in val && typeof (val as { toMillis: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (typeof val === 'object' && val !== null && 'seconds' in val) {
    return Number((val as { seconds: number }).seconds) * 1000;
  }
  return 0;
}

/**
 * Recursively strips `undefined` and flattens nested arrays (which Firestore prohibits)
 * into `{ items: [...] }` wrapper objects so Firestore writes never fail.
 */
export function sanitizeForFirestore<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => {
        if (Array.isArray(item)) {
          return { cells: sanitizeForFirestore(item) };
        }
        return sanitizeForFirestore(item);
      }) as unknown as T;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = sanitizeForFirestore(v);
      }
    }
    return out as T;
  }
  return value;
}

async function testConnection() {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await getDocFromServer(doc(db, 'test', 'connection'));
      return;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (msg.includes('the client is offline')) {
        if (attempt === 0) {
          await new Promise((resolve) => setTimeout(resolve, 1200));
          continue;
        }
        console.error('Please check your Firebase configuration.');
      }
      return;
    }
  }
}
testConnection();

export function makeSafeId(prefix = 'id'): string {
  const raw =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/[^a-zA-Z0-9_-]/g, '')
      : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${raw}`.slice(0, 64);
}

export const SCOPES = [
  'https://www.googleapis.com/auth/presentations',
  'https://www.googleapis.com/auth/drive.file',
] as const;

let cachedAccessToken: string | null = null;
let lastSignedInUid: string | null = null;
let isGooglePopupActive = false;
const tokenListeners = new Set<(connected: boolean) => void>();

function setCachedAccessToken(token: string | null): void {
  cachedAccessToken = token;
  const connected = Boolean(token);
  tokenListeners.forEach((cb) => {
    try {
      cb(connected);
    } catch {
      // Ignore subscriber errors
    }
  });
}

export function getGoogleAccessToken(): string | null {
  return cachedAccessToken;
}

export function hasGoogleSlidesAccess(): boolean {
  return Boolean(cachedAccessToken);
}

export function clearGoogleAccessToken(): void {
  setCachedAccessToken(null);
}

export function subscribeGoogleTokenStatus(cb: (connected: boolean) => void): () => void {
  tokenListeners.add(cb);
  return () => {
    tokenListeners.delete(cb);
  };
}

onAuthStateChanged(auth, (user) => {
  if (!user) {
    lastSignedInUid = null;
    if (!isGooglePopupActive) {
      setCachedAccessToken(null);
    }
    return;
  }
  if (lastSignedInUid && lastSignedInUid !== user.uid && !isGooglePopupActive) {
    setCachedAccessToken(null);
  }
  lastSignedInUid = user.uid;
});

function buildGoogleProvider(options?: {
  includeSlidesScopes?: boolean;
  loginHint?: string | null;
  prompt?: string;
}): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  if (options?.includeSlidesScopes !== false) {
    SCOPES.forEach((scope) => provider.addScope(scope));
  }
  const customParams: Record<string, string> = {
    include_granted_scopes: 'true',
  };
  if (options?.loginHint) {
    customParams.login_hint = options.loginHint;
  }
  if (options?.prompt) {
    customParams.prompt = options.prompt;
  }
  provider.setCustomParameters(customParams);
  return provider;
}

export function formatGoogleAuthError(err: unknown, fallback = 'Google sign-in failed.'): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const msg = err instanceof Error ? err.message : fallback;
  const combined = `${code} ${msg}`;

  if (combined.includes('auth/popup-closed-by-user')) {
    return 'Google sign-in window was closed before completing.';
  }
  if (combined.includes('auth/cancelled-popup-request')) {
    return 'Another sign-in window is already open or was cancelled. Please try again.';
  }
  if (combined.includes('auth/popup-blocked')) {
    return 'Your browser blocked the Google sign-in popup. Allow popups for this site and try again.';
  }
  if (combined.includes('auth/unauthorized-domain')) {
    return 'This domain is not authorized for Google Sign-In in Firebase Authentication settings.';
  }
  if (combined.includes('auth/user-mismatch')) {
    const email = auth.currentUser?.email;
    return email
      ? `Please select the same Google account (${email}) you are signed in with to continue to Google Slides.`
      : 'Please select the same Google account you are signed in with to continue to Google Slides.';
  }
  if (combined.includes('auth/account-exists-with-different-credential')) {
    return 'An account already exists with this email using email & password. Sign in with email first, then connect Google Slides.';
  }
  if (combined.includes('auth/operation-not-allowed')) {
    return 'Google Sign-In is disabled in Firebase Console (Authentication → Sign-in method → Google).';
  }
  if (combined.includes('auth/network-request-failed')) {
    return 'Network error while connecting to Google. Please check your connection and try again.';
  }
  if (combined.includes('auth/internal-error')) {
    return 'Google Sign-In hit a temporary popup error. Make sure third-party cookies and popups are allowed, then try again.';
  }
  return msg || fallback;
}

export async function signInWithGoogle(): Promise<User> {
  isGooglePopupActive = true;
  try {
    const provider = buildGoogleProvider({
      includeSlidesScopes: true,
      prompt: 'select_account',
    });
    const cred = await signInWithPopup(auth, provider);
    lastSignedInUid = cred.user.uid;
    const credential = GoogleAuthProvider.credentialFromResult(cred);
    if (credential?.accessToken) {
      setCachedAccessToken(credential.accessToken);
    }
    return cred.user;
  } finally {
    isGooglePopupActive = false;
  }
}

export async function connectGoogleSlides(): Promise<string> {
  if (cachedAccessToken) {
    return cachedAccessToken;
  }

  isGooglePopupActive = true;
  try {
    const currentUser = auth.currentUser;
    let cred;

    if (currentUser) {
      const hasGoogleProvider = currentUser.providerData.some(
        (p) => p.providerId === 'google.com',
      );
      const currentEmail =
        currentUser.email ||
        currentUser.providerData.find((p) => Boolean(p.email))?.email ||
        null;

      if (hasGoogleProvider) {
        const provider = buildGoogleProvider({
          includeSlidesScopes: true,
          loginHint: currentEmail,
          prompt: 'consent',
        });
        try {
          cred = await reauthenticateWithPopup(currentUser, provider);
        } catch (err) {
          const code =
            typeof err === 'object' && err !== null && 'code' in err
              ? String((err as { code?: unknown }).code || '')
              : '';
          if (code === 'auth/user-mismatch') {
            throw new Error(
              currentEmail
                ? `Please continue with the same Google account (${currentEmail}) to connect Google Slides.`
                : 'Please continue with your signed-in Google account to connect Google Slides.',
            );
          }
          if (code === 'auth/operation-not-supported-in-this-environment') {
            cred = await signInWithPopup(auth, provider);
          } else {
            throw err;
          }
        }
      } else {
        const provider = buildGoogleProvider({
          includeSlidesScopes: true,
          loginHint: currentEmail,
          prompt: currentEmail ? 'consent' : 'select_account',
        });
        try {
          cred = await linkWithPopup(currentUser, provider);
        } catch (err) {
          const code =
            typeof err === 'object' && err !== null && 'code' in err
              ? String((err as { code?: unknown }).code || '')
              : '';
          if (code === 'auth/provider-already-linked') {
            cred = await reauthenticateWithPopup(currentUser, provider);
          } else if (
            code === 'auth/credential-already-in-use' ||
            code === 'auth/email-already-in-use'
          ) {
            cred = await signInWithPopup(auth, provider);
          } else {
            throw err;
          }
        }
      }
    } else {
      const provider = buildGoogleProvider({
        includeSlidesScopes: true,
        prompt: 'select_account',
      });
      cred = await signInWithPopup(auth, provider);
    }

    lastSignedInUid = cred.user.uid;
    const credential = GoogleAuthProvider.credentialFromResult(cred);
    const token = credential?.accessToken;
    if (!token) {
      throw new Error(
        'Google Slides & Drive permission was not granted. Please allow access when prompted and try again.',
      );
    }
    setCachedAccessToken(token);
    return token;
  } finally {
    isGooglePopupActive = false;
  }
}

export async function registerWithEmail(
  email: string,
  password: string,
  displayName: string,
): Promise<User> {
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  if (displayName.trim()) {
    await updateProfile(cred.user, { displayName: displayName.trim().slice(0, 120) });
  }
  await sendEmailVerification(cred.user);
  return cred.user;
}

export async function loginWithEmail(email: string, password: string): Promise<User> {
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  return cred.user;
}

export async function resetPassword(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}

export async function logoutUser(): Promise<void> {
  setCachedAccessToken(null);
  await signOut(auth);
}

export async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) return { 'Content-Type': 'application/json' };
  const token = await user.getIdToken();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

export async function ensureUserProfile(user: User): Promise<UserProfile> {
  if (!user.emailVerified) {
    return {
      uid: user.uid,
      email: user.email || '',
      displayName: user.displayName || user.email?.split('@')[0] || 'User',
      photoURL: user.photoURL || undefined,
      role: 'user',
      preferences: DEFAULT_PREFERENCES,
    };
  }

  const userPath = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }
    const profile: UserProfile = {
      uid: user.uid,
      email: (user.email || 'user@luna.local').slice(0, 256),
      displayName: (user.displayName || user.email?.split('@')[0] || 'LUNA User').slice(0, 120),
      ...(user.photoURL ? { photoURL: user.photoURL.slice(0, 1024) } : {}),
      role: 'user',
      preferences: DEFAULT_PREFERENCES,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, profile);
    return profile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function saveUserPreferences(
  uid: string,
  preferences: UserPreferences,
  displayName?: string,
): Promise<void> {
  const userPath = `users/${uid}`;
  try {
    const payload: Record<string, unknown> = {
      preferences: sanitizeForFirestore(preferences),
      updatedAt: serverTimestamp(),
    };
    if (displayName && displayName.trim()) {
      payload.displayName = displayName.trim().slice(0, 120);
    }
    await updateDoc(doc(db, 'users', uid), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, userPath);
  }
}

export function subscribeConversations(
  uid: string,
  onData: (items: Conversation[]) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  const path = 'conversations';
  const q = query(collection(db, 'conversations'), where('userId', '==', uid), limit(60));
  return onSnapshot(
    q,
    (snap) => {
      const sorted = snap.docs
        .map((d) => d.data({ serverTimestamps: 'estimate' }) as Conversation)
        .sort((a, b) => toTimestampMillis(b.updatedAt) - toTimestampMillis(a.updatedAt));
      onData(sorted);
    },
    (error) => {
      logFirestoreError(error, OperationType.LIST, path);
      if (onError) onError(error);
    },
  );
}

export function subscribeMessages(
  conversationId: string,
  uid: string,
  onData: (items: ChatMessage[]) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  const path = `conversations/${conversationId}/messages`;
  const q = query(
    collection(db, 'conversations', conversationId, 'messages'),
    where('userId', '==', uid),
    limit(200),
  );
  return onSnapshot(
    q,
    (snap) => {
      const sorted = snap.docs
        .map((d) => d.data({ serverTimestamps: 'estimate' }) as ChatMessage)
        .sort((a, b) => toTimestampMillis(a.createdAt) - toTimestampMillis(b.createdAt));
      onData(sorted);
    },
    (error) => {
      logFirestoreError(error, OperationType.LIST, path);
      if (onError) onError(error);
    },
  );
}

export async function createConversationRecord(conv: Conversation): Promise<void> {
  const path = `conversations/${conv.id}`;
  try {
    await setDoc(doc(db, 'conversations', conv.id), {
      id: conv.id,
      userId: conv.userId,
      title: (conv.title || 'New Conversation').slice(0, 200),
      mode: conv.mode,
      model: conv.model.slice(0, 64),
      language: conv.language.slice(0, 16),
      pinned: Boolean(conv.pinned),
      messageCount: Math.max(0, conv.messageCount),
      lastMessagePreview: (conv.lastMessagePreview || '').slice(0, 300),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateConversationRecord(
  conversationId: string,
  updates: Partial<Pick<Conversation, 'title' | 'pinned' | 'messageCount' | 'lastMessagePreview' | 'model' | 'language'>>,
): Promise<void> {
  const path = `conversations/${conversationId}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.title !== undefined) clean.title = updates.title.slice(0, 200);
    if (updates.pinned !== undefined) clean.pinned = Boolean(updates.pinned);
    if (updates.messageCount !== undefined) clean.messageCount = Math.max(0, updates.messageCount);
    if (updates.lastMessagePreview !== undefined) {
      clean.lastMessagePreview = updates.lastMessagePreview.slice(0, 300);
    }
    if (updates.model !== undefined) clean.model = updates.model.slice(0, 64);
    if (updates.language !== undefined) clean.language = updates.language.slice(0, 16);
    await updateDoc(doc(db, 'conversations', conversationId), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteConversationRecord(conversationId: string, uid: string): Promise<void> {
  const path = `conversations/${conversationId}`;
  try {
    const msgsSnap = await getDocs(
      query(
        collection(db, 'conversations', conversationId, 'messages'),
        where('userId', '==', uid),
      ),
    );
    const batch = writeBatch(db);
    msgsSnap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, 'conversations', conversationId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveMessageRecord(msg: ChatMessage, uid: string): Promise<void> {
  const path = `conversations/${msg.conversationId}/messages/${msg.id}`;
  try {
    const payload: Record<string, unknown> = {
      id: msg.id,
      conversationId: msg.conversationId,
      userId: uid,
      role: msg.role,
      content: msg.content.slice(0, 100000),
      createdAt: serverTimestamp(),
    };
    if (msg.reasoningSummary) payload.reasoningSummary = msg.reasoningSummary.slice(0, 8000);
    if (msg.model) payload.model = msg.model.slice(0, 64);
    if (msg.parentMessageId) payload.parentMessageId = msg.parentMessageId.slice(0, 128);
    if (msg.citations && msg.citations.length > 0) {
      payload.citations = sanitizeForFirestore(msg.citations.slice(0, 30));
    }
    if (msg.attachments && msg.attachments.length > 0) {
      payload.attachments = sanitizeForFirestore(msg.attachments.slice(0, 10));
    }

    await setDoc(doc(db, 'conversations', msg.conversationId, 'messages', msg.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeProjects(
  uid: string,
  onData: (projects: CodingProject[]) => void,
): Unsubscribe {
  const q = query(collection(db, 'projects'), where('userId', '==', uid), limit(30));
  return onSnapshot(
    q,
    (snap) => {
      const sorted = snap.docs
        .map((d) => d.data() as CodingProject)
        .sort((a, b) => toTimestampMillis(b.updatedAt) - toTimestampMillis(a.updatedAt));
      onData(sorted);
    },
    (error) => logFirestoreError(error, OperationType.LIST, 'projects'),
  );
}

export function subscribeProjectFiles(
  projectId: string,
  uid: string,
  onData: (files: ProjectFile[]) => void,
): Unsubscribe {
  const q = query(
    collection(db, 'projects', projectId, 'files'),
    where('userId', '==', uid),
    limit(60),
  );
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => d.data() as ProjectFile)),
    (error) => logFirestoreError(error, OperationType.LIST, `projects/${projectId}/files`),
  );
}

export async function createProjectWithFiles(
  project: CodingProject,
  files: ProjectFile[],
  uid: string,
): Promise<void> {
  const path = `projects/${project.id}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'projects', project.id), {
      id: project.id,
      userId: uid,
      name: project.name.slice(0, 140),
      description: project.description.slice(0, 1000),
      framework: project.framework.slice(0, 64),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    for (const f of files.slice(0, 40)) {
      batch.set(doc(db, 'projects', project.id, 'files', f.id), {
        id: f.id,
        projectId: project.id,
        userId: uid,
        path: f.path.slice(0, 300),
        language: f.language.slice(0, 40),
        content: f.content.slice(0, 200000),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function saveProjectFileRecord(
  projectId: string,
  file: ProjectFile,
  uid: string,
): Promise<void> {
  const path = `projects/${projectId}/files/${file.id}`;
  try {
    await setDoc(doc(db, 'projects', projectId, 'files', file.id), {
      id: file.id,
      projectId,
      userId: uid,
      path: file.path.slice(0, 300),
      language: file.language.slice(0, 40),
      content: file.content.slice(0, 200000),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteProjectFileRecord(projectId: string, fileId: string): Promise<void> {
  const path = `projects/${projectId}/files/${fileId}`;
  try {
    await deleteDoc(doc(db, 'projects', projectId, 'files', fileId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribePlans(uid: string, onData: (plans: ExecutionPlan[]) => void): Unsubscribe {
  const q = query(collection(db, 'plans'), where('userId', '==', uid), limit(20));
  return onSnapshot(
    q,
    (snap) => {
      const sorted = snap.docs
        .map((d) => d.data() as ExecutionPlan)
        .sort((a, b) => toTimestampMillis(b.updatedAt) - toTimestampMillis(a.updatedAt));
      onData(sorted);
    },
    (error) => logFirestoreError(error, OperationType.LIST, 'plans'),
  );
}

export async function savePlanRecord(plan: ExecutionPlan, uid: string, isNew: boolean): Promise<void> {
  const path = `plans/${plan.id}`;
  try {
    const cleanTasks = plan.tasks.slice(0, 25).map((t) => ({
      id: t.id,
      title: t.title.slice(0, 200),
      description: t.description.slice(0, 1000),
      tool: t.tool.slice(0, 80),
      dependsOn: t.dependsOn.slice(0, 10),
      status: t.status,
      ...(t.output ? { output: t.output.slice(0, 15000) } : {}),
      ...(t.error ? { error: t.error.slice(0, 1000) } : {}),
    }));
    if (isNew) {
      await setDoc(doc(db, 'plans', plan.id), {
        id: plan.id,
        userId: uid,
        title: plan.title.slice(0, 200),
        objective: plan.objective.slice(0, 2000),
        status: plan.status,
        tasks: cleanTasks,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'plans', plan.id), {
        title: plan.title.slice(0, 200),
        objective: plan.objective.slice(0, 2000),
        status: plan.status,
        tasks: cleanTasks,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export function subscribeArtifacts(
  uid: string,
  onData: (items: GeneratedArtifact[]) => void,
): Unsubscribe {
  const q = query(collection(db, 'artifacts'), where('userId', '==', uid), limit(40));
  return onSnapshot(
    q,
    (snap) => {
      const sorted = snap.docs
        .map((d) => d.data() as GeneratedArtifact)
        .sort((a, b) => toTimestampMillis(b.updatedAt) - toTimestampMillis(a.updatedAt));
      onData(sorted);
    },
    (error) => logFirestoreError(error, OperationType.LIST, 'artifacts'),
  );
}

export async function saveArtifactRecord(artifact: GeneratedArtifact, uid: string): Promise<void> {
  const path = `artifacts/${artifact.id}`;
  try {
    await setDoc(doc(db, 'artifacts', artifact.id), {
      id: artifact.id,
      userId: uid,
      type: artifact.type,
      title: (artifact.title || 'Untitled').slice(0, 200),
      summary: (artifact.summary || '').slice(0, 2000),
      metadata: sanitizeForFirestore(artifact.metadata || {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listUsersForAdmin(): Promise<UserProfile[]> {
  try {
    const snap = await getDocs(query(collection(db, 'users'), limit(100)));
    return snap.docs.map((d) => d.data() as UserProfile);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users');
  }
}

export function subscribePublishedSites(
  uid: string,
  onData: (sites: PublishedSite[]) => void,
): Unsubscribe {
  const q = query(collection(db, 'published_sites'), where('userId', '==', uid), limit(30));
  return onSnapshot(
    q,
    (snap) => {
      const sorted = snap.docs
        .map((d) => d.data() as PublishedSite)
        .sort((a, b) => toTimestampMillis(b.updatedAt) - toTimestampMillis(a.updatedAt));
      onData(sorted);
    },
    (error) => logFirestoreError(error, OperationType.LIST, 'published_sites'),
  );
}

export async function checkSiteSlugAvailability(
  rawSlug: string,
  uid?: string | null,
): Promise<{ available: boolean; ownedByCurrentUser: boolean }> {
  const slug = rawSlug.toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
  if (slug.length < 3) return { available: false, ownedByCurrentUser: false };
  try {
    const snap = await getDoc(doc(db, 'published_sites', slug));
    if (!snap.exists()) return { available: true, ownedByCurrentUser: false };
    const data = snap.data() as PublishedSite;
    const owned = Boolean(uid && data.userId === uid);
    return { available: owned, ownedByCurrentUser: owned };
  } catch {
    return { available: true, ownedByCurrentUser: false };
  }
}

export async function savePublishedSiteRecord(site: PublishedSite, uid: string): Promise<void> {
  const cleanSlug = site.slug
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  if (!/^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/.test(cleanSlug)) {
    throw new Error('Site slug must be 3-64 characters of lowercase letters, numbers, and hyphens.');
  }

  const cleanDomain = (site.customDomain || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .slice(0, 120);
  if (cleanDomain && !/^[a-z0-9][a-z0-9.-]{1,116}\.[a-z]{2,12}$/.test(cleanDomain)) {
    throw new Error('Custom domain must be a valid domain name such as example.com.');
  }

  const cleanFiles = site.files.slice(0, 16).map((f) => ({
    path: String(f.path || 'index.html').replace(/^\/+/, '').slice(0, 120),
    language: f.language || 'html',
    content: String(f.content || '').slice(0, 180000),
  }));
  if (cleanFiles.length === 0) {
    throw new Error('Website must contain at least one file.');
  }

  const path = `published_sites/${cleanSlug}`;
  const ref = doc(db, 'published_sites', cleanSlug);
  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      const existingData = existingSnap.data() as PublishedSite;
      if (existingData.userId && existingData.userId !== uid) {
        throw new Error(`The URL slug "${cleanSlug}" is already claimed by another creator. Try a slightly different name.`);
      }
      await updateDoc(ref, {
        title: (site.title || cleanSlug).slice(0, 140),
        description: (site.description || '').slice(0, 500),
        customDomain: cleanDomain,
        siteType: (site.siteType || 'website').slice(0, 40),
        files: cleanFiles,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        slug: cleanSlug,
        userId: uid,
        title: (site.title || cleanSlug).slice(0, 140),
        description: (site.description || '').slice(0, 500),
        customDomain: cleanDomain,
        siteType: (site.siteType || 'website').slice(0, 40),
        files: cleanFiles,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes('already claimed')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deletePublishedSiteRecord(slug: string): Promise<void> {
  const path = `published_sites/${slug}`;
  try {
    await deleteDoc(doc(db, 'published_sites', slug));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
