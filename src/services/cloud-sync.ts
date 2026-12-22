import {
  type User,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import type { AppPreferences } from '../domain/preferences';
import type { Ingredient, SavedScenario } from '../domain/types';
import { OperationType, auth, db, googleProvider, handleFirestoreError } from './firebase';

function cleanId(raw: string): string {
  const safe = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return safe || `id_${Date.now()}`;
}

function stripUndefined<T>(val: T): T {
  if (Array.isArray(val)) {
    return val.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (val && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) out[k] = stripUndefined(v);
    }
    return out as T;
  }
  return val;
}

function sanitizeNumericMap(
  map: Record<string, unknown> | undefined,
  maxEntries: number
): Record<string, number> {
  const out: Record<string, number> = {};
  if (!map || typeof map !== 'object') return out;
  let count = 0;
  for (const [k, v] of Object.entries(map)) {
    if (count >= maxEntries) break;
    if (typeof v === 'number' && Number.isFinite(v)) {
      out[k] = v;
      count++;
    }
  }
  return out;
}

function sanitizePreferences(prefs: AppPreferences): Record<string, unknown> {
  return stripUndefined({
    language: prefs.language,
    theme: prefs.theme,
    currency: prefs.currency,
    unitSystem: prefs.unitSystem,
    energyUnit: prefs.energyUnit,
    standard: prefs.standard,
    facilityName: (prefs.facilityName || 'AgroFeed Studio').slice(0, 120),
    fxRatesPYG: sanitizeNumericMap(prefs.fxRatesPYG as unknown as Record<string, unknown>, 10),
  });
}

export async function signInWithGoogleCloud(): Promise<User> {
  const res = await signInWithPopup(auth, googleProvider);
  return res.user;
}

export async function signOutCloud(): Promise<void> {
  await signOut(auth);
}

export async function ensureUserAccountAndProfile(
  user: User,
  facilityName: string
): Promise<void> {
  const uid = cleanId(user.uid);
  const userPath = `users/${uid}`;
  const userRef = doc(db, 'users', uid);

  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      await setDoc(userRef, {
        uid,
        role: 'owner',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(userRef, {
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, userPath);
  }

  const profilePath = `users/${uid}/private/profile`;
  const profileRef = doc(db, 'users', uid, 'private', 'profile');
  const email = (user.email || '').slice(0, 254);
  const displayName = (user.displayName || user.email?.split('@')[0] || 'Nutritionist').slice(0, 120);
  const cleanFacility = (facilityName || 'AgroFeed Studio').slice(0, 120);

  try {
    const snap = await getDoc(profileRef);
    if (!snap.exists()) {
      await setDoc(profileRef, {
        uid,
        email,
        displayName,
        facilityName: cleanFacility,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(profileRef, {
        email,
        displayName,
        facilityName: cleanFacility,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, profilePath);
  }
}

export interface CloudWorkspaceSnapshot {
  preferences?: Partial<AppPreferences>;
  prices?: Record<string, number>;
  stockTons?: Record<string, number>;
  scenarios: SavedScenario[];
  ingredients: Ingredient[];
}

export async function fetchCloudWorkspace(uidRaw: string): Promise<CloudWorkspaceSnapshot> {
  const uid = cleanId(uidRaw);
  const statePath = `users/${uid}/workspace/state`;
  let preferences: Partial<AppPreferences> | undefined;
  let prices: Record<string, number> | undefined;
  let stockTons: Record<string, number> | undefined;

  try {
    const snap = await getDoc(doc(db, 'users', uid, 'workspace', 'state'));
    if (snap.exists()) {
      const data = snap.data();
      if (data.preferences && typeof data.preferences === 'object') {
        preferences = data.preferences as Partial<AppPreferences>;
      }
      if (data.prices && typeof data.prices === 'object') {
        prices = sanitizeNumericMap(data.prices as Record<string, unknown>, 400);
      }
      if (data.stockTons && typeof data.stockTons === 'object') {
        stockTons = sanitizeNumericMap(data.stockTons as Record<string, unknown>, 400);
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, statePath);
  }

  const scenariosPath = `users/${uid}/scenarios`;
  const scenarios: SavedScenario[] = [];
  try {
    const q = query(
      collection(db, 'users', uid, 'scenarios'),
      where('ownerId', '==', uid),
      limit(50)
    );
    const snaps = await getDocs(q);
    snaps.forEach((d) => {
      const data = d.data();
      if (data?.config && data?.result) {
        scenarios.push({
          id: String(data.id ?? d.id),
          nombre: String(data.nombre ?? 'Escenario'),
          fecha: String(data.fecha ?? new Date().toISOString()),
          config: data.config,
          result: data.result,
        });
      }
    });
    scenarios.sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, scenariosPath);
  }

  const ingsPath = `users/${uid}/ingredients`;
  const ingredients: Ingredient[] = [];
  try {
    const q = query(
      collection(db, 'users', uid, 'ingredients'),
      where('ownerId', '==', uid),
      limit(150)
    );
    const snaps = await getDocs(q);
    snaps.forEach((d) => {
      const data = d.data();
      if (data?.name && data?.category) {
        ingredients.push({
          id: String(data.id ?? d.id),
          name: String(data.name),
          category: String(data.category),
          source: typeof data.source === 'string' ? data.source : undefined,
          forRuminants: typeof data.forRuminants === 'boolean' ? data.forRuminants : undefined,
          isCustom: Boolean(data.isCustom),
          composition: (data.composition as Record<string, number>) ?? {},
          energy: (data.energy as Record<string, number>) ?? {},
          minerals: (data.minerals as Record<string, number>) ?? {},
          aminoAcids: (data.aminoAcids as Record<string, number>) ?? {},
          fattyAcids: (data.fattyAcids as Record<string, number>) ?? undefined,
          note: typeof data.note === 'string' ? data.note : undefined,
        });
      }
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, ingsPath);
  }

  return { preferences, prices, stockTons, scenarios, ingredients };
}

export async function pushWorkspaceState(
  uidRaw: string,
  payload: {
    preferences: AppPreferences;
    prices: Record<string, number>;
    stockTons: Record<string, number>;
  }
): Promise<void> {
  const uid = cleanId(uidRaw);
  const statePath = `users/${uid}/workspace/state`;
  const stateRef = doc(db, 'users', uid, 'workspace', 'state');

  const safePrefs = sanitizePreferences(payload.preferences);
  const safePrices = sanitizeNumericMap(payload.prices, 390);
  const safeStock = sanitizeNumericMap(payload.stockTons, 390);

  try {
    const snap = await getDoc(stateRef);
    if (!snap.exists()) {
      await setDoc(stateRef, {
        ownerId: uid,
        preferences: safePrefs,
        prices: safePrices,
        stockTons: safeStock,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(stateRef, {
        preferences: safePrefs,
        prices: safePrices,
        stockTons: safeStock,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, statePath);
  }
}

export async function saveCloudScenario(uidRaw: string, sc: SavedScenario): Promise<void> {
  const uid = cleanId(uidRaw);
  const scId = cleanId(sc.id);
  const path = `users/${uid}/scenarios/${scId}`;
  const ref = doc(db, 'users', uid, 'scenarios', scId);

  const safeConfig = stripUndefined({ ...sc.config });
  const safeResult = stripUndefined({ ...sc.result });
  const mode = sc.config.solverStrategy?.mode ?? 'min_cost';

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        id: scId,
        nombre: (sc.nombre || 'Escenario').slice(0, 140),
        fecha: (sc.fecha || new Date().toISOString()).slice(0, 64),
        species: sc.config.species,
        mode,
        costPerKgBasisPYG: Number(sc.result.costPerKgBasisPYG) || 0,
        config: safeConfig,
        result: safeResult,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        nombre: (sc.nombre || 'Escenario').slice(0, 140),
        fecha: (sc.fecha || new Date().toISOString()).slice(0, 64),
        species: sc.config.species,
        mode,
        costPerKgBasisPYG: Number(sc.result.costPerKgBasisPYG) || 0,
        config: safeConfig,
        result: safeResult,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteCloudScenario(uidRaw: string, scenarioIdRaw: string): Promise<void> {
  const uid = cleanId(uidRaw);
  const scId = cleanId(scenarioIdRaw);
  const path = `users/${uid}/scenarios/${scId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'scenarios', scId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveCloudIngredient(uidRaw: string, ing: Ingredient): Promise<void> {
  const uid = cleanId(uidRaw);
  const ingId = cleanId(ing.id);
  const path = `users/${uid}/ingredients/${ingId}`;
  const ref = doc(db, 'users', uid, 'ingredients', ingId);

  const coreFields = {
    name: (ing.name || 'Ingredient').slice(0, 140),
    category: (ing.category || 'energetico').slice(0, 40),
    ...(ing.source ? { source: ing.source.slice(0, 120) } : {}),
    ...(typeof ing.forRuminants === 'boolean' ? { forRuminants: ing.forRuminants } : {}),
    isCustom: Boolean(ing.isCustom),
    composition: sanitizeNumericMap(ing.composition, 28),
    energy: sanitizeNumericMap(ing.energy, 18),
    minerals: sanitizeNumericMap(ing.minerals, 22),
    aminoAcids: sanitizeNumericMap(ing.aminoAcids, 32),
    ...(ing.fattyAcids ? { fattyAcids: sanitizeNumericMap(ing.fattyAcids, 14) } : {}),
    ...(ing.note ? { note: ing.note.slice(0, 500) } : {}),
  };

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        id: ingId,
        ...coreFields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        ...coreFields,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteCloudIngredient(uidRaw: string, ingredientIdRaw: string): Promise<void> {
  const uid = cleanId(uidRaw);
  const ingId = cleanId(ingredientIdRaw);
  const path = `users/${uid}/ingredients/${ingId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'ingredients', ingId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export interface SharedFormulaRecord {
  shareId: string;
  nombre: string;
  facilityName?: string;
  species: SavedScenario['config']['species'];
  mode: string;
  costPerKgBasisPYG: number;
  config: SavedScenario['config'];
  result: SavedScenario['result'];
}

function generateShareToken(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = new Uint8Array(18);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let out = 'af_';
  for (const b of bytes) out += chars[b % chars.length];
  return out;
}

export async function publishSharedFormula(
  uidRaw: string,
  sc: SavedScenario,
  facilityName?: string
): Promise<string> {
  const uid = cleanId(uidRaw);
  const shareId = generateShareToken();
  const path = `sharedFormulas/${shareId}`;
  const ref = doc(db, 'sharedFormulas', shareId);

  const safeConfig = stripUndefined({ ...sc.config });
  const safeResult = stripUndefined({ ...sc.result });
  const mode = sc.config.solverStrategy?.mode ?? 'min_cost';
  const cleanFacility = (facilityName || 'AgroFeed Studio').slice(0, 120);

  try {
    await setDoc(ref, {
      shareId,
      ownerId: uid,
      nombre: (sc.nombre || 'Formula').slice(0, 140),
      facilityName: cleanFacility,
      species: sc.config.species,
      mode,
      costPerKgBasisPYG: Number(sc.result.costPerKgBasisPYG) || 0,
      config: safeConfig,
      result: safeResult,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }

  return shareId;
}

export async function fetchSharedFormula(shareIdRaw: string): Promise<SharedFormulaRecord | null> {
  const shareId = cleanId(shareIdRaw);
  if (shareId.length < 8) return null;
  const path = `sharedFormulas/${shareId}`;
  try {
    const snap = await getDoc(doc(db, 'sharedFormulas', shareId));
    if (!snap.exists()) return null;
    const data = snap.data();
    if (!data?.config || !data?.result) return null;
    return {
      shareId: String(data.shareId ?? shareId),
      nombre: String(data.nombre ?? 'Shared formula'),
      facilityName: typeof data.facilityName === 'string' ? data.facilityName : undefined,
      species: data.species,
      mode: String(data.mode ?? 'min_cost'),
      costPerKgBasisPYG: Number(data.costPerKgBasisPYG) || 0,
      config: data.config,
      result: data.result,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
  return null;
}
