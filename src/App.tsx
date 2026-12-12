/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from "react";
import { ArmyRatingRecord, RatingRole, RatingScheme, formatNameToLastFirstRank, isLooksLikeId } from "./types";
import { INITIAL_RECORDS, generateSampleRecords } from "./sampleData";
import RatingForm from "./components/RatingForm";
import RatingTable from "./components/RatingTable";
import OrgChartPreview from "./components/OrgChartPreview";
import ConfirmDialog from "./components/ConfirmDialog";
import Auth from "./components/Auth";
import SchemeSelector from "./components/SchemeSelector";
import GlobalExportDropdown from "./components/GlobalExportDropdown";
import { Network, List, Shield, HelpCircle, Users, Layers, Sparkles, LogIn, Cloud, Smartphone, Monitor, Trash2, AlertTriangle } from "lucide-react";
import { auth } from "./lib/firebase";
import { onAuthStateChanged, User, signInAnonymously } from "firebase/auth";
import { 
  subscribeToSchemes, 
  subscribeToRecords, 
  saveRecord, 
  deleteRecord as dbDeleteRecord,
  deleteRecordAndCleanLinks,
  batchSaveRecords,
  deleteScheme,
  renameScheme,
  overwriteSchemeRecords,
  toggleSchemeShare,
  getScheme,
  duplicateScheme,
  createDefaultScheme,
  toggleSchemeEdit,
  toggleSchemeEditCurrent,
  copyVersion,
  archiveCurrentVersion,
  deleteArchive,
  updateSchemeDates,
  updateHistoryRecord,
  isAccountMigrationInProgress
} from "./lib/firebaseService";
import { Share2, Link, Globe, Lock, CheckCircle2, History as HistoryIcon } from "lucide-react";

const STORAGE_KEY = "army_rating_scheme_records";
const ACTIVE_SCHEME_KEY = "army_rating_active_scheme_id";

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [schemes, setSchemes] = useState<RatingScheme[]>([]);
  const [activeSchemeId, setActiveSchemeId] = useState<string | null>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get("share") || localStorage.getItem(ACTIVE_SCHEME_KEY);
    } catch (e) {
      console.warn("localStorage not available:", e);
      return null;
    }
  });
  const [records, setRecords] = useState<ArmyRatingRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [authChecked, setAuthChecked] = useState(false);
  const [sharedScheme, setSharedScheme] = useState<RatingScheme | null>(null);
  const [copySuccess, setCopySuccess] = useState(false);
  const [selectedVersion, setSelectedVersion] = useState<string>("current");
  const [authRefreshTick, setAuthRefreshTick] = useState(0);

  const handleAccountUpdated = (updatedUser: User | null, newActiveSchemeId?: string) => {
    if (newActiveSchemeId) {
      try {
        localStorage.setItem(ACTIVE_SCHEME_KEY, newActiveSchemeId);
      } catch (e) {
        // ignore storage errors
      }
      setActiveSchemeId(newActiveSchemeId);
    }
    if (updatedUser) {
      setUser(updatedUser);
    }
    setAuthRefreshTick(t => t + 1);
  };

  // Safety fallback for loading state
  useEffect(() => {
    const timer = setTimeout(() => {
      if (isLoading) {
        console.warn("Loading timeout reached, forcing app to display.");
        setIsLoading(false);
      }
    }, 5000); // 5 second safety net
    return () => clearTimeout(timer);
  }, [isLoading]);

  const [activeTab, setActiveTab] = useState<"chart" | "table">("table");
  const [editingRecord, setEditingRecord] = useState<ArmyRatingRecord | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [confirmConfig, setConfirmConfig] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    confirmLabel: string;
    cancelLabel: string;
    onConfirm: () => void;
    variant: "danger" | "warning" | "info" | "question";
  } | null>(null);

  const closeConfirm = () => {
    setConfirmConfig(null);
  };

  const [pendingRaterChange, setPendingRaterChange] = useState<{
    record: ArmyRatingRecord;
    ratees: ArmyRatingRecord[];
    newSeniorRaterId: string;
    newSeniorRaterName: string;
    oldRaterName: string;
  } | null>(null);

  const [pendingEffectiveDate, setPendingEffectiveDate] = useState(() => {
    const today = new Date();
    return today.toISOString().split("T")[0];
  });

  // Auth Listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (u) => {
      if (isAccountMigrationInProgress()) {
        return;
      }
      if (u) {
        setUser(u);
        setAuthChecked(true);
      } else {
        // If not signed in, sign in anonymously to satisfy Firestore rules silently
        try {
          await signInAnonymously(auth);
        } catch (error) {
          console.warn("Anonymous auth not enabled or restricted, running in offline/local guest mode.");
          setUser(null);
          setAuthChecked(true);
        }
      }
    });
    return () => unsubscribe();
  }, []);

  // Load local records if no active scheme (Guest Mode / Offline Sandbox)
  useEffect(() => {
    if (authChecked && !activeSchemeId) {
      setIsLoading(false);
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        try {
          const parsed = JSON.parse(saved) as ArmyRatingRecord[];
          // If it contains the old default data, reset it to the new INITIAL_RECORDS
          const hasOldData = parsed.some(r => [
            "Morris, Patrick", "Cadle, David", "Smith, John", "Morris, Aaron", 
            "Becker, Michael", "Leader, Chad", "Brough, Regan", "Brimhall, Luke",
            "Perez, Xavier", "Burbank, Christopher", "Pers, Eric"
          ].includes(r.name));
          if (hasOldData) {
            const freshRecords = generateSampleRecords();
            setRecords(freshRecords);
            localStorage.setItem(STORAGE_KEY, JSON.stringify(freshRecords));
          } else {
            setRecords(parsed);
          }
        } catch (e) {
          setRecords(generateSampleRecords());
        }
      } else {
        setRecords(generateSampleRecords());
      }
    }
  }, [activeSchemeId, authChecked]);

  // Fetch shared scheme metadata if not owned by current user
  useEffect(() => {
    const fetchMetadata = async () => {
      if (!activeSchemeId) {
        setSharedScheme(null);
        if (authChecked && !user) setIsLoading(false);
        return;
      }

      // Check if we already have it in our schemes (if logged in)
      const owned = schemes.find(s => s.id === activeSchemeId);
      if (owned) {
        setSharedScheme(null);
        setIsLoading(false);
        return;
      }

      // If not owned, we must fetch it to check if it's shared
      try {
        const scheme = await getScheme(activeSchemeId);
        if (scheme) {
          if (scheme.isShared) {
            setSharedScheme(scheme);
          } else {
            // It exists but it's not shared anymore
            setSharedScheme(null);
            setActiveSchemeId(null);
            localStorage.removeItem(ACTIVE_SCHEME_KEY);
            const url = new URL(window.location.href);
            url.searchParams.delete("share");
            window.history.replaceState({}, "", url.toString());
          }
        } else {
          setSharedScheme(null);
          setActiveSchemeId(null);
          localStorage.removeItem(ACTIVE_SCHEME_KEY);
          const url = new URL(window.location.href);
          url.searchParams.delete("share");
          window.history.replaceState({}, "", url.toString());
        }
      } catch (error) {
        console.warn("Error fetching shared scheme, falling back to local Guest Mode:", error);
        setSharedScheme(null);
        setActiveSchemeId(null);
        localStorage.removeItem(ACTIVE_SCHEME_KEY);
        const url = new URL(window.location.href);
        url.searchParams.delete("share");
        window.history.replaceState({}, "", url.toString());
      } finally {
        setIsLoading(false);
      }
    };

    if (authChecked) {
      fetchMetadata();
    }
  }, [activeSchemeId, schemes, authChecked, user]);

  // Schemes Listener
  useEffect(() => {
    if (!user || user.isAnonymous) {
      setSchemes([]);
      return;
    }
    const unsubscribe = subscribeToSchemes(user.uid, async (fetchedSchemes) => {
      if (isAccountMigrationInProgress()) {
        return;
      }
      setSchemes(fetchedSchemes);
      if (fetchedSchemes.length > 0) {
        const schemeExists = fetchedSchemes.some(s => s.id === activeSchemeId);
        if (!activeSchemeId || !schemeExists) {
          setActiveSchemeId(fetchedSchemes[0].id);
        }
        setIsLoading(false);
      } else {
        // No schemes exist for this user. Create the default "Sample Rating Scheme"
        setIsLoading(true);
        try {
          const defaultSchemeId = await createDefaultScheme(user.uid);
          if (!activeSchemeId) {
            setActiveSchemeId(defaultSchemeId);
          }
        } catch (error) {
          console.error("Error creating default scheme:", error);
          setIsLoading(false);
        }
      }
    });
    return () => unsubscribe();
  }, [user, activeSchemeId, authRefreshTick]);

  // Records Listener
  useEffect(() => {
    if (!activeSchemeId) return;
    
    // When switching rating scheme profile, default to current version
    setSelectedVersion("current");
    
    // Subscribe to records if we have a schemeId
    const unsubscribe = subscribeToRecords(
      activeSchemeId, 
      (fetchedRecords) => {
        setRecords(fetchedRecords);
      },
      undefined,
      (error) => {
        console.warn("Records subscription failed, falling back to local Guest Mode:", error);
        setActiveSchemeId(null);
        localStorage.removeItem(ACTIVE_SCHEME_KEY);
        const url = new URL(window.location.href);
        url.searchParams.delete("share");
        window.history.replaceState({}, "", url.toString());
      }
    );
    return () => unsubscribe();
  }, [activeSchemeId]);

  // Update localStorage for active scheme
  useEffect(() => {
    if (activeSchemeId) {
      localStorage.setItem(ACTIVE_SCHEME_KEY, activeSchemeId);
    }
  }, [activeSchemeId]);

  const currentScheme = schemes.find(s => s.id === activeSchemeId) || sharedScheme;
  const isOwner = currentScheme?.userId === user?.uid;
  const isAnonymous = user?.isAnonymous || !user;
  const isSharedView = !!sharedScheme;

  // Helper to determine if a specific version is editable
  const canEditVersion = (version: string) => {
    if (version.startsWith("archive_")) return false; // Archives are strictly read-only
    if (!activeSchemeId) return true; // Guest mode - local storage only is always editable
    if (isOwner) return true; // Owner can edit all versions
    if (currentScheme?.isShared && currentScheme?.allowEdit) {
      if (currentScheme?.allowEditCurrent) {
        return true; // Shared link editors can edit all versions including current
      }
      // Otherwise, shared link editors can only edit future and alternate rosters
      return version === "future" || version === "alternate";
    }
    return false;
  };

  const canEditCurrentVersion = canEditVersion(selectedVersion);
  const canEdit = !activeSchemeId || isOwner || !!(currentScheme?.isShared && currentScheme?.allowEdit);

  const handleCopyVersion = async (
    fromVer: "current" | "future" | "alternate" | string,
    toVer: "current" | "future" | "alternate",
    batchUpdates?: ArmyRatingRecord[]
  ) => {
    const currentScheme = schemes.find(s => s.id === activeSchemeId) || sharedScheme;
    
    if (activeSchemeId && canEditVersion(toVer)) {
      setIsLoading(true);
      try {
        let proposedDateToUse = "";
        if (toVer === "current") {
          if (fromVer === "future") {
            proposedDateToUse = currentScheme?.proposedEffectiveDateFuture || "";
          } else if (fromVer === "alternate") {
            proposedDateToUse = currentScheme?.proposedEffectiveDateAlternate || "";
          } else if (fromVer.startsWith("archive_")) {
            const parts = fromVer.split("_");
            proposedDateToUse = parts[1] || "";
          }
        }

        if (toVer === "current") {
          // Archive the current version first
          await archiveCurrentVersion(
            currentScheme?.userId || user?.uid || "guest",
            activeSchemeId,
            currentScheme?.effectiveAsOf || ""
          );
        }
        await copyVersion(currentScheme?.userId || user?.uid || "guest", activeSchemeId, fromVer, toVer, batchUpdates);

        if (toVer === "current" && proposedDateToUse) {
          await updateSchemeDates(activeSchemeId, { effectiveAsOf: proposedDateToUse });
        }
      } catch (error) {
        console.error("Error copying version:", error);
      } finally {
        setIsLoading(false);
      }
    } else if (!activeSchemeId) {
      // Guest mode
      let updated = [...records];
      
      const oldCurrentRecords = records.filter(r => (r.version || "current") === toVer);

      if (toVer === "current") {
        // Archive current records first
        if (oldCurrentRecords.length > 0) {
          const archiveDate = currentScheme?.effectiveAsOf || new Date().toISOString().split('T')[0];
          const archiveId = `archive_${archiveDate}_${Date.now()}`;
          const archiveCloned: ArmyRatingRecord[] = oldCurrentRecords.map(r => ({
            ...r,
            id: `record_${Math.random().toString(36).substr(2, 9)}_${Date.now()}`,
            version: archiveId
          }));
          updated = [...updated, ...archiveCloned];
        }
      }

      const sourceRecords = updated.filter(r => (r.version || "current") === fromVer);
      
      const idMap: { [oldId: string]: string } = {};
      sourceRecords.forEach(r => {
        idMap[r.id] = `record_${Math.random().toString(36).substr(2, 9)}_${Date.now()}`;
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

      const cloned: ArmyRatingRecord[] = sourceRecords.map(r => {
        const newRecord = {
          ...r,
          id: idMap[r.id],
          raterId: idMap[r.raterId] || (r.raterId ? r.raterId : ""),
          seniorRaterId: idMap[r.seniorRaterId] || (r.seniorRaterId ? r.seniorRaterId : ""),
          reviewerId: idMap[r.reviewerId] || (r.reviewerId ? r.reviewerId : ""),
          version: toVer
        };

        if (batchUpdates && batchUpdates.length > 0) {
          const oldCurrentMatches = oldCurrentRecords.find(ocr => ocr.name.trim().toLowerCase() === r.name.trim().toLowerCase() && ocr.rank === r.rank);
          if (oldCurrentMatches) {
            const update = batchUpdates.find(u => u.id === oldCurrentMatches.id);
            if (update) {
              newRecord.ncoerStatus = update.ncoerStatus;
              newRecord.priorThru = update.priorThru;
              newRecord.priorDueHqda = update.priorDueHqda;
              if (update.lateRaterId) {
                newRecord.lateRaterId = oldCurrentIdToNewCurrentIdMap[update.lateRaterId] || update.lateRaterId;
              }
              if (update.lateSeniorRaterId) {
                newRecord.lateSeniorRaterId = oldCurrentIdToNewCurrentIdMap[update.lateSeniorRaterId] || update.lateSeniorRaterId;
              }
            }
          }
        }
        return newRecord;
      });
      
      const remaining = updated.filter(r => (r.version || "current") !== toVer);
      const finalUpdated = [...remaining, ...cloned];
      setRecords(finalUpdated);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(finalUpdated));
    }
  };

  const handleDeleteArchive = async (archiveId: string) => {
    if (activeSchemeId) {
      setIsLoading(true);
      try {
        const currentScheme = schemes.find(s => s.id === activeSchemeId) || sharedScheme;
        await deleteArchive(
          currentScheme?.userId || user?.uid || "guest",
          activeSchemeId,
          archiveId
        );
      } catch (error) {
        console.error("Error deleting archive:", error);
      } finally {
        setIsLoading(false);
      }
    } else {
      // Guest mode
      const finalUpdated = records.filter(r => r.version !== archiveId);
      setRecords(finalUpdated);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(finalUpdated));
    }
  };

  const getRaterNameInApp = (raterId: string) => {
    if (!raterId || raterId === "-") return "-";
    const r = records.find(rec => rec.id === raterId);
    if (r) {
      if (r.rank) {
        return `${r.name} (${r.rank})`;
      }
      return r.name;
    }
    const formatted = formatNameToLastFirstRank(raterId);
    return formatted || (isLooksLikeId(raterId) ? "Unassigned" : raterId);
  };

  // Add or edit a record
  const handleSaveRecord = async (record: ArmyRatingRecord, bypassCheck = false) => {
    const currentScheme = schemes.find(s => s.id === activeSchemeId) || sharedScheme;
    
    const recordWithVersion = {
      ...record,
      version: record.version || (editingRecord ? (editingRecord.version || "current") : selectedVersion)
    };

    if (!bypassCheck) {
      const oldRecord = records.find(r => r.id === record.id);
      if (oldRecord && oldRecord.raterId !== record.raterId) {
        const activeVersion = record.version || selectedVersion || "current";
        // Find ratees who have this soldier as their rater in this version and whose Senior Rater is not already the new rater
        const rateesToUpdate = records.filter(
          r => r.raterId === record.id && (r.version || "current") === activeVersion && r.seniorRaterId !== record.raterId
        );

        if (rateesToUpdate.length > 0) {
          setPendingRaterChange({
            record,
            ratees: rateesToUpdate,
            newSeniorRaterId: record.raterId,
            newSeniorRaterName: getRaterNameInApp(record.raterId),
            oldRaterName: getRaterNameInApp(oldRecord.raterId)
          });
          setPendingEffectiveDate(record.raterEffectiveDate || new Date().toISOString().split("T")[0]);
          return;
        }
      }
    }
    
    if (activeSchemeId && canEditVersion(recordWithVersion.version || "current")) {
      if (recordWithVersion.isHistoryEntry && recordWithVersion.parentRecordId) {
        // This is a history entry (e.g. Projected version being edited from history)
        await updateHistoryRecord(recordWithVersion.parentRecordId, recordWithVersion.id, recordWithVersion);
        
        // Also, if it's a "future" version, try to find a matching record in main collection to keep them in sync
        if (recordWithVersion.version === "future") {
          const mainProjected = records.find(r => 
            r.version === "future" && 
            r.name === recordWithVersion.name && 
            r.id !== recordWithVersion.parentRecordId
          );
          if (mainProjected) {
            await saveRecord({ ...recordWithVersion, id: mainProjected.id, isHistoryEntry: false, parentRecordId: undefined }, currentScheme?.userId || user?.uid || "guest", activeSchemeId);
          }
        }
      } else {
        await saveRecord(recordWithVersion, currentScheme?.userId || user?.uid || "guest", activeSchemeId);
        
        // Sync NCOER status and ETP fields across all versions of this soldier in Firebase
        const searchName = recordWithVersion.name.trim().toLowerCase();
        const syncedFields = {
          ncoerStatus: recordWithVersion.ncoerStatus,
          isCustomStatus: recordWithVersion.isCustomStatus,
          ncoerStatusDate: recordWithVersion.ncoerStatusDate,
          priorThru: recordWithVersion.priorThru,
          priorDueHqda: recordWithVersion.priorDueHqda,
          etpReason: recordWithVersion.etpReason,
          etpStatus: recordWithVersion.etpStatus,
          etpApprovedDate: recordWithVersion.etpApprovedDate,
          etpNotes: recordWithVersion.etpNotes
        };
        const matchesToSync = records.filter(r => 
          r.id !== recordWithVersion.id && 
          r.name.trim().toLowerCase() === searchName
        );
        if (matchesToSync.length > 0) {
          const syncedRecords = matchesToSync.map(r => ({
            ...r,
            ...syncedFields
          }));
          await batchSaveRecords(syncedRecords, currentScheme?.userId || user?.uid || "guest", activeSchemeId);
        }
      }
    } else if (!activeSchemeId) {
      const exists = records.some(r => r.id === record.id);
      let updated: ArmyRatingRecord[];
      if (exists) {
        updated = records.map(r => r.id === record.id ? recordWithVersion : r);
      } else {
        updated = [...records, recordWithVersion];
      }
      
      // Sync NCOER status and ETP fields across all versions of this soldier in Guest Mode
      const searchName = recordWithVersion.name.trim().toLowerCase();
      const syncedFields = {
        ncoerStatus: recordWithVersion.ncoerStatus,
        isCustomStatus: recordWithVersion.isCustomStatus,
        ncoerStatusDate: recordWithVersion.ncoerStatusDate,
        priorThru: recordWithVersion.priorThru,
        priorDueHqda: recordWithVersion.priorDueHqda,
        etpReason: recordWithVersion.etpReason,
        etpStatus: recordWithVersion.etpStatus,
        etpApprovedDate: recordWithVersion.etpApprovedDate,
        etpNotes: recordWithVersion.etpNotes
      };
      updated = updated.map(r => {
        if (r.id !== recordWithVersion.id && r.name.trim().toLowerCase() === searchName) {
          return { ...r, ...syncedFields };
        }
        return r;
      });

      setRecords(updated);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    }
    setIsFormOpen(false);
    setEditingRecord(null);
  };

  const handleConfirmRaterChainUpdate = async (updateRatees: boolean) => {
    if (!pendingRaterChange) return;
    const { record, ratees, newSeniorRaterId } = pendingRaterChange;
    const currentScheme = schemes.find(s => s.id === activeSchemeId) || sharedScheme;
    const recordWithVersion = {
      ...record,
      version: record.version || (editingRecord ? (editingRecord.version || "current") : selectedVersion)
    };

    if (updateRatees) {
      const updatedRateesList = ratees.map(r => ({
        ...r,
        seniorRaterId: newSeniorRaterId,
        seniorRaterEffectiveDate: pendingEffectiveDate
      }));

      if (activeSchemeId && canEditVersion(recordWithVersion.version || "current")) {
        const recordsToSave = [recordWithVersion, ...updatedRateesList];
        await batchSaveRecords(recordsToSave, currentScheme?.userId || user?.uid || "guest", activeSchemeId);
      } else if (!activeSchemeId) {
        let updated = records.map(r => {
          if (r.id === record.id) return recordWithVersion;
          const matchingRatee = updatedRateesList.find(ur => ur.id === r.id);
          if (matchingRatee) return matchingRatee;
          return r;
        });
        setRecords(updated);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
      }
    } else {
      if (activeSchemeId && canEditVersion(recordWithVersion.version || "current")) {
        await saveRecord(recordWithVersion, currentScheme?.userId || user?.uid || "guest", activeSchemeId);
      } else if (!activeSchemeId) {
        const exists = records.some(r => r.id === record.id);
        let updated: ArmyRatingRecord[];
        if (exists) {
          updated = records.map(r => r.id === record.id ? recordWithVersion : r);
        } else {
          updated = [...records, recordWithVersion];
        }
        setRecords(updated);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
      }
    }

    setPendingRaterChange(null);
    setIsFormOpen(false);
    setEditingRecord(null);
  };

  // Delete a record
  const handleDeleteRecord = (id: string) => {
    const recordToDelete = records.find(r => r.id === id);
    const displayName = recordToDelete ? `${recordToDelete.rank} ${recordToDelete.name}` : "this individual";

    setConfirmConfig({
      isOpen: true,
      title: "Remove Soldier from Roster",
      message: `Are you sure you want to remove ${displayName} from the rating scheme? This action is irreversible and will clear any rating chain links pointing to this individual.`,
      confirmLabel: "REMOVE SOLDIER",
      cancelLabel: "KEEP SOLDIER",
      variant: "danger",
      onConfirm: async () => {
        try {
          const currentScheme = schemes.find(s => s.id === activeSchemeId) || sharedScheme;
          
          // Immediate UI update for better UX
          const updated = records.filter(r => r.id !== id);
          const cleaned = updated.map(r => ({
            ...r,
            raterId: r.raterId === id ? "" : r.raterId,
            seniorRaterId: r.seniorRaterId === id ? "" : r.seniorRaterId,
            reviewerId: r.reviewerId === id ? "" : r.reviewerId
          }));
          setRecords(cleaned);

          if (activeSchemeId && canEditVersion(recordToDelete?.version || "current")) {
            // In Firebase, use the atomic atomic operation
            await deleteRecordAndCleanLinks(
              id, 
              records, 
              currentScheme?.userId || user?.uid || "guest", 
              activeSchemeId
            );
          } else if (!activeSchemeId) {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(cleaned));
          }
        } catch (error) {
          console.error("Failed to delete record:", error);
          // Re-fetch or re-sync if failed? Subscription should handle it if it didn't actually delete
        }
      }
    });
  };

  // Import CSV rows
  const handleImportCSV = async (newRecords: ArmyRatingRecord[], append: boolean) => {
    const currentScheme = schemes.find(s => s.id === activeSchemeId) || sharedScheme;
    
    const newRecordsWithVersion = newRecords.map(r => ({
      ...r,
      version: r.version || selectedVersion
    })).filter(r => canEditVersion(r.version || "current"));

    if (activeSchemeId && canEditVersion(selectedVersion)) {
      if (append) {
        await batchSaveRecords(newRecordsWithVersion, currentScheme?.userId || user?.uid || "guest", activeSchemeId);
      } else {
        const otherVersionsRecords = records.filter(r => (r.version || "current") !== selectedVersion);
        const combined = [...otherVersionsRecords, ...newRecordsWithVersion];
        await overwriteSchemeRecords(combined, currentScheme?.userId || user?.uid || "guest", activeSchemeId);
      }
    } else if (!activeSchemeId) {
      const otherVersionsRecords = records.filter(r => (r.version || "current") !== selectedVersion);
      const updated = append ? [...records, ...newRecordsWithVersion] : [...otherVersionsRecords, ...newRecordsWithVersion];
      setRecords(updated);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    }
  };

  const handleSchemeDelete = (id: string) => {
    const schemeToDelete = schemes.find(s => s.id === id);
    if (!schemeToDelete) return;

    setConfirmConfig({
      isOpen: true,
      title: "Delete Rating Profile",
      message: `Are you sure you want to delete the profile "${schemeToDelete.name}"? All ${records.length} records within this profile will be permanently removed.`,
      confirmLabel: "DELETE PROFILE",
      cancelLabel: "CANCEL",
      variant: "danger",
      onConfirm: async () => {
        if (!user) return;
        await deleteScheme(user.uid, id);
        if (activeSchemeId === id) {
          const remaining = schemes.filter(s => s.id !== id);
          setActiveSchemeId(remaining.length > 0 ? remaining[0].id : null);
        }
      }
    });
  };

  const handleRenameScheme = async (id: string, newName: string) => {
    if (!user) return;
    await renameScheme(id, newName);
  };

  const handleUpdateEffectiveAsOf = async (dateVal: string) => {
    if (!activeSchemeId || !canEditVersion("current")) return;
    try {
      await updateSchemeDates(activeSchemeId, { effectiveAsOf: dateVal });
    } catch (error) {
      console.error("Error updating effective as of date:", error);
    }
  };

  const handleUpdateProposedEffectiveDate = async (version: "future" | "alternate", dateVal: string) => {
    if (!activeSchemeId || !canEditVersion(version)) return;
    try {
      if (version === "future") {
        await updateSchemeDates(activeSchemeId, { proposedEffectiveDateFuture: dateVal });
      } else {
        await updateSchemeDates(activeSchemeId, { proposedEffectiveDateAlternate: dateVal });
      }
    } catch (error) {
      console.error(`Error updating proposed effective date for ${version}:`, error);
    }
  };

  const handleDuplicateScheme = async (id: string) => {
    if (!user) return;
    const schemeToDuplicate = schemes.find(s => s.id === id);
    if (!schemeToDuplicate) return;

    setIsLoading(true);
    try {
      const newSchemeId = await duplicateScheme(user.uid, id, schemeToDuplicate.name);
      setActiveSchemeId(newSchemeId);
    } catch (error) {
      console.error("Error duplicating scheme:", error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleToggleShare = async () => {
    if (!user || !activeSchemeId) return;
    const currentScheme = schemes.find(s => s.id === activeSchemeId);
    if (!currentScheme) return;

    const newSharedStatus = !currentScheme.isShared;
    await toggleSchemeShare(activeSchemeId, newSharedStatus);
  };

  const handleCopyShareLink = () => {
    if (!activeSchemeId) return;
    const url = `${window.location.origin}${window.location.pathname}?share=${activeSchemeId}`;
    navigator.clipboard.writeText(url);
    setCopySuccess(true);
    setTimeout(() => setCopySuccess(false), 2000);
  };

  // Open form for adding
  const handleAddClick = () => {
    setEditingRecord(null);
    setIsFormOpen(true);
  };

  // Open form for editing
  const handleEditClick = (record: ArmyRatingRecord) => {
    setEditingRecord(record);
    setIsFormOpen(true);
  };

  // Form cancel
  const handleFormCancel = () => {
    setEditingRecord(null);
    setIsFormOpen(false);
  };

  // Get unique archived versions
  const archivedVersions = React.useMemo(() => {
    const versions = new Set<string>();
    records.forEach(r => {
      if (r.version && r.version.startsWith("archive_")) {
        versions.add(r.version);
      }
    });
    return Array.from(versions).map(ver => {
      const parts = ver.split("_");
      const datePart = parts[1] || "Not Set";
      const timestampPart = parseInt(parts[2] || "0", 10);
      const archivedAt = timestampPart ? new Date(timestampPart).toLocaleString() : "Unknown Date";
      return {
        id: ver,
        effectiveAsOf: datePart,
        archivedAt,
        timestamp: timestampPart
      };
    }).sort((a, b) => b.timestamp - a.timestamp);
  }, [records]);

  // Filter records based on selected version
  const filteredRecords = records.filter(r => (r.version || "current") === selectedVersion);

  // Compute live statistics for dashboard headers
  const totalCount = filteredRecords.length;
  const groupLeaderCount = filteredRecords.filter(r => r.role === RatingRole.GROUP_LEADER).length;
  const sectionLeaderCount = filteredRecords.filter(r => r.role === RatingRole.SECTION_LEADER).length;

  const rankCounts: Record<string, number> = {};
  filteredRecords.forEach(r => {
    const rk = (r.rank || "").trim().toUpperCase();
    if (rk) {
      rankCounts[rk] = (rankCounts[rk] || 0) + 1;
    }
  });

  const sortedRanks = Object.entries(rankCounts).sort((a, b) => {
    const rankOrder = ["CSM", "SGM", "1SG", "MSG", "SFC", "SSG", "SGT", "CPL", "SPC", "PFC", "PV2", "PV1"];
    const idxA = rankOrder.indexOf(a[0]);
    const idxB = rankOrder.indexOf(b[0]);
    if (idxA === -1 && idxB === -1) return a[0].localeCompare(b[0]);
    if (idxA === -1) return 1;
    if (idxB === -1) return -1;
    return idxA - idxB;
  });
  
  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="w-12 h-12 border-4 border-amber-500 border-t-transparent rounded-full animate-spin" />
          <div className="text-amber-500 font-bold text-sm uppercase tracking-widest animate-pulse">
            {activeSchemeId ? "Joining Collaborative Workspace..." : "Loading Workspace..."}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f1f5f9] flex flex-col font-sans text-slate-900 select-none">
      
      {/* Professional Polish Military Header */}
      <header className="bg-[#1e293b] text-white p-4 shadow-lg relative z-[100] border-b-2 border-slate-700 print:hidden">
        <div className="max-w-7xl mx-auto flex flex-col lg:flex-row justify-between items-center gap-4">
          
          <div className="flex items-center justify-between w-full lg:w-auto">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 bg-amber-500 rounded-sm flex items-center justify-center font-bold text-slate-900 text-lg shadow-inner">
                ★
              </div>
              <div>
                <h1 className="text-base sm:text-lg font-bold tracking-tight text-white uppercase mt-0.5">
                  Rating Scheme Tracker
                </h1>
              </div>
            </div>
            
            {/* Show Auth here on smaller screens */}
            <div className="lg:hidden">
              <Auth
                user={user}
                isSharedView={isSharedView}
                activeSchemeId={activeSchemeId}
                authRefreshTick={authRefreshTick}
                onAccountUpdated={handleAccountUpdated}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center lg:justify-start gap-2 w-full lg:w-auto">
            {activeSchemeId && (isOwner || currentScheme?.isShared) && (
              <div className="flex items-center gap-1.5 bg-slate-800/30 border border-slate-700/50 rounded px-1.5 py-1">
                <div className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-700 text-[9px] font-bold text-slate-300">
                  {currentScheme?.isShared ? <Globe className="w-2.5 h-2.5 text-emerald-400" /> : <Lock className="w-2.5 h-2.5 text-slate-500" />}
                  {currentScheme?.isShared ? "SHARED" : "NOT SHARED"}
                </div>
                {isOwner && (
                  <button
                    onClick={handleToggleShare}
                    className="text-[9px] font-bold text-blue-400 hover:text-blue-300 transition-colors uppercase tracking-tight ml-0.5"
                  >
                    {currentScheme?.isShared ? "Disable" : "Share"}
                  </button>
                )}
                {currentScheme?.isShared && (
                  <button
                    onClick={handleCopyShareLink}
                    className="flex items-center gap-1 px-1.5 py-0.5 bg-amber-500 hover:bg-amber-600 text-slate-900 rounded text-[9px] font-bold transition-all ml-1"
                    title="Copy Shared Link"
                  >
                    {copySuccess ? <CheckCircle2 className="w-2.5 h-2.5" /> : <Link className="w-2.5 h-2.5" />}
                    {copySuccess ? "COPIED" : "LINK"}
                  </button>
                )}
                {isOwner && currentScheme?.isShared && (
                  <div className="flex items-center gap-2 border-l border-slate-700 pl-2 ml-1.5 flex-wrap">
                    <label className="flex items-center gap-1.5 text-[9px] font-bold text-slate-300 cursor-pointer select-none hover:text-white transition-colors">
                      <input
                        type="checkbox"
                        checked={!!currentScheme?.allowEdit}
                        onChange={async (e) => {
                          await toggleSchemeEdit(activeSchemeId, e.target.checked);
                          if (!e.target.checked) {
                            await toggleSchemeEditCurrent(activeSchemeId, false);
                          }
                        }}
                        className="rounded border-slate-600 bg-slate-700 text-blue-500 focus:ring-0 focus:ring-offset-0 w-3 h-3 cursor-pointer"
                      />
                      <span>ALLOW PUBLIC EDIT</span>
                    </label>

                    {currentScheme?.allowEdit && (
                      <div className="flex items-center gap-1 border-l border-slate-700/50 pl-2 ml-1">
                        <span className="text-[8px] text-slate-500 font-bold uppercase">SCOPE:</span>
                        <select
                          value={currentScheme?.allowEditCurrent ? "all" : "projected"}
                          onChange={async (e) => {
                            await toggleSchemeEditCurrent(activeSchemeId, e.target.value === "all");
                          }}
                          className="bg-slate-700 border border-slate-600 rounded px-1 py-0.5 text-[9px] font-bold text-slate-100 focus:ring-0 focus:outline-none cursor-pointer"
                        >
                          <option value="projected">PROJECTED & ALTERNATE ONLY</option>
                          <option value="all">ALL ROSTERS (INCL. CURRENT)</option>
                        </select>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
            
            {user && !user.isAnonymous && (
              <div className="flex items-center gap-2">
                <SchemeSelector 
                  userId={user.uid}
                  schemes={schemes}
                  activeSchemeId={activeSchemeId}
                  onSelect={setActiveSchemeId}
                  onDelete={handleSchemeDelete}
                  onRename={handleRenameScheme}
                  onDuplicate={handleDuplicateScheme}
                />
                <GlobalExportDropdown
                  schemes={schemes}
                  activeSchemeId={activeSchemeId}
                  currentRecords={records}
                  user={user}
                />
              </div>
            )}
            
            {/* Show Auth here on desktop */}
            <div className="hidden lg:block">
              <Auth
                user={user}
                isSharedView={isSharedView}
                activeSchemeId={activeSchemeId}
                authRefreshTick={authRefreshTick}
                onAccountUpdated={handleAccountUpdated}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 justify-between sm:justify-center w-full lg:w-auto">
            <div className="flex-1 sm:flex-initial px-2 py-0.5 bg-slate-800/50 border border-slate-700 rounded shadow-sm min-w-[60px] sm:min-w-[75px] text-center">
              <div className="text-[8px] font-semibold text-slate-500 uppercase tracking-tighter flex items-center gap-1 justify-center">
                Soldiers
              </div>
              <div className="text-xs font-bold text-slate-100">{totalCount}</div>
            </div>
            <div className="flex-1 sm:flex-initial px-2 py-0.5 bg-slate-800/50 border border-slate-700 rounded shadow-sm min-w-[60px] sm:min-w-[75px] text-center">
              <div className="text-[8px] font-semibold text-slate-500 uppercase tracking-tighter flex items-center gap-1 justify-center">
                Group Ldr
              </div>
              <div className="text-xs font-bold text-slate-100">{groupLeaderCount}</div>
            </div>
            <div className="flex-1 sm:flex-initial px-2 py-0.5 bg-slate-800/50 border border-slate-700 rounded shadow-sm min-w-[60px] sm:min-w-[75px] text-center">
              <div className="text-[8px] font-semibold text-slate-500 uppercase tracking-tighter flex items-center gap-1 justify-center">
                Section Ldr
              </div>
              <div className="text-xs font-bold text-slate-100">{sectionLeaderCount}</div>
            </div>

            {sortedRanks.length > 0 && (
              <div className="flex flex-wrap items-center gap-1 sm:gap-1.5 pl-1.5 sm:pl-2 border-l border-slate-700/80 ml-0.5">
                {sortedRanks.map(([rank, count]) => (
                  <div key={rank} className="px-2 py-0.5 bg-slate-800/80 border border-slate-700 rounded shadow-sm min-w-[42px] text-center">
                    <div className="text-[8px] font-bold text-amber-400 uppercase tracking-tighter">
                      {rank}
                    </div>
                    <div className="text-xs font-bold text-slate-100">{count}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

        </div>
      </header>

      {/* Workspace Indicator for Guest or Shared Users */}
      {(isAnonymous || sharedScheme) && (
        <div className={`workspace-indicator ${sharedScheme ? "bg-slate-800 border-slate-700 text-slate-100" : "bg-amber-50 border-amber-250 text-slate-900"} border-b py-2 px-4 print:hidden transition-colors`}>
          <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
            <div className={`flex items-center gap-2 text-xs ${sharedScheme ? "text-slate-200" : "text-amber-900"} font-medium`}>
              {sharedScheme ? <Globe className="w-4 h-4 text-emerald-400" /> : <HelpCircle className="w-4 h-4 text-amber-600" />}
              {sharedScheme ? (
                <>
                  Collaborative Workspace: <strong className="text-white font-bold">{sharedScheme.name}</strong>. You have{" "}
                  <span className={`px-1.5 py-0.5 text-[10px] rounded font-bold uppercase ${sharedScheme.allowEdit ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30" : "bg-amber-500/20 text-amber-300 border border-amber-500/30"}`}>
                    {sharedScheme.allowEdit ? (sharedScheme.allowEditCurrent ? "Full Editor Access" : "Projected & Alternate Editor Access") : "View-Only Access"}
                  </span>{" "}
                  to this live shared rating scheme.
                </>
              ) : (
                <>Viewing <strong className="font-bold">Sample Rating Scheme</strong> in <strong className="font-bold">Guest Mode</strong>. Data is stored only on this browser. Sign in to save across devices.</>
              )}
            </div>
            {isAnonymous && (
              <button 
                onClick={() => {
                  const triggers = Array.from(document.querySelectorAll('.main-login-trigger')) as HTMLButtonElement[];
                  const visibleTrigger = triggers.find(t => t.offsetParent !== null);
                  if (visibleTrigger) {
                    visibleTrigger.click();
                  } else {
                    // Fallback search
                    const btn = Array.from(document.querySelectorAll('button')).find(b => 
                      b !== document.activeElement && 
                      (b.textContent?.toUpperCase().includes("LOG IN") || 
                       b.textContent?.toUpperCase().includes("SIGN IN")) &&
                      !b.textContent?.includes("Create Your Own")
                    ) as HTMLButtonElement;
                    btn?.click();
                  }
                }}
                className={`text-xs font-bold ${sharedScheme ? "text-emerald-400 hover:text-emerald-300" : "text-amber-900 hover:text-amber-950"} underline hover:no-underline`}
              >
                Sign In to Create Your Own
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main Container */}
      <main className="flex-1 max-w-[1800px] w-full mx-auto px-4 py-5 sm:px-6 lg:px-8 space-y-4">
        
        {user && !user.isAnonymous && schemes.length === 0 && !sharedScheme ? (
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-12 text-center space-y-6">
            <div className="w-20 h-20 bg-blue-50 text-blue-500 rounded-full flex items-center justify-center mx-auto mb-4">
              <Shield className="w-10 h-10" />
            </div>
            <div className="max-w-md mx-auto">
              <h2 className="text-2xl font-bold text-slate-800">
                Secure Your Rating Schemes
              </h2>
              <p className="text-slate-500 mt-2">
                You are now signed in. Create your first profile to start syncing your rating schemes across all your devices.
              </p>
            </div>
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 max-w-2xl mx-auto pt-4">
                <div className="p-4 bg-slate-50 rounded-lg border border-slate-100">
                  <Monitor className="w-6 h-6 text-slate-400 mx-auto mb-2" />
                  <div className="text-xs font-bold uppercase tracking-wider">Desktop Sync</div>
                </div>
                <div className="p-4 bg-slate-50 rounded-lg border border-slate-100">
                  <Smartphone className="w-6 h-6 text-slate-400 mx-auto mb-2" />
                  <div className="text-xs font-bold uppercase tracking-wider">Mobile Access</div>
                </div>
                <div className="p-4 bg-slate-50 rounded-lg border border-slate-100">
                  <Cloud className="w-6 h-6 text-slate-400 mx-auto mb-2" />
                  <div className="text-xs font-bold uppercase tracking-wider">Cloud Backup</div>
                </div>
              </div>
              <button
                onClick={() => {
                  const selector = Array.from(document.querySelectorAll('button')).find(b => b.textContent?.includes("Select Profile")) as HTMLButtonElement;
                  selector?.click();
                  setTimeout(() => {
                    const createBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent?.includes("CREATE NEW PROFILE")) as HTMLButtonElement;
                    createBtn?.click();
                  }, 100);
                }}
                className="px-8 py-3 bg-blue-600 text-white rounded-lg font-bold shadow-lg hover:bg-blue-700 transition-all hover:scale-[1.02] active:scale-95"
              >
                CREATE YOUR FIRST PROFILE
              </button>
            </>
          </div>
        ) : (
          <>
            {/* Navigation Tabs Bar */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 print:hidden">
              <div className="inline-flex rounded-md bg-slate-200/80 border border-slate-300 p-1 font-medium shadow-sm">
                <button
                  onClick={() => setActiveTab("table")}
                  className={`flex items-center gap-2 px-4 py-2 rounded text-sm transition-all ${
                    activeTab === "table"
                      ? "bg-white text-slate-900 font-bold shadow-sm"
                      : "text-slate-600 hover:text-slate-800"
                  }`}
                  id="tab-table"
                >
                  <List className="w-4 h-4 text-amber-600" />
                  Rating Tracker List
                </button>
                <button
                  onClick={() => setActiveTab("chart")}
                  className={`flex items-center gap-2 px-4 py-2 rounded text-sm transition-all ${
                    activeTab === "chart"
                      ? "bg-white text-slate-900 font-bold shadow-sm"
                      : "text-slate-600 hover:text-slate-800"
                  }`}
                  id="tab-chart"
                >
                  <Network className="w-4 h-4 text-blue-500" />
                  Visual Org Chart Bubble Map
                </button>
              </div>

              <div className="flex items-center gap-3">
                {/* Profile actions moved to dropdown */}
              </div>
            </div>

            {/* Version Selection & Control Bar */}
            <div className={`bg-white border border-slate-200 rounded-lg p-3 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-3 print:hidden transition-all ${
              activeTab === "chart" ? "sticky top-0 z-30 shadow-md" : ""
            }`}>
              <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center flex-wrap gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-slate-400" />
                  <span>Roster Version:</span>
                  <span className="bg-slate-100 text-slate-700 border border-slate-200 text-[10px] font-black tracking-wide px-2 py-0.5 rounded uppercase">
                    {currentScheme?.name || "Sample Rating Scheme"}
                  </span>
                  {selectedVersion === "current" && (
                    <span className="text-xs sm:text-sm font-black text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-md font-mono ml-2 uppercase">
                      Effective: {currentScheme?.effectiveAsOf || "Not Set"}
                    </span>
                  )}
                  {selectedVersion === "future" && (
                    <span className="text-xs sm:text-sm font-black text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-md font-mono ml-2 uppercase">
                      Proposed: {currentScheme?.proposedEffectiveDateFuture || "Not Set"}
                    </span>
                  )}
                  {selectedVersion === "alternate" && (
                    <span className="text-xs sm:text-sm font-black text-blue-700 bg-blue-50 border border-blue-200 px-2.5 py-1 rounded-md font-mono ml-2 uppercase">
                      Proposed: {currentScheme?.proposedEffectiveDateAlternate || "Not Set"}
                    </span>
                  )}
                  {selectedVersion.startsWith("archive_") && (
                    <span className="text-xs sm:text-sm font-black text-slate-700 bg-slate-100 border border-slate-300 px-2.5 py-1 rounded-md font-mono ml-2 uppercase">
                      Archived (Effective: {archivedVersions.find(v => v.id === selectedVersion)?.effectiveAsOf || "Not Set"})
                    </span>
                  )}
                </span>
                
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex rounded-md bg-slate-100 p-1 font-medium border border-slate-200">
                    <button
                      onClick={() => setSelectedVersion("current")}
                      className={`px-3 py-1 text-xs rounded transition-all ${
                        selectedVersion === "current"
                          ? "bg-[#1e293b] text-white font-bold shadow-sm"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      Current
                    </button>
                    <button
                      onClick={() => setSelectedVersion("future")}
                      className={`px-3 py-1 text-xs rounded transition-all flex items-center gap-1 ${
                        selectedVersion === "future"
                          ? "bg-sky-600 text-white font-bold shadow-sm"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      Projected
                      {records.filter(r => r.version === "future").length > 0 && (
                        <span className="inline-block w-1.5 h-1.5 bg-emerald-400 rounded-full" />
                      )}
                    </button>
                    <button
                      onClick={() => setSelectedVersion("alternate")}
                      className={`px-3 py-1 text-xs rounded transition-all flex items-center gap-1 ${
                        selectedVersion === "alternate"
                          ? "bg-emerald-600 text-white font-bold shadow-sm"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      Alternate
                      {records.filter(r => r.version === "alternate").length > 0 && (
                        <span className="inline-block w-1.5 h-1.5 bg-emerald-400 rounded-full" />
                      )}
                    </button>
                  </div>

                  {archivedVersions.length > 0 && (
                    <div className="relative inline-block">
                      <select
                        value={selectedVersion.startsWith("archive_") ? selectedVersion : ""}
                        onChange={(e) => {
                          if (e.target.value) {
                            setSelectedVersion(e.target.value);
                          } else {
                            setSelectedVersion("current");
                          }
                        }}
                        className={`px-2 py-1 text-xs rounded transition-all border outline-none font-bold cursor-pointer ${
                          selectedVersion.startsWith("archive_")
                            ? "bg-slate-800 text-white border-slate-700 shadow-sm"
                            : "text-slate-600 hover:text-slate-900 border-slate-200 bg-slate-50"
                        }`}
                      >
                        <option value="">📁 Archives ({archivedVersions.length})</option>
                        {archivedVersions.map(arch => (
                          <option key={arch.id} value={arch.id}>
                            Eff: {arch.effectiveAsOf} (Archived: {new Date(arch.timestamp).toLocaleDateString()})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              </div>

              {selectedVersion !== "current" && canEditCurrentVersion && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => {
                      setConfirmConfig({
                        isOpen: true,
                        title: `Copy Current into ${selectedVersion.toUpperCase()}`,
                        message: `This will overwrite all existing records in the ${selectedVersion.toUpperCase()} version with a complete copy of the CURRENT version. Are you sure?`,
                        confirmLabel: "COPY AND OVERWRITE",
                        cancelLabel: "CANCEL",
                        variant: "warning",
                        onConfirm: () => handleCopyVersion("current", selectedVersion)
                      });
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded border border-slate-300 transition-all uppercase tracking-tight"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                    Copy Current Version Data
                  </button>

                  {selectedVersion === "alternate" && (
                    <button
                      onClick={() => {
                        setConfirmConfig({
                          isOpen: true,
                          title: "Copy Projected into ALTERNATE",
                          message: "This will overwrite all existing records in the ALTERNATE version with a complete copy of the PROJECTED version. Are you sure?",
                          confirmLabel: "COPY AND OVERWRITE",
                          cancelLabel: "CANCEL",
                          variant: "warning",
                          onConfirm: () => handleCopyVersion("future", "alternate")
                        });
                      }}
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded border border-slate-300 transition-all uppercase tracking-tight"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-blue-500" />
                      Copy Projected Version Data
                    </button>
                  )}
                </div>
              )}
            </div>

            {selectedVersion !== "current" && filteredRecords.length === 0 && canEditCurrentVersion && (
              <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-lg p-4 text-xs font-medium flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-fade-in print:hidden">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-amber-500 flex-shrink-0 animate-bounce" />
                  <span>
                    The <strong className="uppercase font-bold">{selectedVersion === "future" ? "projected" : selectedVersion}</strong> draft version is currently empty. Copy the Current version's active roster{selectedVersion === "alternate" ? " or the Projected draft" : ""} to populate it instantly and start modeling modifications!
                  </span>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    onClick={() => handleCopyVersion("current", selectedVersion)}
                    className="px-3.5 py-1.5 bg-amber-500 hover:bg-amber-600 text-slate-900 font-bold rounded text-xs uppercase tracking-tight shadow-sm transition-all whitespace-nowrap self-start sm:self-center"
                  >
                    Copy Current Version
                  </button>
                  {selectedVersion === "alternate" && (
                    <button
                      onClick={() => handleCopyVersion("future", "alternate")}
                      className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded text-xs uppercase tracking-tight shadow-sm transition-all whitespace-nowrap self-start sm:self-center"
                    >
                      Copy Projected Version
                    </button>
                  )}
                </div>
              </div>
            )}

            {selectedVersion.startsWith("archive_") && (
              <div className="bg-slate-800 border border-slate-700 text-slate-100 rounded-lg p-4 shadow-md flex flex-col md:flex-row md:items-center justify-between gap-4 animate-fade-in print:hidden">
                <div className="flex items-start gap-3">
                  <div className="p-2 bg-slate-700/60 rounded border border-slate-600/50 flex-shrink-0">
                    <HistoryIcon className="w-5 h-5 text-amber-400" />
                  </div>
                  <div className="text-xs">
                    <span className="font-black text-amber-400 uppercase tracking-wider text-[10px] block mb-1">
                      Historical Archive (Read-Only)
                    </span>
                    <span className="text-slate-300">
                      This roster was archived on{" "}
                      <strong className="text-white font-mono">
                        {archivedVersions.find(v => v.id === selectedVersion)?.archivedAt || "Unknown Date"}
                      </strong>{" "}
                      and was effective as of{" "}
                      <strong className="text-white font-mono bg-slate-700 px-1.5 py-0.5 rounded">
                        {archivedVersions.find(v => v.id === selectedVersion)?.effectiveAsOf || "Not Set"}
                      </strong>.
                    </span>
                    <div className="text-[10px] text-slate-400 mt-1">
                      Editing is locked. Reinstate this archive below to resume editing as a current or draft version.
                    </div>
                  </div>
                </div>
                
                <div className="flex items-center gap-2.5 flex-wrap self-end md:self-auto">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                    REINSTATE AS:
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => {
                        setConfirmConfig({
                          isOpen: true,
                          title: "Reinstate as Active CURRENT Version",
                          message: `This will put your active current roster into the archive, and overwrite the CURRENT roster with a complete copy of this archive (Effective: ${archivedVersions.find(v => v.id === selectedVersion)?.effectiveAsOf || "Not Set"}). Are you sure you want to proceed?`,
                          confirmLabel: "REINSTATE TO CURRENT",
                          cancelLabel: "CANCEL",
                          variant: "warning",
                          onConfirm: async () => {
                            await handleCopyVersion(selectedVersion, "current");
                            setSelectedVersion("current");
                          }
                        });
                      }}
                      className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white text-[10px] font-black rounded shadow-sm hover:shadow transition-all uppercase tracking-wider cursor-pointer"
                    >
                      Current
                    </button>
                    <button
                      onClick={() => {
                        setConfirmConfig({
                          isOpen: true,
                          title: "Reinstate as PROJECTED Draft Version",
                          message: `This will overwrite your existing PROJECTED draft version with a complete copy of this archived roster. Are you sure you want to proceed?`,
                          confirmLabel: "REINSTATE TO PROJECTED",
                          cancelLabel: "CANCEL",
                          variant: "warning",
                          onConfirm: async () => {
                            await handleCopyVersion(selectedVersion, "future");
                            setSelectedVersion("future");
                          }
                        });
                      }}
                      className="px-3 py-1.5 bg-sky-600 hover:bg-sky-700 text-white text-[10px] font-black rounded shadow-sm hover:shadow transition-all uppercase tracking-wider cursor-pointer"
                    >
                      Projected
                    </button>
                    <button
                      onClick={() => {
                        setConfirmConfig({
                          isOpen: true,
                          title: "Reinstate as ALTERNATE Draft Version",
                          message: `This will overwrite your existing ALTERNATE draft version with a complete copy of this archived roster. Are you sure you want to proceed?`,
                          confirmLabel: "REINSTATE TO ALTERNATE",
                          cancelLabel: "CANCEL",
                          variant: "warning",
                          onConfirm: async () => {
                            await handleCopyVersion(selectedVersion, "alternate");
                            setSelectedVersion("alternate");
                          }
                        });
                      }}
                      className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-black rounded shadow-sm hover:shadow transition-all uppercase tracking-wider cursor-pointer"
                    >
                      Alternate
                    </button>

                    <div className="h-4 w-[1px] bg-slate-700 mx-1.5 hidden sm:block"></div>

                    <button
                      onClick={() => {
                        setConfirmConfig({
                          isOpen: true,
                          title: "Delete Historical Archive",
                          message: `Are you sure you want to permanently delete this historical archive (Effective: ${archivedVersions.find(v => v.id === selectedVersion)?.effectiveAsOf || "Not Set"})? This action is permanent and cannot be undone.`,
                          confirmLabel: "DELETE PERMANENTLY",
                          cancelLabel: "CANCEL",
                          variant: "danger",
                          onConfirm: async () => {
                            await handleDeleteArchive(selectedVersion);
                            setSelectedVersion("current");
                          }
                        });
                      }}
                      className="px-3 py-1.5 bg-rose-700 hover:bg-rose-800 text-white text-[10px] font-black rounded shadow-sm hover:shadow transition-all uppercase tracking-wider cursor-pointer flex items-center gap-1.5"
                    >
                      <Trash2 className="w-3 h-3" />
                      Delete
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* View Areas */}
            <div className="relative">
              
              {/* Form Modal overlay */}
              {isFormOpen && (
                <div className="fixed inset-0 bg-slate-900/65 flex justify-center items-start sm:items-center p-3 sm:p-4 z-[200] overflow-y-auto animate-fade-in print:hidden">
                  <div className="w-full max-w-3xl my-auto py-2 sm:py-4">
                    <RatingForm
                      records={filteredRecords}
                      allRecords={records}
                      onSave={handleSaveRecord}
                      onCancel={handleFormCancel}
                      editingRecord={editingRecord}
                      selectedVersion={selectedVersion}
                    />
                  </div>
                </div>
              )}

              {/* Render Active Tab */}
              {activeTab === "table" ? (
                <RatingTable
                  records={filteredRecords}
                  allRecords={records}
                  onEdit={handleEditClick}
                  onDelete={handleDeleteRecord}
                  onAddClick={handleAddClick}
                  onImportCSV={handleImportCSV}
                  onUpdateRecord={handleSaveRecord}
                  readOnly={!canEditCurrentVersion}
                  canEditCurrentRoster={canEditVersion("current")}
                  activeSchemeId={activeSchemeId}
                  user={user}
                  selectedVersion={selectedVersion}
                  onChangeVersion={setSelectedVersion}
                  onPromoteVersion={async (fromVer, batchUpdates) => {
                    await handleCopyVersion(fromVer, "current", batchUpdates);
                    setSelectedVersion("current");
                  }}
                  activeSchemeName={currentScheme?.name || "Sample Rating Scheme"}
                  proposedEffectiveDate={
                    selectedVersion === "future"
                      ? currentScheme?.proposedEffectiveDateFuture || ""
                      : selectedVersion === "alternate"
                        ? currentScheme?.proposedEffectiveDateAlternate || ""
                        : ""
                  }
                  onUpdateProposedEffectiveDate={(dateVal) => {
                    if (selectedVersion === "future" || selectedVersion === "alternate") {
                      handleUpdateProposedEffectiveDate(selectedVersion, dateVal);
                    }
                  }}
                  effectiveAsOf={currentScheme?.effectiveAsOf || ""}
                  onUpdateEffectiveAsOf={handleUpdateEffectiveAsOf}
                />
              ) : (
                <OrgChartPreview
                  records={filteredRecords}
                  allRecords={records}
                  selectedVersion={selectedVersion}
                  onChangeVersion={setSelectedVersion}
                  onEditClick={handleEditClick}
                  readOnly={!canEditCurrentVersion}
                  activeSchemeName={currentScheme?.name || "Sample Rating Scheme"}
                  effectiveAsOf={currentScheme?.effectiveAsOf || ""}
                  proposedDate={
                    selectedVersion === "future"
                      ? currentScheme?.proposedEffectiveDateFuture || ""
                      : selectedVersion === "alternate"
                      ? currentScheme?.proposedEffectiveDateAlternate || ""
                      : ""
                  }
                  schemes={schemes}
                  activeSchemeId={activeSchemeId || undefined}
                  onSelectScheme={setActiveSchemeId}
                  onUpdateRecord={handleSaveRecord}
                />
              )}

            </div>
          </>
        )}

      </main>

      {/* Professional Footer */}
      <footer className="bg-slate-200 border-t border-slate-300 px-6 py-2.5 text-[10px] text-slate-600 flex justify-center items-center mt-8 print:hidden">
        <span className="font-bold text-slate-900 uppercase tracking-wider">CREATED BY CHAD LEADER</span>
      </footer>

      {confirmConfig && (
        <ConfirmDialog
          isOpen={confirmConfig.isOpen}
          title={confirmConfig.title}
          message={confirmConfig.message}
          confirmLabel={confirmConfig.confirmLabel}
          cancelLabel={confirmConfig.cancelLabel}
          onConfirm={async () => {
            await confirmConfig.onConfirm();
            closeConfirm();
          }}
          onCancel={closeConfirm}
          variant={confirmConfig.variant}
        />
      )}

      {pendingRaterChange && (
        <div className="fixed inset-0 bg-slate-900/75 flex justify-center items-start sm:items-center p-3 sm:p-4 z-[220] overflow-y-auto animate-fade-in print:hidden">
          <div className="w-full max-w-lg bg-white rounded-lg shadow-2xl border border-slate-200 overflow-hidden transform transition-all my-auto">
            {/* Header */}
            <div className="bg-amber-500 px-5 py-4 flex items-center gap-3 text-slate-900">
              <AlertTriangle className="w-6 h-6 text-slate-900 animate-bounce" />
              <div>
                <h3 className="font-extrabold text-sm uppercase tracking-wide">Automatic Rating Chain Update</h3>
                <p className="text-[10px] text-slate-800 font-medium">System identified rating chain updates are recommended</p>
              </div>
            </div>

            {/* Content */}
            <div className="p-5 space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                You changed the rater for <strong className="text-slate-900 font-bold">{pendingRaterChange.record.rank} {pendingRaterChange.record.name}</strong>.
                In a standard rating chain, the Senior Rater of their ratees should always be their new rater, which is now <strong className="text-slate-900 font-extrabold">{pendingRaterChange.newSeniorRaterName !== "-" ? pendingRaterChange.newSeniorRaterName : "None (Top Level)"}</strong>.
              </p>

              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Affected Ratees ({pendingRaterChange.ratees.length})</span>
                <div className="max-h-36 overflow-y-auto space-y-2 pr-1 divide-y divide-slate-100">
                  {pendingRaterChange.ratees.map((ratee) => (
                    <div key={ratee.id} className="pt-2 first:pt-0 text-xs flex justify-between items-center">
                      <div className="pr-2 text-left">
                        <div className="font-semibold text-slate-800">{ratee.rank} {ratee.name}</div>
                        <div className="text-[10px] text-slate-500 font-medium">{ratee.role}</div>
                      </div>
                      <div className="text-right flex-shrink-0">
                        <div className="text-[10px] text-slate-400 font-mono line-through">
                          SR: {getRaterNameInApp(ratee.seniorRaterId)}
                        </div>
                        <div className="text-[11px] font-bold text-emerald-600">
                          New SR: {pendingRaterChange.newSeniorRaterName !== "-" ? pendingRaterChange.newSeniorRaterName : "None"}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Effective Date Selector */}
              <div className="space-y-1 bg-amber-50/50 border border-amber-200/60 rounded-lg p-3">
                <label className="text-[10px] font-bold text-amber-800 uppercase tracking-wider block">
                  Senior Rater Effective Date for Ratees
                </label>
                <div className="flex gap-2 items-center mt-1">
                  <input
                    type="date"
                    value={pendingEffectiveDate}
                    onChange={(e) => setPendingEffectiveDate(e.target.value)}
                    className="flex-1 px-2.5 py-1.5 border border-slate-200 rounded text-xs font-mono focus:outline-none focus:ring-1 focus:ring-amber-500 text-slate-800 bg-white shadow-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setPendingEffectiveDate("")}
                    className="px-2 py-1.5 border border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-slate-500 rounded text-[10px] font-semibold transition-colors uppercase whitespace-nowrap cursor-pointer"
                  >
                    Clear Date
                  </button>
                </div>
                <p className="text-[9px] text-slate-500 leading-tight">
                  This date will be saved as the Senior Rater Effective Date for the ratees' updated profiles.
                </p>
              </div>
            </div>

            {/* Footer Actions */}
            <div className="bg-slate-50 border-t border-slate-100 px-5 py-4 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => handleConfirmRaterChainUpdate(true)}
                className="w-full py-2 bg-amber-500 hover:bg-amber-600 active:bg-amber-700 text-slate-900 font-bold rounded text-xs uppercase tracking-wider shadow-sm transition-all flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                Yes, Update All {pendingRaterChange.ratees.length} Ratees
              </button>
              
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => handleConfirmRaterChainUpdate(false)}
                  className="flex-1 py-1.5 bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 font-semibold rounded text-xs transition-colors cursor-pointer"
                >
                  No, I'll do it manually
                </button>
                <button
                  type="button"
                  onClick={() => setPendingRaterChange(null)}
                  className="px-3 py-1.5 hover:bg-slate-200 border border-transparent text-slate-500 font-semibold rounded text-xs transition-colors cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
