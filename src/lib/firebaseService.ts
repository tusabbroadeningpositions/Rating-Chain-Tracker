import { 
  collection, 
  doc, 
  getDoc,
  getDocs, 
  query, 
  where, 
  setDoc, 
  deleteDoc, 
  onSnapshot,
  serverTimestamp,
  writeBatch,
  updateDoc,
  orderBy,
  addDoc,
  WriteBatch
} from "firebase/firestore";
import { db, auth } from "./firebase";
import { ArmyRatingRecord, RatingScheme, Note } from "../types";
import { INITIAL_RECORDS, generateSampleRecords } from "../sampleData";

export const SCHEMES_COL = "schemes";
export const RECORDS_COL = "records";
export const HISTORY_COL = "history";
export const NOTES_COL = "notes";

// --- REQUIRED ERROR HANDLING ENUMS AND INTERFACES ---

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
  }
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid || null,
      email: auth.currentUser?.email || null,
      emailVerified: auth.currentUser?.emailVerified || null,
      isAnonymous: auth.currentUser?.isAnonymous || null,
      tenantId: auth.currentUser?.tenantId || null,
      providerInfo: auth.currentUser?.providerData?.map(provider => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error Detailed Info: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// --- SECURED SERVICE FUNCTIONS ---

export async function createScheme(userId: string, name: string): Promise<string> {
  const schemeRef = doc(collection(db, SCHEMES_COL));
  const newScheme = {
    id: schemeRef.id,
    name,
    userId,
    isShared: false,
    allowEdit: false,
    allowEditCurrent: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };
  try {
    await setDoc(schemeRef, newScheme);
    return schemeRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `${SCHEMES_COL}/${schemeRef.id}`);
  }
}

export async function deleteScheme(userId: string, schemeId: string): Promise<void> {
  const batch = writeBatch(db);
  const qPath = RECORDS_COL;
  
  try {
    // Delete all records in the scheme
    const q = query(
      collection(db, RECORDS_COL), 
      where("userId", "==", userId),
      where("schemeId", "==", schemeId)
    );
    const snapshot = await getDocs(q);
    snapshot.docs.forEach(d => {
      batch.delete(d.ref);
    });
    
    // Delete the scheme itself
    batch.delete(doc(db, SCHEMES_COL, schemeId));
    
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${SCHEMES_COL}/${schemeId}`);
  }
}

export async function renameScheme(schemeId: string, newName: string): Promise<void> {
  const path = `${SCHEMES_COL}/${schemeId}`;
  try {
    await updateDoc(doc(db, SCHEMES_COL, schemeId), {
      name: newName,
      updatedAt: serverTimestamp()
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleSchemeShare(schemeId: string, isShared: boolean): Promise<void> {
  const path = `${SCHEMES_COL}/${schemeId}`;
  try {
    await updateDoc(doc(db, SCHEMES_COL, schemeId), {
      isShared,
      updatedAt: serverTimestamp()
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleSchemeEdit(schemeId: string, allowEdit: boolean): Promise<void> {
  const path = `${SCHEMES_COL}/${schemeId}`;
  try {
    await updateDoc(doc(db, SCHEMES_COL, schemeId), {
      allowEdit,
      updatedAt: serverTimestamp()
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleSchemeEditCurrent(schemeId: string, allowEditCurrent: boolean): Promise<void> {
  const path = `${SCHEMES_COL}/${schemeId}`;
  try {
    await updateDoc(doc(db, SCHEMES_COL, schemeId), {
      allowEditCurrent,
      updatedAt: serverTimestamp()
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateSchemeDates(
  schemeId: string,
  dates: {
    effectiveAsOf?: string;
    proposedEffectiveDateFuture?: string;
    proposedEffectiveDateAlternate?: string;
  }
): Promise<void> {
  const path = `${SCHEMES_COL}/${schemeId}`;
  try {
    await updateDoc(doc(db, SCHEMES_COL, schemeId), {
      ...dates,
      updatedAt: serverTimestamp()
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function getScheme(schemeId: string): Promise<RatingScheme | null> {
  const path = `${SCHEMES_COL}/${schemeId}`;
  try {
    const d = await getDoc(doc(db, SCHEMES_COL, schemeId));
    if (!d.exists()) return null;
    return {
      ...d.data(),
      id: d.id,
      createdAt: d.data().createdAt?.toMillis?.() || Date.now(),
      updatedAt: d.data().updatedAt?.toMillis?.() || Date.now()
    } as RatingScheme;
  } catch (error: any) {
    // Silently return null for permission errors - common when checking shared links or logged out
    if (error.code === 'permission-denied' || error.message?.includes('permissions')) {
      return null;
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export function subscribeToSchemes(userId: string, onUpdate: (schemes: RatingScheme[]) => void) {
  const q = query(
    collection(db, SCHEMES_COL), 
    where("userId", "==", userId)
  );
  return onSnapshot(q, (snapshot) => {
    const schemes = snapshot.docs.map(d => ({ 
      ...d.data(), 
      id: d.id,
      createdAt: d.data().createdAt?.toMillis?.() || Date.now(),
      updatedAt: d.data().updatedAt?.toMillis?.() || Date.now()
    } as RatingScheme));
    // Sort descending by createdAt
    schemes.sort((a, b) => b.createdAt - a.createdAt);
    onUpdate(schemes);
  }, (error) => {
    handleFirestoreError(error, OperationType.LIST, SCHEMES_COL);
  });
}

export async function getRecordsForScheme(schemeId: string): Promise<ArmyRatingRecord[]> {
  try {
    const q = query(
      collection(db, RECORDS_COL), 
      where("schemeId", "==", schemeId)
    );
    const snapshot = await getDocs(q);
    return snapshot.docs.map(d => d.data() as ArmyRatingRecord);
  } catch (error) {
    console.error("Error fetching records for scheme", schemeId, error);
    return [];
  }
}

export function subscribeToRecords(
  schemeId: string, 
  onUpdate: (records: ArmyRatingRecord[]) => void, 
  userId?: string,
  onError?: (error: any) => void
) {
  let q;
  if (userId) {
    q = query(
      collection(db, RECORDS_COL), 
      where("userId", "==", userId),
      where("schemeId", "==", schemeId)
    );
  } else {
    q = query(
      collection(db, RECORDS_COL), 
      where("schemeId", "==", schemeId)
    );
  }
  return onSnapshot(q, (snapshot) => {
    const records = snapshot.docs.map(d => d.data() as ArmyRatingRecord);
    onUpdate(records);
  }, (error) => {
    if (onError) {
      onError(error);
    } else {
      handleFirestoreError(error, OperationType.LIST, RECORDS_COL);
    }
  });
}

export async function saveRecord(record: ArmyRatingRecord, userId: string, schemeId: string): Promise<void> {
  const path = `${RECORDS_COL}/${record.id}`;
  try {
    const recordRef = doc(db, RECORDS_COL, record.id);
    const updateData = {
      ...record,
      userId,
      schemeId,
      updatedAt: serverTimestamp()
    };
    
    await setDoc(recordRef, updateData);

    // Save to history sub-collection
    const historyRef = doc(collection(recordRef, HISTORY_COL));
    await setDoc(historyRef, {
      ...updateData,
      historyId: historyRef.id,
      snapshotAt: serverTimestamp()
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteRecord(recordId: string): Promise<void> {
  const path = `${RECORDS_COL}/${recordId}`;
  try {
    await deleteDoc(doc(db, RECORDS_COL, recordId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteRecordAndCleanLinks(
  recordIdToDelete: string,
  allRecords: ArmyRatingRecord[],
  userId: string,
  schemeId: string
): Promise<void> {
  const batch = writeBatch(db);
  
  try {
    // 1. Clean links in other records
    const otherRecords = allRecords.filter(r => r.id !== recordIdToDelete);
    otherRecords.forEach(r => {
      const needsUpdate = r.raterId === recordIdToDelete || 
                          r.seniorRaterId === recordIdToDelete || 
                          r.reviewerId === recordIdToDelete;
      
      if (needsUpdate) {
        const recordRef = doc(db, RECORDS_COL, r.id);
        const updateData = {
          ...r,
          raterId: r.raterId === recordIdToDelete ? "" : r.raterId,
          seniorRaterId: r.seniorRaterId === recordIdToDelete ? "" : r.seniorRaterId,
          reviewerId: r.reviewerId === recordIdToDelete ? "" : r.reviewerId,
          updatedAt: serverTimestamp()
        };
        batch.set(recordRef, updateData);
        
        // Also save a history entry for the cleaned record
        const historyRef = doc(collection(recordRef, HISTORY_COL));
        batch.set(historyRef, {
          ...updateData,
          historyId: historyRef.id,
          snapshotAt: serverTimestamp()
        });
      }
    });
    
    // 2. Delete the target record
    const targetRef = doc(db, RECORDS_COL, recordIdToDelete);
    batch.delete(targetRef);
    
    // 3. Commit atomically
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, RECORDS_COL);
  }
}

export async function overwriteSchemeRecords(records: ArmyRatingRecord[], userId: string, schemeId: string): Promise<void> {
  const batch = writeBatch(db);
  
  try {
    // 1. Get all current records for this scheme
    const q = query(
      collection(db, RECORDS_COL), 
      where("userId", "==", userId),
      where("schemeId", "==", schemeId)
    );
    const snapshot = await getDocs(q);
    
    // 2. Add delete operations for all existing records
    snapshot.docs.forEach(d => {
      batch.delete(d.ref);
    });
    
    // 3. Add set operations for all new records
    records.forEach(record => {
      const ref = doc(db, RECORDS_COL, record.id);
      batch.set(ref, {
        ...record,
        userId,
        schemeId,
        updatedAt: serverTimestamp()
      });
    });
    
    // 4. Commit atomically
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, RECORDS_COL);
  }
}

export async function batchSaveRecords(records: ArmyRatingRecord[], userId: string, schemeId: string): Promise<void> {
  const batch = writeBatch(db);
  try {
    records.forEach(record => {
      const recordRef = doc(db, RECORDS_COL, record.id);
      const updateData = {
        ...record,
        userId,
        schemeId,
        updatedAt: serverTimestamp()
      };
      
      batch.set(recordRef, updateData);

      // Save to history sub-collection
      const historyRef = doc(collection(recordRef, HISTORY_COL));
      batch.set(historyRef, {
        ...updateData,
        historyId: historyRef.id,
        snapshotAt: serverTimestamp()
      });
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, RECORDS_COL);
  }
}

export async function duplicateScheme(userId: string, schemeId: string, originalName: string): Promise<string> {
  const newSchemeRef = doc(collection(db, SCHEMES_COL));
  const newSchemeId = newSchemeRef.id;

  const newScheme = {
    id: newSchemeId,
    name: `${originalName} (Copy)`,
    userId,
    isShared: false,
    allowEdit: false,
    allowEditCurrent: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };

  try {
    // 1. Save scheme metadata first so it exists in the database
    await setDoc(newSchemeRef, newScheme);

    // Fetch all existing records for the old scheme
    const q = query(
      collection(db, RECORDS_COL),
      where("userId", "==", userId),
      where("schemeId", "==", schemeId)
    );
    const snapshot = await getDocs(q);

    // Map old record ID to new record ID to prevent collisions
    const idMap: { [oldId: string]: string } = {};
    snapshot.docs.forEach(d => {
      idMap[d.id] = doc(collection(db, RECORDS_COL)).id;
    });

    const batch = writeBatch(db);
    // Create new records with updated IDs and links
    snapshot.docs.forEach(d => {
      const data = d.data() as ArmyRatingRecord;
      const newId = idMap[data.id];
      if (!newId) return;

      const clonedRecord: ArmyRatingRecord = {
        ...data,
        id: newId,
        raterId: idMap[data.raterId] || (data.raterId ? data.raterId : ""),
        seniorRaterId: idMap[data.seniorRaterId] || (data.seniorRaterId ? data.seniorRaterId : ""),
        reviewerId: idMap[data.reviewerId] || (data.reviewerId ? data.reviewerId : "")
      };

      const ref = doc(db, RECORDS_COL, newId);
      batch.set(ref, {
        ...clonedRecord,
        userId,
        schemeId: newSchemeId,
        updatedAt: serverTimestamp()
      });
    });

    await batch.commit();
    return newSchemeId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, SCHEMES_COL);
  }
}

export async function createDefaultScheme(userId: string): Promise<string> {
  const schemeRef = doc(collection(db, SCHEMES_COL));
  const newSchemeId = schemeRef.id;

  const newScheme = {
    id: newSchemeId,
    name: "Sample Rating Scheme",
    userId,
    isShared: false,
    allowEdit: false,
    allowEditCurrent: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };

  try {
    // 1. Create the scheme document first so it exists in the database
    await setDoc(schemeRef, newScheme);

    // Map old record ID to new record ID to prevent collisions across multiple users
    const freshRecords = generateSampleRecords();
    const idMap: { [oldId: string]: string } = {};
    freshRecords.forEach(r => {
      idMap[r.id] = doc(collection(db, RECORDS_COL)).id;
    });

    const batch = writeBatch(db);
    freshRecords.forEach(record => {
      const newId = idMap[record.id];
      if (!newId) return;

      const clonedRecord: ArmyRatingRecord = {
        ...record,
        id: newId,
        raterId: idMap[record.raterId] || (record.raterId ? record.raterId : ""),
        seniorRaterId: idMap[record.seniorRaterId] || (record.seniorRaterId ? record.seniorRaterId : ""),
        reviewerId: idMap[record.reviewerId] || (record.reviewerId ? record.reviewerId : "")
      };

      const ref = doc(db, RECORDS_COL, newId);
      batch.set(ref, {
        ...clonedRecord,
        userId,
        schemeId: newSchemeId,
        updatedAt: serverTimestamp()
      });
    });

    await batch.commit();
    return newSchemeId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, SCHEMES_COL);
  }
}

export function subscribeToRecordHistory(
  recordId: string,
  onUpdate: (history: any[]) => void
) {
  const q = query(
    collection(db, RECORDS_COL, recordId, HISTORY_COL),
    orderBy("updatedAt", "desc")
  );
  
  return onSnapshot(q, (snapshot) => {
    const history = snapshot.docs.map(d => ({
      ...d.data(),
      id: d.id,
      parentRecordId: recordId,
      isHistoryEntry: true,
      snapshotAt: d.data().snapshotAt?.toMillis?.() || Date.now()
    }));
    // Sort descending by snapshotAt
    history.sort((a, b) => b.snapshotAt - (a as any).snapshotAt);
    onUpdate(history);
  }, (error) => {
    handleFirestoreError(error, OperationType.LIST, `${RECORDS_COL}/${recordId}/${HISTORY_COL}`);
  });
}

export async function deleteHistoryRecord(recordId: string, historyId: string): Promise<void> {
  if (!recordId || !historyId) throw new Error("Missing recordId or historyId");
  const path = `${RECORDS_COL}/${recordId}/${HISTORY_COL}/${historyId}`;
  try {
    await deleteDoc(doc(db, RECORDS_COL, recordId, HISTORY_COL, historyId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
    throw error;
  }
}

export async function updateHistoryRecord(recordId: string, historyId: string, data: Partial<ArmyRatingRecord>): Promise<void> {
  const path = `${RECORDS_COL}/${recordId}/${HISTORY_COL}/${historyId}`;
  try {
    const { id, parentRecordId, isHistoryEntry, updatedAt, snapshotAt, historyId: hId, ...updateData } = data as any;
    await updateDoc(doc(db, RECORDS_COL, recordId, HISTORY_COL, historyId), {
      ...updateData,
      updatedAt: serverTimestamp()
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
    throw error;
  }
}

export async function copyVersion(
  userId: string,
  schemeId: string,
  fromVersion: "current" | "future" | "alternate" | string,
  toVersion: "current" | "future" | "alternate",
  batchUpdates?: ArmyRatingRecord[]
): Promise<void> {
  const batch = writeBatch(db);

  try {
    const q = query(
      collection(db, RECORDS_COL),
      where("userId", "==", userId),
      where("schemeId", "==", schemeId)
    );
    const snapshot = await getDocs(q);

    const allRecords = snapshot.docs.map(d => d.data() as ArmyRatingRecord);
    const sourceRecords = allRecords.filter(r => (r.version || "current") === fromVersion);
    const oldCurrentRecords = allRecords.filter(r => (r.version || "current") === toVersion);
    
    const targetDocsToDelete = snapshot.docs.filter(docSnap => {
      const r = docSnap.data() as ArmyRatingRecord;
      return (r.version || "current") === toVersion;
    });

    targetDocsToDelete.forEach(d => {
      batch.delete(d.ref);
    });

    const idMap: { [oldId: string]: string } = {};
    sourceRecords.forEach(r => {
      idMap[r.id] = doc(collection(db, RECORDS_COL)).id;
    });

    const oldCurrentIdToNewCurrentIdMap: { [oldId: string]: string } = {};
    if (batchUpdates && batchUpdates.length > 0) {
      oldCurrentRecords.forEach(oldR => {
        const sourceR = sourceRecords.find(sr => sr.name.trim().toLowerCase() === oldR.name.trim().toLowerCase() && sr.rank === oldR.rank);
        if (sourceR && idMap[sourceR.id]) {
          oldCurrentIdToNewCurrentIdMap[oldR.id] = idMap[sourceR.id];
        }
      });
    }

    sourceRecords.forEach(record => {
      const newId = idMap[record.id];
      if (!newId) return;

      const clonedRecord: ArmyRatingRecord = {
        ...record,
        id: newId,
        raterId: idMap[record.raterId] || (record.raterId ? record.raterId : ""),
        seniorRaterId: idMap[record.seniorRaterId] || (record.seniorRaterId ? record.seniorRaterId : ""),
        reviewerId: idMap[record.reviewerId] || (record.reviewerId ? record.reviewerId : ""),
        version: toVersion
      };

      if (batchUpdates && batchUpdates.length > 0) {
        const oldCurrentMatches = oldCurrentRecords.find(ocr => ocr.name.trim().toLowerCase() === record.name.trim().toLowerCase() && ocr.rank === record.rank);
        if (oldCurrentMatches) {
          const update = batchUpdates.find(u => u.id === oldCurrentMatches.id);
          if (update) {
            clonedRecord.ncoerStatus = update.ncoerStatus;
            clonedRecord.priorThru = update.priorThru;
            clonedRecord.priorDueHqda = update.priorDueHqda;
            if (update.lateRaterId) {
              clonedRecord.lateRaterId = oldCurrentIdToNewCurrentIdMap[update.lateRaterId] || update.lateRaterId;
            }
            if (update.lateSeniorRaterId) {
              clonedRecord.lateSeniorRaterId = oldCurrentIdToNewCurrentIdMap[update.lateSeniorRaterId] || update.lateSeniorRaterId;
            }
          }
        }
      }

      const ref = doc(db, RECORDS_COL, newId);
      batch.set(ref, {
        ...clonedRecord,
        userId,
        schemeId,
        updatedAt: serverTimestamp()
      });

      if (toVersion === "current") {
        const historyRef = doc(collection(ref, HISTORY_COL));
        batch.set(historyRef, {
          ...clonedRecord,
          userId,
          schemeId,
          historyId: historyRef.id,
          snapshotAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          isCopyAction: true
        });
      }
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, RECORDS_COL);
  }
}

export async function deleteArchive(
  userId: string,
  schemeId: string,
  archiveId: string
): Promise<void> {
  const batch = writeBatch(db);
  try {
    const q = query(
      collection(db, RECORDS_COL),
      where("userId", "==", userId),
      where("schemeId", "==", schemeId),
      where("version", "==", archiveId)
    );
    const snapshot = await getDocs(q);
    snapshot.docs.forEach(d => {
      batch.delete(d.ref);
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, RECORDS_COL);
  }
}

export async function archiveCurrentVersion(
  userId: string,
  schemeId: string,
  effectiveAsOf: string
): Promise<string> {
  const batch = writeBatch(db);
  const dateStr = effectiveAsOf ? effectiveAsOf.replace(/[^a-zA-Z0-9_\-]/g, "") : new Date().toISOString().split("T")[0];
  const archiveId = `archive_${dateStr}_${Date.now()}`;

  try {
    const q = query(
      collection(db, RECORDS_COL),
      where("userId", "==", userId),
      where("schemeId", "==", schemeId)
    );
    const snapshot = await getDocs(q);

    const allRecords = snapshot.docs.map(d => d.data() as ArmyRatingRecord);
    const currentRecords = allRecords.filter(r => (r.version || "current") === "current");

    if (currentRecords.length === 0) {
      return "";
    }

    const idMap: { [oldId: string]: string } = {};
    currentRecords.forEach(r => {
      idMap[r.id] = doc(collection(db, RECORDS_COL)).id;
    });

    currentRecords.forEach(record => {
      const newId = idMap[record.id];
      if (!newId) return;

      const clonedRecord: ArmyRatingRecord = {
        ...record,
        id: newId,
        raterId: idMap[record.raterId] || (record.raterId ? record.raterId : ""),
        seniorRaterId: idMap[record.seniorRaterId] || (record.seniorRaterId ? record.seniorRaterId : ""),
        reviewerId: idMap[record.reviewerId] || (record.reviewerId ? record.reviewerId : ""),
        version: archiveId
      };

      const ref = doc(db, RECORDS_COL, newId);
      batch.set(ref, {
        ...clonedRecord,
        userId,
        schemeId,
        updatedAt: serverTimestamp()
      });
    });

    await batch.commit();
    return archiveId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, RECORDS_COL);
    throw error;
  }
}

export async function restoreRecordHistory(recordId: string, historyData: any): Promise<void> {
  const { historyId, snapshotAt, id: histId, parentRecordId, isHistoryEntry, updatedAt, ...rest } = historyData;
  const recordRef = doc(db, RECORDS_COL, recordId);
  try {
    // Save current as history before restoring
    const currentSnap = await getDoc(recordRef);
    if (currentSnap.exists()) {
      const historyColRef = collection(recordRef, HISTORY_COL);
      await addDoc(historyColRef, {
        ...currentSnap.data(),
        snapshotAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    }

    // Restore
    await setDoc(recordRef, {
      ...rest,
      id: recordId,
      updatedAt: serverTimestamp()
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${RECORDS_COL}/${recordId}`);
    throw error;
  }
}

export function subscribeToNotes(
  schemeId: string,
  onUpdate: (notes: Note[]) => void,
  onError?: (error: Error) => void
) {
  const q = query(
    collection(db, NOTES_COL),
    where("schemeId", "==", schemeId),
    orderBy("createdAt", "asc")
  );
  
  return onSnapshot(q, (snapshot) => {
    const notes = snapshot.docs.map(d => ({
      ...d.data(),
      id: d.id,
      createdAt: d.data().createdAt?.toMillis?.() || Date.now()
    })) as Note[];
    onUpdate(notes);
  }, (error) => {
    console.error("Notes subscription failed:", error);
    if (onError) onError(error);
    else handleFirestoreError(error, OperationType.LIST, NOTES_COL);
  });
}

export async function addNote(
  userId: string,
  schemeId: string,
  soldierName: string,
  content: string
): Promise<string> {
  const noteRef = doc(collection(db, NOTES_COL));
  const newNote = {
    id: noteRef.id,
    schemeId,
    userId,
    soldierName: soldierName.trim().toLowerCase(),
    content,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };
  try {
    await setDoc(noteRef, newNote);
    return noteRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `${NOTES_COL}/${noteRef.id}`);
  }
}

export async function updateNote(
  noteId: string,
  content: string
): Promise<void> {
  const noteRef = doc(db, NOTES_COL, noteId);
  try {
    await updateDoc(noteRef, {
      content,
      updatedAt: serverTimestamp()
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${NOTES_COL}/${noteId}`);
  }
}

export async function deleteNote(noteId: string): Promise<void> {
  const noteRef = doc(db, NOTES_COL, noteId);
  try {
    await deleteDoc(noteRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${NOTES_COL}/${noteId}`);
  }
}

// --- ACCOUNT CREDENTIAL MIGRATION HELPERS ---

let accountMigrationInProgress = false;

export function isAccountMigrationInProgress(): boolean {
  return accountMigrationInProgress;
}

export function setAccountMigrationInProgress(inProgress: boolean): void {
  accountMigrationInProgress = inProgress;
}

export interface AccountMigrationSnapshot {
  oldUserId: string;
  schemes: any[];
  records: any[];
  notes: any[];
  historyByRecordId: Record<string, any[]>;
}

async function commitOpsInChunks(ops: Array<(batch: WriteBatch) => void>): Promise<void> {
  const CHUNK_SIZE = 400;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const chunk = ops.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    chunk.forEach(op => op(batch));
    await batch.commit();
  }
}

export async function exportAccountDataForMigration(userId: string): Promise<AccountMigrationSnapshot> {
  try {
    const schemesQ = query(collection(db, SCHEMES_COL), where("userId", "==", userId));
    const recordsQ = query(collection(db, RECORDS_COL), where("userId", "==", userId));
    const notesQ = query(collection(db, NOTES_COL), where("userId", "==", userId));

    const [schemesSnap, recordsSnap, notesSnap] = await Promise.all([
      getDocs(schemesQ),
      getDocs(recordsQ),
      getDocs(notesQ),
    ]);

    const schemes = schemesSnap.docs.map(d => ({ ...d.data(), id: d.id }));
    const records = recordsSnap.docs.map(d => ({ ...d.data(), id: d.id }));
    const notes = notesSnap.docs.map(d => ({ ...d.data(), id: d.id }));

    const historyByRecordId: Record<string, any[]> = {};
    await Promise.all(
      records.map(async (rec) => {
        try {
          const histSnap = await getDocs(collection(db, RECORDS_COL, rec.id, HISTORY_COL));
          if (!histSnap.empty) {
            historyByRecordId[rec.id] = histSnap.docs.map(hd => ({ ...hd.data(), _docId: hd.id }));
          }
        } catch (err) {
          console.warn(`Failed to export history for record ${rec.id}:`, err);
        }
      })
    );

    return {
      oldUserId: userId,
      schemes,
      records,
      notes,
      historyByRecordId,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, SCHEMES_COL);
  }
}

export async function commitAccountMigration(
  snapshot: AccountMigrationSnapshot,
  newUserId: string,
  previousActiveSchemeId?: string | null
): Promise<{ schemeIdMap: Record<string, string>; newActiveSchemeId: string | null }> {
  const schemeIdMap: Record<string, string> = {};
  const recordIdMap: Record<string, string> = {};

  snapshot.schemes.forEach((s) => {
    schemeIdMap[s.id] = doc(collection(db, SCHEMES_COL)).id;
  });

  snapshot.records.forEach((r) => {
    if (schemeIdMap[r.schemeId]) {
      recordIdMap[r.id] = doc(collection(db, RECORDS_COL)).id;
    }
  });

  const remapId = (val: any) => {
    if (typeof val === "string" && recordIdMap[val]) {
      return recordIdMap[val];
    }
    return val;
  };

  // 1. Create schemes first (required by Firestore security rules before records/notes can reference them)
  const schemeOps: Array<(batch: WriteBatch) => void> = [];
  snapshot.schemes.forEach((s) => {
    const newSchemeId = schemeIdMap[s.id];
    const schemeRef = doc(db, SCHEMES_COL, newSchemeId);
    const schemePayload: Record<string, any> = {
      id: newSchemeId,
      name: (typeof s.name === "string" && s.name.trim()) ? s.name.slice(0, 150) : "Rating Scheme",
      userId: newUserId,
      isShared: !!s.isShared,
      allowEdit: !!s.allowEdit,
      allowEditCurrent: !!s.allowEditCurrent,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (typeof s.effectiveAsOf === "string") schemePayload.effectiveAsOf = s.effectiveAsOf;
    if (typeof s.proposedEffectiveDateFuture === "string") schemePayload.proposedEffectiveDateFuture = s.proposedEffectiveDateFuture;
    if (typeof s.proposedEffectiveDateAlternate === "string") schemePayload.proposedEffectiveDateAlternate = s.proposedEffectiveDateAlternate;

    schemeOps.push((batch) => batch.set(schemeRef, schemePayload));
  });

  try {
    await commitOpsInChunks(schemeOps);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, SCHEMES_COL);
  }

  // 2. Create records, history snapshots, and notes
  const dependentOps: Array<(batch: WriteBatch) => void> = [];

  snapshot.records.forEach((r) => {
    const newSchemeId = schemeIdMap[r.schemeId];
    const newRecordId = recordIdMap[r.id];
    if (!newSchemeId || !newRecordId) return;

    const recordRef = doc(db, RECORDS_COL, newRecordId);
    const cleanRecord: Record<string, any> = {};
    Object.entries(r).forEach(([k, v]) => {
      if (v !== undefined) cleanRecord[k] = v;
    });

    const recordVersion = typeof r.version === "string" ? r.version : "current";
    const recordPayload: Record<string, any> = {
      ...cleanRecord,
      id: newRecordId,
      schemeId: newSchemeId,
      userId: newUserId,
      version: recordVersion,
      element: typeof r.element === "string" ? r.element : "",
      rank: typeof r.rank === "string" ? r.rank : "",
      name: typeof r.name === "string" ? r.name : "",
      role: typeof r.role === "string" ? r.role : "",
      raterId: remapId(r.raterId),
      seniorRaterId: remapId(r.seniorRaterId),
      reviewerId: remapId(r.reviewerId),
      updatedAt: serverTimestamp(),
    };
    if (r.corNewRaterId !== undefined) recordPayload.corNewRaterId = remapId(r.corNewRaterId);
    if (r.lateRaterId !== undefined) recordPayload.lateRaterId = remapId(r.lateRaterId);
    if (r.lateSeniorRaterId !== undefined) recordPayload.lateSeniorRaterId = remapId(r.lateSeniorRaterId);
    if (r.parentRecordId !== undefined) recordPayload.parentRecordId = remapId(r.parentRecordId);

    dependentOps.push((batch) => batch.set(recordRef, recordPayload));

    const histEntries = snapshot.historyByRecordId[r.id] || [];
    histEntries.forEach((h) => {
      const histRef = doc(collection(recordRef, HISTORY_COL));
      const { _docId, ...restHist } = h;
      const cleanHist: Record<string, any> = {};
      Object.entries(restHist).forEach(([k, v]) => {
        if (v !== undefined) cleanHist[k] = v;
      });
      const histPayload: Record<string, any> = {
        ...cleanHist,
        id: newRecordId,
        historyId: histRef.id,
        schemeId: newSchemeId,
        userId: newUserId,
        version: typeof h.version === "string" ? h.version : recordVersion,
        raterId: remapId(h.raterId),
        seniorRaterId: remapId(h.seniorRaterId),
        reviewerId: remapId(h.reviewerId),
        snapshotAt: h.snapshotAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (h.corNewRaterId !== undefined) histPayload.corNewRaterId = remapId(h.corNewRaterId);
      if (h.lateRaterId !== undefined) histPayload.lateRaterId = remapId(h.lateRaterId);
      if (h.lateSeniorRaterId !== undefined) histPayload.lateSeniorRaterId = remapId(h.lateSeniorRaterId);

      dependentOps.push((batch) => batch.set(histRef, histPayload));
    });
  });

  snapshot.notes.forEach((n) => {
    const newSchemeId = schemeIdMap[n.schemeId];
    if (!newSchemeId) return;
    const noteRef = doc(collection(db, NOTES_COL));
    dependentOps.push((batch) =>
      batch.set(noteRef, {
        id: noteRef.id,
        schemeId: newSchemeId,
        userId: newUserId,
        soldierName: typeof n.soldierName === "string" ? n.soldierName.trim().toLowerCase() : "",
        content: typeof n.content === "string" ? n.content : "",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  });

  try {
    await commitOpsInChunks(dependentOps);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, RECORDS_COL);
  }

  const newActiveSchemeId =
    previousActiveSchemeId && schemeIdMap[previousActiveSchemeId]
      ? schemeIdMap[previousActiveSchemeId]
      : Object.values(schemeIdMap)[0] || null;

  return { schemeIdMap, newActiveSchemeId };
}

export async function cleanupOldAccountData(snapshot: AccountMigrationSnapshot): Promise<void> {
  // Delete dependent history, records, and notes BEFORE deleting schemes (so security rules still see scheme ownership)
  const dependentDeleteOps: Array<(batch: WriteBatch) => void> = [];

  snapshot.records.forEach((r) => {
    const histEntries = snapshot.historyByRecordId[r.id] || [];
    histEntries.forEach((h) => {
      if (h._docId) {
        dependentDeleteOps.push((batch) =>
          batch.delete(doc(db, RECORDS_COL, r.id, HISTORY_COL, h._docId))
        );
      }
    });
    dependentDeleteOps.push((batch) => batch.delete(doc(db, RECORDS_COL, r.id)));
  });

  snapshot.notes.forEach((n) => {
    dependentDeleteOps.push((batch) => batch.delete(doc(db, NOTES_COL, n.id)));
  });

  await commitOpsInChunks(dependentDeleteOps);

  const schemeDeleteOps: Array<(batch: WriteBatch) => void> = snapshot.schemes.map((s) => (batch) =>
    batch.delete(doc(db, SCHEMES_COL, s.id))
  );
  await commitOpsInChunks(schemeDeleteOps);
}
