/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from "react";
import { ArmyRatingRecord, RatingRole, SENIOR_RATER_RANKS, formatNameToLastFirstRank, isLooksLikeId } from "../types";
import { inferRoleFromRankAndTitle } from "../utils/csvHandler";
import { add90Days, calculateThruDate } from "../utils/dateUtils";
import { Plus, Check, X, RotateCcw, ChevronDown, AlertTriangle, ShieldAlert } from "lucide-react";

interface RatingFormProps {
  records: ArmyRatingRecord[];
  allRecords?: ArmyRatingRecord[];
  onSave: (record: ArmyRatingRecord) => void;
  onCancel: () => void;
  editingRecord: ArmyRatingRecord | null;
  selectedVersion?: string;
}

const COMMON_RANKS = ["SSG", "SFC", "MSG", "SGM", "1LT", "2LT", "CPT", "MAJ", "LTC", "COL"];
const COMMON_ELEMENTS = ["Command", "Ceremonial", "Chorus", "Concert", "Popular", "Strings", "Support"];
const COMMON_MOSCS = ["42C", "420C", "42S3O", "42S4O", "42S5O", "42S6O"];

export default function RatingForm({ records, allRecords, onSave, onCancel, editingRecord, selectedVersion }: RatingFormProps) {
  const [name, setName] = useState("");
  const [rank, setRank] = useState("SSG");
  const [dutyMosc, setDutyMosc] = useState("42S3O");
  const [element, setElement] = useState("Ceremonial");
  const [role, setRole] = useState<RatingRole | string>(RatingRole.MUSICIAN);
  const [elementKeyLeaderTitle, setElementKeyLeaderTitle] = useState("");
  const [customKeyLeaderTitle, setCustomKeyLeaderTitle] = useState("");
  const [isCustomKeyLeader, setIsCustomKeyLeader] = useState(false);
  const [isUnitKeyLeader, setIsUnitKeyLeader] = useState(false);
  const [keyLeaderTitle, setKeyLeaderTitle] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [thruDate, setThruDate] = useState("");
  const [dueHqdaDate, setDueHqdaDate] = useState("");
  const [raterId, setRaterId] = useState("");
  const [raterEffectiveDate, setRaterEffectiveDate] = useState("");
  const [raterInputMode, setRaterInputMode] = useState<"roster" | "custom">("roster");
  const [raterManualRank, setRaterManualRank] = useState("LTC");
  const [raterManualName, setRaterManualName] = useState("");
  const [seniorRaterId, setSeniorRaterId] = useState("");
  const [seniorRaterEffectiveDate, setSeniorRaterEffectiveDate] = useState("");
  const [srManualRank, setSrManualRank] = useState("MAJ");
  const [srManualName, setSrManualName] = useState("");
  const [reviewerId, setReviewerId] = useState("");
  const [reviewerEffectiveDate, setReviewerEffectiveDate] = useState("");
  const [submissionType, setSubmissionType] = useState("ANN");
  const [corNewRaterId, setCorNewRaterId] = useState("");
  const [corEffectiveDate, setCorEffectiveDate] = useState("");
  const [ncoerStatus, setNcoerStatus] = useState("");
  const [ncoerStatusDate, setNcoerStatusDate] = useState("");
  const [isCustomStatus, setIsCustomStatus] = useState(false);
  const [customStatusText, setCustomStatusText] = useState("");
  const [lateRaterId, setLateRaterId] = useState("");
  const [lateSeniorRaterId, setLateSeniorRaterId] = useState("");
  const [etpReason, setEtpReason] = useState("");
  const [etpStatus, setEtpStatus] = useState<"pending" | "approved" | "none" | string>("pending");
  const [etpApprovedDate, setEtpApprovedDate] = useState("");
  const [etpNotes, setEtpNotes] = useState("");

  const [srChangeProposal, setSrChangeProposal] = useState<{
    proposedSrId: string;
    proposedSrName: string;
    newRaterId: string;
    newRaterName: string;
    proposedEffDate: string;
    proposedReviewerId?: string;
    proposedReviewerName?: string;
    requiresReviewer?: boolean;
  } | null>(null);
  const [proposalRaterEffDate, setProposalRaterEffDate] = useState("");
  const [proposalSrEffDate, setProposalSrEffDate] = useState("");
  const [proposalReviewerEffDate, setProposalReviewerEffDate] = useState("");

  const handleRaterSelect = (newRId: string) => {
    setRaterId(newRId);
    
    if (newRId) {
      const rList = allRecords && allRecords.length > 0 ? allRecords : records;
      const newRaterRec = rList.find(r => r.id === newRId);
      
      if (newRaterRec && newRaterRec.raterId && newRaterRec.raterId !== "-") {
        const expectedSrId = newRaterRec.raterId;
        
        let isDifferent = false;
        if (role === RatingRole.ELEMENT_LEADER) {
          const currentSrManualFormatted = srManualName.trim() ? formatNameToLastFirstRank(srManualName.trim(), srManualRank.trim()) : "";
          const expectedSrRec = rList.find(r => r.id === expectedSrId);
          const expectedSrName = expectedSrRec ? formatNameToLastFirstRank(expectedSrRec.name, expectedSrRec.rank) : formatNameToLastFirstRank(expectedSrId);
          if (currentSrManualFormatted.toLowerCase() !== expectedSrName.toLowerCase()) {
            isDifferent = true;
          }
        } else {
          if (expectedSrId !== seniorRaterId) {
            isDifferent = true;
          }
        }
        
        if (isDifferent) {
          const proposedSrRec = rList.find(r => r.id === expectedSrId);
          const proposedSrName = proposedSrRec 
            ? formatNameToLastFirstRank(proposedSrRec.name, proposedSrRec.rank) 
            : formatNameToLastFirstRank(expectedSrId);
          
          const newRaterName = formatNameToLastFirstRank(newRaterRec.name, newRaterRec.rank);
          
          const defaultEffDate = raterEffectiveDate || new Date().toISOString().split('T')[0];
          
          // Check if proposed senior rater is MSG. If so, a Reviewer (their SGM/CSM rater) is needed.
          const isMsg = proposedSrRec && proposedSrRec.rank?.toUpperCase().trim() === "MSG";
          let proposedReviewerId = "";
          let proposedReviewerName = "";
          let requiresReviewer = false;
          
          if (isMsg) {
            requiresReviewer = true;
            if (proposedSrRec && proposedSrRec.raterId && proposedSrRec.raterId !== "-") {
              const reviewerRec = rList.find(r => r.id === proposedSrRec.raterId);
              if (reviewerRec) {
                proposedReviewerId = reviewerRec.id;
                proposedReviewerName = formatNameToLastFirstRank(reviewerRec.name, reviewerRec.rank);
              } else {
                proposedReviewerId = proposedSrRec.raterId;
                proposedReviewerName = formatNameToLastFirstRank(proposedSrRec.raterId);
              }
            }
          }

          setSrChangeProposal({
            proposedSrId: expectedSrId,
            proposedSrName,
            newRaterId: newRId,
            newRaterName,
            proposedEffDate: defaultEffDate,
            proposedReviewerId,
            proposedReviewerName,
            requiresReviewer
          });
          setProposalRaterEffDate(defaultEffDate);
          setProposalSrEffDate(defaultEffDate);
          setProposalReviewerEffDate(defaultEffDate);
        }
      }
    }
  };

  const parseManualRankAndName = (rawVal: string, defaultRank = "MAJ"): { rank: string; name: string } => {
    if (!rawVal) return { rank: defaultRank, name: "" };
    const trimmed = rawVal.trim();
    const matchParentheses = trimmed.match(/^(.*?)\s*\(([^)]+)\)$/);
    if (matchParentheses) {
      const rawName = matchParentheses[1].trim();
      const rawRank = matchParentheses[2].trim();
      return {
        rank: rawRank.toUpperCase(),
        name: formatNameToLastFirstRank(rawName).replace(/\s*\([^)]+\)$/, "")
      };
    }
    const upperTrimmed = trimmed.toUpperCase();
    const matchedRank = SENIOR_RATER_RANKS.find(rk => upperTrimmed.startsWith(rk + " "));
    if (matchedRank) {
      const rawName = trimmed.substring(matchedRank.length + 1).trim();
      return {
        rank: matchedRank,
        name: formatNameToLastFirstRank(rawName).replace(/\s*\([^)]+\)$/, "")
      };
    }
    const customPrefixMatch = trimmed.match(/^([A-Za-z0-9.-]{2,8})\s+([^,]+,\s*.+)$/);
    if (customPrefixMatch) {
      return {
        rank: customPrefixMatch[1].trim().toUpperCase(),
        name: formatNameToLastFirstRank(customPrefixMatch[2].trim())
      };
    }
    return {
      rank: defaultRank,
      name: formatNameToLastFirstRank(trimmed).replace(/\s*\([^)]+\)$/, "")
    };
  };

  const handleAcceptSrChange = (raterEffDate: string, srEffDate: string, reviewerId?: string, reviewerEffDate?: string) => {
    if (!srChangeProposal) return;
    
    setRaterEffectiveDate(raterEffDate);
    setSeniorRaterId(srChangeProposal.proposedSrId);
    setSeniorRaterEffectiveDate(srEffDate);
    
    if (srChangeProposal.requiresReviewer && reviewerId) {
      setReviewerId(reviewerId);
      setReviewerEffectiveDate(reviewerEffDate || "");
    }
    
    if (role === RatingRole.ELEMENT_LEADER) {
      const rList = allRecords && allRecords.length > 0 ? allRecords : records;
      const targetSrRec = rList.find(r => r.id === srChangeProposal.proposedSrId);
      if (targetSrRec) {
        setSrManualRank(targetSrRec.rank || "MAJ");
        setSrManualName(targetSrRec.name);
      } else if (!isLooksLikeId(srChangeProposal.proposedSrId)) {
        const parsed = parseManualRankAndName(srChangeProposal.proposedSrId, "MAJ");
        setSrManualRank(parsed.rank);
        setSrManualName(parsed.name);
      } else {
        setSrManualRank("MAJ");
        setSrManualName("");
      }
    }
    
    setSrChangeProposal(null);
  };

  // Initialize form with editing record or defaults
  useEffect(() => {
    if (editingRecord) {
      setName(editingRecord.name);
      setRank(editingRecord.rank);
      setDutyMosc(editingRecord.dutyMosc);
      setElement(editingRecord.element);
      setRole(editingRecord.role);
      const eklt = editingRecord.elementKeyLeaderTitle || "";
      setElementKeyLeaderTitle(eklt);
      if (eklt && eklt !== "Music Director" && eklt !== "Lead Producer") {
        setIsCustomKeyLeader(true);
        setCustomKeyLeaderTitle(eklt);
      } else {
        setIsCustomKeyLeader(false);
        setCustomKeyLeaderTitle("");
      }
      const isUkl = editingRecord.isUnitKeyLeader ?? (!!editingRecord.keyLeaderTitle || editingRecord.role === RatingRole.KEY_LEADER || editingRecord.role === "Key Leader");
      setIsUnitKeyLeader(isUkl);
      setKeyLeaderTitle(editingRecord.keyLeaderTitle || "");
      setFromDate(editingRecord.from);
      setThruDate(editingRecord.thru);
      // Auto-populate dueHqda if it's blank but thru is present
      setDueHqdaDate(editingRecord.dueHqda || add90Days(editingRecord.thru));
      
      // Mirror NCOER status of current view
      const getRecordForNcoerStatus = () => {
        if (!editingRecord) return editingRecord;
        if ((editingRecord.version || "current") === "current") return editingRecord;
        const searchSource = allRecords || records || [];
        return searchSource.find(cr => 
          (cr.version || "current") === "current" && 
          cr.name.trim().toLowerCase() === editingRecord.name.trim().toLowerCase()
        ) || editingRecord;
      };

      const ncoerRecordToUse = getRecordForNcoerStatus() || editingRecord;
      
      const clean = (s: string) => s.toLowerCase().replace(/,/g, '').replace(/\s+/g, ' ').trim();
      const findIdByName = (val: string) => {
        if (!val) return "";
        
        const searchPool = allRecords && allRecords.length > 0 ? allRecords : records;
        
        // If it's already a valid ID in our pool, return it
        if (searchPool.some(r => r.id === val)) return val;
        
        // If it looks like a short UUID/id already, just return it
        if (val.length < 15 && /^[a-z0-9]+$/.test(val)) return val;
        
        const cVal = clean(val);
        const match = searchPool.find(r => clean(r.name) === cVal || clean(`${r.rank} ${r.name}`) === cVal);
        return match ? match.id : val;
      };

      setNcoerStatus(ncoerRecordToUse.ncoerStatus || "");
      setNcoerStatusDate(ncoerRecordToUse.ncoerStatusDate || "");
      setIsCustomStatus(!!ncoerRecordToUse.isCustomStatus);
      setCustomStatusText(ncoerRecordToUse.isCustomStatus ? ncoerRecordToUse.ncoerStatus || "" : "");
      
      setLateRaterId(findIdByName(ncoerRecordToUse.lateRaterId || editingRecord.raterId || ""));
      setLateSeniorRaterId(findIdByName(ncoerRecordToUse.lateSeniorRaterId || editingRecord.seniorRaterId || ""));

      const searchSource = allRecords && allRecords.length > 0 ? allRecords : records;
      const resolvedRaterId = findIdByName(editingRecord.raterId);
      setRaterId(resolvedRaterId);
      setRaterEffectiveDate(editingRecord.raterEffectiveDate || "");
      const editingIsOic = editingRecord.role === RatingRole.OIC || editingRecord.role === "OIC";
      const matchedRaterRecord = searchSource.find(r => r.id === resolvedRaterId);
      if (matchedRaterRecord) {
        setRaterInputMode("roster");
        setRaterManualRank("LTC");
        setRaterManualName("");
      } else if (resolvedRaterId && resolvedRaterId !== "-" && !isLooksLikeId(resolvedRaterId)) {
        const parsedRater = parseManualRankAndName(resolvedRaterId, "LTC");
        setRaterManualRank(parsedRater.rank);
        setRaterManualName(parsedRater.name);
        setRaterInputMode("custom");
      } else {
        setRaterManualRank("LTC");
        setRaterManualName("");
        setRaterInputMode(editingIsOic ? "custom" : "roster");
      }
      
      const rawSeniorRater = editingRecord.seniorRaterId || "";
      const matchedSrRecord = searchSource.find(r => r.id === rawSeniorRater);
      if (matchedSrRecord) {
        setSeniorRaterId(matchedSrRecord.id);
        setSrManualRank(matchedSrRecord.rank || "MAJ");
        setSrManualName(matchedSrRecord.name);
      } else if (rawSeniorRater && !isLooksLikeId(rawSeniorRater)) {
        setSeniorRaterId(rawSeniorRater);
        const parsedSr = parseManualRankAndName(rawSeniorRater, "MAJ");
        setSrManualRank(parsedSr.rank);
        setSrManualName(parsedSr.name);
      } else {
        setSeniorRaterId(rawSeniorRater || "");
        setSrManualRank("MAJ");
        setSrManualName("");
      }
      setSeniorRaterEffectiveDate(editingRecord.seniorRaterEffectiveDate || "");

      setReviewerId(findIdByName(editingRecord.reviewerId));
      setReviewerEffectiveDate(editingRecord.reviewerEffectiveDate || "");
      setSubmissionType(editingRecord.submissionType || "ANN");
      setCorNewRaterId(editingRecord.corNewRaterId || "");
      setCorEffectiveDate(editingRecord.corEffectiveDate || "");
      setEtpReason(editingRecord.etpReason || "");
      setEtpStatus(editingRecord.etpStatus || "pending");
      setEtpApprovedDate(editingRecord.etpApprovedDate || "");
      setEtpNotes(editingRecord.etpNotes || "");
    } else {
      // Set defaults for a new record
      setName("");
      setRank("SSG");
      setDutyMosc("42S3O");
      setElement("Ceremonial");
      setRole(RatingRole.MUSICIAN);
      setElementKeyLeaderTitle("");
      setCustomKeyLeaderTitle("");
      setIsCustomKeyLeader(false);
      setKeyLeaderTitle("");
      setEtpReason("");
      setEtpStatus("pending");
      setEtpApprovedDate("");
      setEtpNotes("");
      
      // Default to 1-year dates or relevant dates
      const today = new Date();
      const currentYear = today.getFullYear();
      const defaultFrom = `${currentYear}-06-01`;
      const defaultThru = `${currentYear + 1}-02-01`;
      setFromDate(defaultFrom);
      setThruDate(defaultThru);
      setDueHqdaDate(add90Days(defaultThru));
      
      setRaterId("");
      setRaterEffectiveDate("");
      setRaterInputMode("roster");
      setRaterManualRank("LTC");
      setRaterManualName("");
      setSeniorRaterId("");
      setSrManualRank("MAJ");
      setSrManualName("");
      setSeniorRaterEffectiveDate("");
      setReviewerId("");
      setReviewerEffectiveDate("");
      setSubmissionType("ANN");
      setNcoerStatus("");
      setNcoerStatusDate("");
      setIsCustomStatus(false);
      setCustomStatusText("");
    }
  }, [editingRecord]);

  // Find rater record from records or allRecords
  const selectedRaterRecord = React.useMemo(() => {
    if (!raterId) return null;
    const rList = allRecords && allRecords.length > 0 ? allRecords : records;
    return rList.find(r => r.id === raterId);
  }, [raterId, records, allRecords]);

  // Two ranks above warning
  const twoRanksAboveWarning = React.useMemo(() => {
    if (!selectedRaterRecord) return null;
    
    const rateeRank = rank.trim().toUpperCase();
    const raterRank = (selectedRaterRecord.rank || "").trim().toUpperCase();
    
    const getGrade = (rk: string) => {
      const r = rk.trim().toUpperCase();
      if (r === "SGM" || r === "CSM") return 9;
      if (r === "MSG" || r === "1SG") return 8;
      if (r === "SFC") return 7;
      if (r === "SSG") return 6;
      if (r === "SGT") return 5;
      if (r === "CPL" || r === "SPC") return 4;
      return null;
    };
    
    const rateeGrade = getGrade(rateeRank);
    const raterGrade = getGrade(raterRank);
    
    if (rateeGrade !== null && raterGrade !== null) {
      if (raterGrade - rateeGrade >= 2) {
        return `Rater ${selectedRaterRecord.name} (${raterRank}) is two or more ranks above ratee (${rateeRank}). A MSG should not rate a SSG, and a SGM should not rate a SFC.`;
      }
    }
    return null;
  }, [rank, selectedRaterRecord]);

  // Same rank warning
  const sameRankWarning = React.useMemo(() => {
    if (!selectedRaterRecord) return null;
    
    const rateeRank = rank.trim().toUpperCase();
    const raterRank = (selectedRaterRecord.rank || "").trim().toUpperCase();
    
    if (rateeRank === raterRank && (rateeRank === "SSG" || rateeRank === "SFC" || rateeRank === "MSG")) {
      return `Rater ${selectedRaterRecord.name} (${raterRank}) has the same rank as ratee (${rateeRank}). An NCO should not rate an NCO of the same rank.`;
    }
    return null;
  }, [rank, selectedRaterRecord]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const computedRaterId = (isOic && raterInputMode === "custom")
      ? (raterManualName.trim() ? formatNameToLastFirstRank(raterManualName.trim(), raterManualRank.trim()) : "")
      : raterId;

    const computedSeniorRaterId = (role === RatingRole.ELEMENT_LEADER)
      ? (srManualName.trim() ? formatNameToLastFirstRank(srManualName.trim(), srManualRank.trim()) : seniorRaterId)
      : seniorRaterId;

    const savedRecord: ArmyRatingRecord = {
      ...editingRecord,
      id: editingRecord ? editingRecord.id : `record_${Date.now()}`,
      element: element.trim(),
      dutyMosc: dutyMosc.trim() || "42R",
      rank: rank.trim(),
      name: name.trim(),
      from: fromDate,
      thru: thruDate,
      dueHqda: dueHqdaDate,
      raterId: computedRaterId,
      raterEffectiveDate,
      seniorRaterId: computedSeniorRaterId,
      seniorRaterEffectiveDate,
      reviewerId,
      reviewerEffectiveDate,
      submissionType,
      corNewRaterId: submissionType === "COR" ? corNewRaterId : "",
      corEffectiveDate: submissionType === "COR" ? corEffectiveDate : "",
      role,
      elementKeyLeaderTitle: elementKeyLeaderTitle.trim(),
      isUnitKeyLeader,
      keyLeaderTitle: isUnitKeyLeader ? keyLeaderTitle.trim() : "",
      etpReason: etpReason.trim() || undefined,
      etpStatus: (etpReason.trim() || etpNotes.trim() || editingRecord?.etpReason) ? etpStatus : undefined,
      etpApprovedDate: etpStatus === "approved" ? (etpApprovedDate || undefined) : undefined,
      etpNotes: etpNotes.trim() || undefined,
      ncoerStatus: isCustomStatus ? customStatusText.trim() : ncoerStatus,
      ncoerStatusDate: ncoerStatusDate || undefined,
      lateRaterId: (ncoerStatus === "Late" || (isCustomStatus && customStatusText.toLowerCase().includes("late")) || !!editingRecord?.priorThru) ? lateRaterId : undefined,
      lateSeniorRaterId: (ncoerStatus === "Late" || (isCustomStatus && customStatusText.toLowerCase().includes("late")) || !!editingRecord?.priorThru) ? lateSeniorRaterId : undefined,
      isCustomStatus
    };

    onSave(savedRecord);
  };

  const activeVersion = editingRecord ? (editingRecord.version || "current") : (selectedVersion || "current");

  // Filter possible raters/reviewers to avoid assigning oneself or circular structures, sorted alphabetically by last name, de-duplicated by name
  const availableRaters = React.useMemo(() => {
    const rawList = allRecords && allRecords.length > 0 ? allRecords : records;
    const filtered = rawList.filter(r => !editingRecord || r.id !== editingRecord.id);
    
    // De-duplicate by normalized name, preferring activeVersion or falling back to current
    const map = new Map<string, ArmyRatingRecord>();
    filtered.forEach(r => {
      const key = r.name.trim().toLowerCase();
      if (!key) return;
      
      const existing = map.get(key);
      if (!existing) {
        map.set(key, r);
      } else {
        const rVersion = r.version || "current";
        const existingVersion = existing.version || "current";
        
        // Prefer the one that matches activeVersion
        if (rVersion === activeVersion && existingVersion !== activeVersion) {
          map.set(key, r);
        }
        // If neither matches activeVersion, prefer the current/default version
        else if (existingVersion !== activeVersion && rVersion === "current" && existingVersion !== "current") {
          map.set(key, r);
        }
      }
    });
    
    return Array.from(map.values())
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  }, [records, allRecords, editingRecord, activeVersion]);

  // Collect any manual/external senior raters that exist across records or in active manual fields
  const manualSeniorRaters = React.useMemo(() => {
    const map = new Map<string, string>();
    const searchSource = allRecords || records || [];
    
    searchSource.forEach(r => {
      [r.seniorRaterId, r.raterId, r.reviewerId, r.corNewRaterId].forEach(val => {
        if (val && val !== "-" && !searchSource.some(rec => rec.id === val)) {
          // If val is an internal ID that doesn't exist in searchSource, do not add it as a manual person name!
          if (isLooksLikeId(val)) {
            return;
          }
          const formatted = formatNameToLastFirstRank(val);
          if (formatted && !map.has(val)) {
            map.set(val, val);
          }
        }
      });
    });

    if (srManualName.trim()) {
      const formatted = formatNameToLastFirstRank(srManualName.trim(), srManualRank.trim());
      if (formatted && !searchSource.some(rec => rec.id === formatted)) {
        map.set(formatted, formatted);
      }
    }

    if (raterManualName.trim()) {
      const formatted = formatNameToLastFirstRank(raterManualName.trim(), raterManualRank.trim());
      if (formatted && !searchSource.some(rec => rec.id === formatted)) {
        map.set(formatted, formatted);
      }
    }

    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [records, allRecords, srManualRank, srManualName, raterManualRank, raterManualName]);

  // Combine availableRaters and manualSeniorRaters into unified sorted option lists
  const combinedRaterRoleOptions = React.useMemo(() => {
    const list: { id: string; label: string; sortKey: string }[] = [];

    availableRaters.forEach(r => {
      const formatted = formatNameToLastFirstRank(r.name, r.rank);
      if (!formatted) return;
      list.push({
        id: r.id,
        label: `${formatted} - ${r.role}`,
        sortKey: formatted
      });
    });

    manualSeniorRaters.forEach(m => {
      const formatted = formatNameToLastFirstRank(m);
      if (!formatted) return;
      list.push({
        id: m,
        label: formatted,
        sortKey: formatted
      });
    });

    return list.sort((a, b) => a.sortKey.localeCompare(b.sortKey, undefined, { numeric: true, sensitivity: 'base' }));
  }, [availableRaters, manualSeniorRaters]);

  const combinedRaterOptions = React.useMemo(() => {
    const list: { id: string; label: string; sortKey: string }[] = [];

    availableRaters.forEach(r => {
      const formatted = formatNameToLastFirstRank(r.name, r.rank);
      if (!formatted) return;
      list.push({
        id: r.id,
        label: formatted,
        sortKey: formatted
      });
    });

    manualSeniorRaters.forEach(m => {
      const formatted = formatNameToLastFirstRank(m);
      if (!formatted) return;
      list.push({
        id: m,
        label: formatted,
        sortKey: formatted
      });
    });

    return list.sort((a, b) => a.sortKey.localeCompare(b.sortKey, undefined, { numeric: true, sensitivity: 'base' }));
  }, [availableRaters, manualSeniorRaters]);

  const isCurrentVersion = activeVersion === "current";
  const isProjected = activeVersion === "future";
  const isAlternate = activeVersion === "alternate";
  const isOic = role === RatingRole.OIC || role === "OIC";

  return (
    <form 
      id="rating-form" 
      onSubmit={handleSubmit} 
      className={`rounded-xl border shadow-2xl transition-all flex flex-col max-h-[88vh] sm:max-h-[82vh] overflow-hidden ${
        isProjected 
          ? "bg-blue-50 border-blue-300" 
          : isAlternate 
            ? "bg-emerald-50 border-emerald-300" 
            : "bg-white border-slate-200"
      }`}
    >
      <div className={`flex justify-between items-center px-5 py-3 border-b shrink-0 ${
        isProjected 
          ? "bg-blue-100/70 border-blue-200" 
          : isAlternate 
            ? "bg-emerald-100/70 border-emerald-200" 
            : "bg-slate-50 border-slate-200"
      }`}>
        <h3 className={`text-xs font-bold uppercase tracking-widest flex items-center ${
          isProjected 
            ? "text-blue-700" 
            : isAlternate 
              ? "text-emerald-700" 
              : "text-slate-500"
        }`}>
          {isProjected && <span className="bg-blue-600 text-white px-1.5 py-0.5 rounded text-[8px] mr-2">PROJECTED</span>}
          {isAlternate && <span className="bg-emerald-600 text-white px-1.5 py-0.5 rounded text-[8px] mr-2">ALTERNATE</span>}
          {editingRecord ? "Edit Rating Profile Record" : "Create New Rating Profile"}
        </h3>
        <button
          type="button"
          onClick={onCancel}
          className="text-slate-400 hover:text-slate-600 p-1 rounded hover:bg-slate-200 transition-colors"
          id="btn-cancel-top"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-5 space-y-5 relative group/scroll">
        <div className="sticky top-0 right-0 z-20 flex flex-col items-end pointer-events-none">
          <div className="bg-white/80 backdrop-blur-sm px-2 py-1 rounded-bl-lg border-b border-l border-slate-200 flex items-center gap-1.5 animate-in fade-in slide-in-from-top-1 duration-500">
            <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Scroll for more</span>
            <ChevronDown className="w-3 h-3 text-slate-300 animate-bounce" />
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Full Name */}
        <div className="space-y-1">
          <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
            Full Name (Last, First) <span className="text-rose-500">*</span>
          </label>
          <input
            id="input-name"
            type="text"
            required
            placeholder="e.g. Smith, John"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full px-3 py-1.5 border border-slate-200 rounded text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 text-slate-800 font-medium bg-slate-50/50"
          />
        </div>

        {/* Rank Select */}
        <div className="space-y-1">
          <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
            Rank
          </label>
          <div className="flex gap-2">
            <select
              id="select-rank"
              value={COMMON_RANKS.includes(rank) ? rank : "custom"}
              onChange={(e) => {
                const val = e.target.value;
                if (val === "custom") {
                  setRank("");
                } else {
                  setRank(val);
                }
              }}
              className="flex-1 px-3 py-1.5 border border-slate-200 rounded text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 text-slate-800 bg-slate-50/50"
            >
              {COMMON_RANKS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
              <option value="custom">Other / Custom</option>
            </select>
            {(!COMMON_RANKS.includes(rank) || rank === "") && (
              <input
                id="input-custom-rank"
                type="text"
                placeholder="Enter rank"
                value={rank}
                onChange={(e) => setRank(e.target.value)}
                className="w-24 px-3 py-1.5 border border-slate-200 rounded text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 text-slate-800 bg-slate-50/50"
              />
            )}
          </div>
        </div>

        {/* Duty MOSC */}
        <div className="space-y-1">
          <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
            Duty MOSC
          </label>
          <div className="flex gap-2">
            <select
              id="select-mosc"
              value={COMMON_MOSCS.includes(dutyMosc) ? dutyMosc : "custom"}
              onChange={(e) => {
                const val = e.target.value;
                if (val === "custom") {
                  setDutyMosc("");
                } else {
                  setDutyMosc(val);
                }
              }}
              className="flex-1 px-3 py-1.5 border border-slate-200 rounded text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 text-slate-800 bg-slate-50/50 font-mono"
            >
              {COMMON_MOSCS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
              <option value="custom">Other / Custom</option>
            </select>
            {(!COMMON_MOSCS.includes(dutyMosc) || dutyMosc === "") && (
              <input
                id="input-custom-mosc"
                type="text"
                placeholder="Enter MOSC"
                value={dutyMosc}
                onChange={(e) => setDutyMosc(e.target.value)}
                className="w-28 px-3 py-1.5 border border-slate-200 rounded text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 text-slate-800 bg-slate-50/50 font-mono"
              />
            )}
          </div>
        </div>

        {/* Element */}
        <div className="space-y-1">
          <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
            Element
          </label>
          <div className="flex gap-2">
            <select
              id="select-element"
              value={COMMON_ELEMENTS.includes(element) ? element : "custom"}
              onChange={(e) => {
                const val = e.target.value;
                if (val === "custom") {
                  setElement("");
                } else {
                  setElement(val);
                }
              }}
              className="flex-1 px-3 py-1.5 border border-slate-200 rounded text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 text-slate-800 bg-slate-50/50"
            >
              {COMMON_ELEMENTS.map((el) => (
                <option key={el} value={el}>
                  {el}
                </option>
              ))}
              <option value="custom">Other / Custom</option>
            </select>
            {(!COMMON_ELEMENTS.includes(element) || element === "") && (
              <input
                id="input-custom-element"
                type="text"
                placeholder="Section name"
                value={element}
                onChange={(e) => setElement(e.target.value)}
                className="w-40 px-3 py-1.5 border border-slate-200 rounded text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 text-slate-800 bg-slate-50/50"
              />
            )}
          </div>
        </div>

        {/* Principal Duty Title */}
        <div className="space-y-1">
          <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
            Principal Duty Title
          </label>
          <div className="flex gap-2">
            <select
              id="select-role"
              value={Object.values(RatingRole).includes(role as RatingRole) ? role : "custom"}
              onChange={(e) => {
                const val = e.target.value;
                if (val === "custom") {
                  setRole("");
                } else {
                  setRole(val);
                  const pool = allRecords && allRecords.length > 0 ? allRecords : records;
                  if (val === RatingRole.OIC) {
                    if (!pool.some(rec => rec.id === raterId)) {
                      setRaterInputMode("custom");
                    }
                  } else if (raterInputMode === "custom" && !raterManualName.trim()) {
                    setRaterInputMode("roster");
                  }
                }
              }}
              className="flex-1 px-3 py-1.5 border border-slate-200 rounded text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 text-slate-800 font-semibold bg-slate-50/50"
            >
              {Object.values(RatingRole).map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
              <option value="custom">Other / Custom</option>
            </select>
            {(!Object.values(RatingRole).includes(role as RatingRole) || role === "") && (
              <input
                id="input-custom-role"
                type="text"
                placeholder="Enter title"
                value={role}
                onChange={(e) => setRole(e.target.value)}
                className="w-48 px-3 py-1.5 border border-slate-200 rounded text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 text-slate-800 bg-slate-50/50 font-semibold"
              />
            )}
          </div>
        </div>

        {/* Unit Key Leader Checkbox & Title */}
        <div className="rounded-md border border-pink-200/90 bg-pink-50/50 p-2.5 space-y-2">
          <label className="flex items-center gap-2 cursor-pointer select-none">
            <input
              id="checkbox-unit-key-leader"
              type="checkbox"
              checked={isUnitKeyLeader || role === RatingRole.KEY_LEADER || role === "Key Leader"}
              onChange={(e) => {
                const checked = e.target.checked;
                setIsUnitKeyLeader(checked);
                if (!checked && (role === RatingRole.KEY_LEADER || role === "Key Leader")) {
                  // If they uncheck while role was Key Leader, keep role as is or let them toggle
                }
                if (!checked) {
                  setKeyLeaderTitle("");
                }
              }}
              className="w-4 h-4 text-pink-600 rounded border-pink-300 focus:ring-pink-500 cursor-pointer accent-pink-600"
            />
            <span className="text-xs font-bold text-pink-950 uppercase tracking-wide">
              Unit Key Leader?
            </span>
            <span className="text-[10px] text-pink-700 font-medium lowercase">
              (Displays pink bubble at Principal Duty level)
            </span>
          </label>

          {(isUnitKeyLeader || role === RatingRole.KEY_LEADER || role === "Key Leader") && (
            <div className="space-y-1 pl-6 pt-1 border-t border-pink-200/60 animate-fadeIn">
              <label className="text-[10px] font-bold text-pink-800 uppercase tracking-wider block">
                Unit Key Leader Title
              </label>
              <input
                id="input-key-leader-title"
                type="text"
                placeholder="e.g. Operations Coordinator, Enlisted Band Leader, OIC Assistant..."
                value={keyLeaderTitle}
                onChange={(e) => setKeyLeaderTitle(e.target.value)}
                className="w-full px-3 py-1.5 border border-pink-300 rounded text-xs focus:outline-none focus:ring-1 focus:ring-pink-500 text-slate-800 bg-white font-semibold"
              />
            </div>
          )}
        </div>

        {/* Element Key Leader Title (Available for all soldiers) */}
        <div className="space-y-1">
          <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block flex items-center justify-between">
            <span>Element Key Leader Title</span>
            <span className="text-[9px] text-slate-400 font-normal lowercase">(Optional • Displays on bubble)</span>
          </label>
          <div className="flex gap-2">
            <select
              id="select-element-key-leader-title"
              value={
                isCustomKeyLeader
                  ? "custom"
                  : (!elementKeyLeaderTitle
                      ? ""
                      : (elementKeyLeaderTitle === "Music Director" || elementKeyLeaderTitle === "Lead Producer")
                        ? elementKeyLeaderTitle
                        : "custom")
              }
              onChange={(e) => {
                const val = e.target.value;
                if (val === "custom") {
                  setIsCustomKeyLeader(true);
                  setElementKeyLeaderTitle(customKeyLeaderTitle || "");
                } else {
                  setIsCustomKeyLeader(false);
                  setElementKeyLeaderTitle(val);
                }
              }}
              className="flex-1 px-3 py-1.5 border border-slate-200 rounded text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 text-slate-800 font-semibold bg-slate-50/50"
            >
              <option value="">None (Standard)</option>
              <option value="Music Director">Music Director</option>
              <option value="Lead Producer">Lead Producer</option>
              <option value="custom">Other / Custom Title</option>
            </select>
            {(isCustomKeyLeader || (elementKeyLeaderTitle !== "" && elementKeyLeaderTitle !== "Music Director" && elementKeyLeaderTitle !== "Lead Producer")) && (
              <input
                id="input-custom-element-key-leader-title"
                type="text"
                placeholder="Enter custom title"
                value={elementKeyLeaderTitle}
                onChange={(e) => {
                  setElementKeyLeaderTitle(e.target.value);
                  setCustomKeyLeaderTitle(e.target.value);
                }}
                className="w-44 px-3 py-1.5 border border-slate-200 rounded text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 text-slate-800 bg-slate-50/50 font-semibold"
              />
            )}
          </div>
        </div>
      </div>

      {/* Date Ranges */}
      <div className={`border-t border-slate-200 pt-3 space-y-2 ${isOic ? "opacity-60" : ""}`}>
        <h4 className="text-[10px] font-bold text-slate-500 uppercase tracking-widest flex items-center justify-between">
          <span>Evaluation & Submission</span>
          {isOic && <span className="text-[10px] font-semibold text-slate-500 lowercase italic bg-slate-200/80 px-2 py-0.5 rounded">(Not required for OIC)</span>}
        </h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
          <div className="space-y-1">
            <label className="text-[10px] font-medium text-slate-500 uppercase">FROM Date</label>
            <input
              id="input-from-date"
              type="date"
              value={fromDate}
              disabled={isOic}
              onChange={(e) => {
                const val = e.target.value;
                setFromDate(val);
                const calculatedThru = calculateThruDate(val);
                if (calculatedThru) {
                  setThruDate(calculatedThru);
                  const calculatedHqda = add90Days(calculatedThru);
                  if (calculatedHqda) {
                    setDueHqdaDate(calculatedHqda);
                  }
                }
              }}
              className={`w-full px-2 py-1 border rounded text-xs font-mono focus:outline-none ${
                isOic
                  ? "bg-slate-100 text-slate-400 cursor-not-allowed border-slate-200"
                  : "border-slate-200 focus:ring-1 focus:ring-amber-500 text-slate-800 bg-slate-50/50"
              }`}
            />
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-medium text-slate-500 uppercase">THRU Date</label>
            <input
              id="input-thru-date"
              type="date"
              value={thruDate}
              disabled={isOic}
              onChange={(e) => {
                const val = e.target.value;
                setThruDate(val);
                const calculatedHqda = add90Days(val);
                if (calculatedHqda) {
                  setDueHqdaDate(calculatedHqda);
                }
              }}
              className={`w-full px-2 py-1 border rounded text-xs font-mono focus:outline-none ${
                isOic
                  ? "bg-slate-100 text-slate-400 cursor-not-allowed border-slate-200"
                  : "border-slate-200 focus:ring-1 focus:ring-amber-500 text-slate-800 bg-slate-50/50"
              }`}
            />
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-medium text-slate-500 uppercase">HQDA Due Date</label>
            <input
              id="input-due-hqda"
              type="date"
              value={dueHqdaDate}
              disabled={isOic}
              onChange={(e) => setDueHqdaDate(e.target.value)}
              className={`w-full px-2 py-1 border rounded text-xs font-mono focus:outline-none ${
                isOic
                  ? "bg-slate-100 text-slate-400 cursor-not-allowed border-slate-200"
                  : "border-slate-200 focus:ring-1 focus:ring-amber-500 text-slate-800 bg-slate-50/50"
              }`}
            />
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-medium text-slate-500 uppercase">Submission Type</label>
            <div className="flex flex-col gap-1.5">
              <select
                id="select-submission-type"
                value={["ANN", "COR", "CTR", "EXANN", "SR OP"].includes(submissionType) ? submissionType : "custom"}
                disabled={isOic}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === "custom") {
                    setSubmissionType("");
                  } else {
                    setSubmissionType(val);
                  }
                }}
                className={`w-full px-2.5 py-1.5 border rounded text-xs font-semibold focus:outline-none ${
                  isOic
                    ? "bg-slate-100 text-slate-400 cursor-not-allowed border-slate-200"
                    : "border-slate-200 focus:ring-1 focus:ring-amber-500 text-slate-800 bg-slate-50/50"
                }`}
              >
                <option value="ANN">ANN (Annual)</option>
                <option value="COR">COR (Change of Rater)</option>
                <option value="CTR">CTR (Complete the Record)</option>
                <option value="EXANN">EXANN (Extended Annual)</option>
                <option value="SR OP">SR OP (Senior Rater Option)</option>
                <option value="custom">Other / Custom</option>
              </select>
              {(!["ANN", "COR", "CTR", "EXANN", "SR OP"].includes(submissionType) || submissionType === "") && (
                <input
                  id="input-custom-submission-type"
                  type="text"
                  placeholder="Type Code"
                  value={submissionType}
                  disabled={isOic}
                  onChange={(e) => setSubmissionType(e.target.value.toUpperCase())}
                  className={`w-full px-2.5 py-1.5 border rounded text-xs font-bold uppercase focus:outline-none ${
                    isOic
                      ? "bg-slate-100 text-slate-400 cursor-not-allowed border-slate-200"
                      : "border-slate-200 focus:ring-1 focus:ring-amber-500 text-slate-800 bg-slate-50/50"
                  }`}
                />
              )}
            </div>
          </div>
        </div>

        {/* Change of Rater (COR) Specific Fields */}
        {submissionType === "COR" && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-2 p-3 bg-amber-50/50 border border-amber-100 rounded animate-fade-in">
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-amber-700 uppercase tracking-wider block">
                New Rater (After COR)
              </label>
              <select
                id="select-cor-new-rater"
                value={corNewRaterId}
                disabled={isOic}
                onChange={(e) => setCorNewRaterId(e.target.value)}
                className={`w-full px-3 py-1.5 border rounded text-xs focus:outline-none ${
                  isOic
                    ? "bg-slate-100 text-slate-400 cursor-not-allowed border-slate-200"
                    : "border-amber-200 focus:ring-1 focus:ring-amber-500 text-slate-800 bg-white"
                }`}
              >
                <option value="">-- Select New Rater --</option>
                {combinedRaterOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-amber-700 uppercase tracking-wider block">
                COR Effective Date
              </label>
              <input
                id="input-cor-eff-date"
                type="date"
                value={corEffectiveDate}
                disabled={isOic}
                onChange={(e) => setCorEffectiveDate(e.target.value)}
                className={`w-full px-3 py-1.5 border rounded text-xs font-mono focus:outline-none ${
                  isOic
                    ? "bg-slate-100 text-slate-400 cursor-not-allowed border-slate-200"
                    : "border-amber-200 focus:ring-1 focus:ring-amber-500 text-slate-800 bg-white"
                }`}
              />
            </div>
          </div>
        )}
      </div>

      {/* NCOER Status Tracking */}
      <div className={`border-t border-slate-200 pt-3 space-y-2 ${isOic ? "opacity-60" : ""}`}>
        <h4 className="text-[10px] font-bold text-slate-500 uppercase tracking-widest flex items-center justify-between">
          <span>NCOER Status Tracking</span>
          {isOic && <span className="text-[10px] font-semibold text-slate-500 lowercase italic bg-slate-200/80 px-2 py-0.5 rounded">(Not required for OIC)</span>}
        </h4>
        <div className="grid grid-cols-1 gap-3">
          <div className="space-y-1">
            <label className="text-[10px] font-medium text-slate-500 uppercase">NCOER Status</label>
            <div className="flex flex-col gap-1.5">
              <select
                id="select-ncoer-status"
                value={isCustomStatus ? "custom" : ncoerStatus}
                disabled={!isCurrentVersion || isOic}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === "custom") {
                    setIsCustomStatus(true);
                    setNcoerStatus("");
                    if (!ncoerStatusDate) {
                      setNcoerStatusDate(new Date().toISOString().split('T')[0]);
                    }
                  } else {
                    setIsCustomStatus(false);
                    setNcoerStatus(val);
                    if (val && !ncoerStatusDate) {
                      setNcoerStatusDate(new Date().toISOString().split('T')[0]);
                    } else if (!val) {
                      setNcoerStatusDate("");
                    }
                  }
                }}
                className={`w-full px-2.5 py-1.5 border border-slate-200 rounded text-xs focus:outline-none font-semibold ${
                  !isCurrentVersion || isOic
                    ? "bg-slate-100 text-slate-400 cursor-not-allowed border-slate-200" 
                    : "text-slate-800 bg-slate-50/50 focus:ring-1 focus:ring-amber-500"
                }`}
              >
                <option value="">-- Blank --</option>
                <option value="Not Submitted to HR">Not Submitted to HR</option>
                <option value="Submitted to HR">Submitted to HR</option>
                <option value="Reviewing - HR">Reviewing - HR</option>
                <option value="Reviewing - CSM">Reviewing - CSM</option>
                <option value="Returned for Edits">Returned for Edits</option>
                <option value="Out for Signatures">Out for Signatures</option>
                <option value="Submitted to HQDA">Submitted to HQDA</option>
                <option value="Late">Late</option>
                <option value="custom">Other / Custom Status...</option>
              </select>

              {(ncoerStatus === "Late" || (isCustomStatus && customStatusText.toLowerCase().includes("late")) || !!editingRecord?.priorThru) && (
                <div className="mt-3 p-3 bg-amber-50 border border-amber-200 rounded-lg space-y-3 animate-in fade-in slide-in-from-top-2 duration-300">
                  <div className="flex items-center gap-2 mb-1">
                    <div className="w-1.5 h-4 bg-amber-500 rounded-full" />
                    <span className="text-[10px] font-black text-amber-800 uppercase tracking-tight">Late NCOER Rating Chain</span>
                  </div>
                  
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-[9px] font-bold text-amber-700 uppercase tracking-wider block">Late Rater</label>
                      <select
                        value={lateRaterId}
                        onChange={(e) => setLateRaterId(e.target.value)}
                        className="w-full px-2.5 py-1.5 border border-amber-200 rounded text-xs text-slate-800 bg-white focus:outline-none focus:ring-1 focus:ring-amber-500 font-medium"
                      >
                        <option value="">-- Select Late Rater --</option>
                        {combinedRaterOptions.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[9px] font-bold text-amber-700 uppercase tracking-wider block">Late Senior Rater</label>
                      <select
                        value={lateSeniorRaterId}
                        onChange={(e) => setLateSeniorRaterId(e.target.value)}
                        className="w-full px-2.5 py-1.5 border border-amber-200 rounded text-xs text-slate-800 bg-white focus:outline-none focus:ring-1 focus:ring-amber-500 font-medium"
                      >
                        <option value="">-- Select Late SR --</option>
                        {combinedRaterOptions.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <p className="text-[9px] text-amber-600 font-medium italic">
                    Specify who the Rater and Senior Rater were during the historical period of this late NCOER.
                  </p>
                </div>
              )}

              {isCustomStatus && (
                <input
                  id="input-custom-ncoer-status"
                  type="text"
                  placeholder="Enter Custom NCOER Status"
                  value={customStatusText}
                  disabled={!isCurrentVersion || isOic}
                  onChange={(e) => setCustomStatusText(e.target.value)}
                  className={`w-full px-2.5 py-1.5 border border-slate-200 rounded text-xs focus:outline-none ${
                    !isCurrentVersion || isOic
                      ? "bg-slate-100 text-slate-400 cursor-not-allowed border-slate-200" 
                      : "text-slate-800 bg-slate-50/50 focus:ring-1 focus:ring-amber-500"
                  }`}
                />
              )}

              {isOic ? (
                <p className="text-[10px] text-slate-500 font-medium italic mt-1 leading-normal">
                  Evaluation dates and NCOER status tracking are disabled for OIC positions.
                </p>
              ) : !isCurrentVersion ? (
                <p className="text-[10px] text-slate-500 font-medium italic mt-1 leading-normal">
                  NCOER Status is read-only in draft modeling views ({activeVersion === "future" ? "Projected" : "Alternate"}) and can only be updated from the Current roster view.
                </p>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      {/* Rating Chain */}
      <div className="border-t border-slate-200 pt-3 space-y-3">
        <h4 className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Rating Chain Assignment</h4>
        
        {/* If Role is Element Leader, show customized Rater and Manual Senior Rater entry section */}
        {role === RatingRole.ELEMENT_LEADER ? (
          <div className="p-3.5 bg-sky-50/80 border border-sky-200 rounded-md space-y-3 animate-fade-in">
            <div>
              <h5 className="text-[11px] font-bold text-sky-900 uppercase tracking-wider">
                Element Leader Rating Chain
              </h5>
              <p className="text-[10px] text-sky-700 font-medium">
                Assign direct Rater and enter Senior Rater details manually.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {/* 1. Rater Selection (First) */}
              <div className="space-y-2 bg-white p-3 rounded border border-sky-200 shadow-sm">
                <label className="text-[10px] font-bold text-sky-900 uppercase tracking-wider block">
                  1. Rater (Direct Supervisor)
                </label>
                <select
                  id="select-rater"
                  value={raterId}
                  onChange={(e) => handleRaterSelect(e.target.value)}
                  className={`w-full px-2.5 py-1.5 border rounded text-xs text-slate-800 bg-white focus:outline-none focus:ring-1 ${
                    twoRanksAboveWarning || sameRankWarning ? "border-rose-300 focus:ring-rose-500 bg-rose-50/30" : "border-slate-200 focus:ring-sky-500"
                  }`}
                >
                  <option value="">-- None (Top Level) --</option>
                  {combinedRaterRoleOptions.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>

                {(twoRanksAboveWarning || sameRankWarning) && (
                  <div className="mt-1.5 text-[10px] font-semibold text-rose-600 bg-rose-50 border border-rose-100 rounded p-1.5 flex items-start gap-1">
                    <AlertTriangle className="w-3 h-3 text-rose-500 flex-shrink-0 mt-0.5 animate-pulse" />
                    <span>{twoRanksAboveWarning || sameRankWarning}</span>
                  </div>
                )}

                <div className="space-y-1 pt-1">
                  <label className="text-[9px] font-bold text-slate-500 uppercase tracking-wider block">
                    Rater Effective Date
                  </label>
                  <input
                    id="input-rater-eff-date"
                    type="date"
                    value={raterEffectiveDate}
                    onChange={(e) => setRaterEffectiveDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded text-xs focus:outline-none focus:ring-1 focus:ring-sky-500 text-slate-800 bg-white font-mono"
                  />
                </div>
              </div>

              {/* 2. Senior Rater Manual Entry (Second) */}
              <div className="space-y-2 bg-white p-3 rounded border border-sky-200 shadow-sm md:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-[10px] font-bold text-sky-900 uppercase tracking-wider block">
                    2. Senior Rater (Manual Entry)
                  </label>
                  {selectedRaterRecord?.raterId && selectedRaterRecord.raterId !== "-" && (() => {
                    const raterOwnerSource = allRecords && allRecords.length > 0 ? allRecords : records;
                    const oicRaterRec = raterOwnerSource.find(rec => rec.id === selectedRaterRecord.raterId);
                    const targetSrDisplay = oicRaterRec
                      ? formatNameToLastFirstRank(oicRaterRec.name, oicRaterRec.rank)
                      : formatNameToLastFirstRank(selectedRaterRecord.raterId);
                    const currentSrFormatted = srManualName.trim()
                      ? formatNameToLastFirstRank(srManualName.trim(), srManualRank.trim())
                      : "";
                    if (!targetSrDisplay || currentSrFormatted.toLowerCase() === targetSrDisplay.toLowerCase()) return null;
                    return (
                      <button
                        type="button"
                        onClick={() => {
                          if (oicRaterRec) {
                            setSeniorRaterId(oicRaterRec.id);
                            setSrManualRank(oicRaterRec.rank || "MAJ");
                            setSrManualName(oicRaterRec.name);
                          } else {
                            const parsed = parseManualRankAndName(selectedRaterRecord.raterId, "MAJ");
                            setSeniorRaterId(selectedRaterRecord.raterId);
                            setSrManualRank(parsed.rank);
                            setSrManualName(parsed.name);
                          }
                          if (!seniorRaterEffectiveDate && raterEffectiveDate) {
                            setSeniorRaterEffectiveDate(raterEffectiveDate);
                          }
                        }}
                        className="px-2 py-0.5 bg-sky-100 hover:bg-sky-200 text-sky-800 border border-sky-300 rounded text-[10px] font-bold transition-colors cursor-pointer"
                      >
                        Use {selectedRaterRecord.role === RatingRole.OIC ? "OIC" : "Rater"}&apos;s Rater: {targetSrDisplay}
                      </button>
                    );
                  })()}
                </div>

                {combinedRaterOptions.length > 0 && (
                  <div className="space-y-1">
                    <label className="text-[9px] font-bold text-slate-400 uppercase tracking-wider block">
                      Quick-Fill from Existing / External Raters
                    </label>
                    <select
                      id="select-sr-quick-fill"
                      value=""
                      onChange={(e) => {
                        const val = e.target.value;
                        if (!val) return;
                        const rList = allRecords && allRecords.length > 0 ? allRecords : records;
                        const matched = rList.find(rec => rec.id === val);
                        if (matched) {
                          setSeniorRaterId(matched.id);
                          setSrManualRank(matched.rank || "MAJ");
                          setSrManualName(matched.name);
                        } else {
                          const parsed = parseManualRankAndName(val, "MAJ");
                          setSeniorRaterId(val);
                          setSrManualRank(parsed.rank);
                          setSrManualName(parsed.name);
                        }
                      }}
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded text-xs text-slate-700 bg-slate-50/70 focus:outline-none focus:ring-1 focus:ring-sky-500"
                    >
                      <option value="">-- Optional: Pick an existing / external person to populate below --</option>
                      {combinedRaterOptions.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Rank */}
                  <div className="space-y-1">
                    <label className="text-[9px] font-bold text-slate-500 uppercase tracking-wider block">
                      Senior Rater Rank <span className="text-rose-500">*</span>
                    </label>
                    <div className="flex gap-1.5">
                      <select
                        id="select-sr-manual-rank"
                        value={SENIOR_RATER_RANKS.includes(srManualRank) ? srManualRank : "custom"}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === "custom") {
                            setSrManualRank("");
                          } else {
                            setSrManualRank(val);
                          }
                        }}
                        className="flex-1 px-2.5 py-1.5 border border-slate-200 rounded text-xs font-semibold text-slate-800 bg-white focus:outline-none focus:ring-1 focus:ring-sky-500"
                      >
                        {SENIOR_RATER_RANKS.map((rk) => (
                          <option key={rk} value={rk}>
                            {rk}
                          </option>
                        ))}
                        <option value="custom">Other / Custom</option>
                      </select>
                      {!SENIOR_RATER_RANKS.includes(srManualRank) && (
                        <input
                          id="input-sr-manual-custom-rank"
                          type="text"
                          placeholder="Rank"
                          value={srManualRank}
                          onChange={(e) => setSrManualRank(e.target.value)}
                          className="w-20 px-2 py-1.5 border border-slate-200 rounded text-xs text-slate-800 bg-white font-bold uppercase"
                        />
                      )}
                    </div>
                  </div>

                  {/* Name (Last, First) */}
                  <div className="space-y-1">
                    <label className="text-[9px] font-bold text-slate-500 uppercase tracking-wider block">
                      Senior Rater Name (Last, First) <span className="text-rose-500">*</span>
                    </label>
                    <input
                      id="input-sr-manual-name"
                      type="text"
                      placeholder="e.g. Alger, Bonnie"
                      value={srManualName}
                      onChange={(e) => setSrManualName(e.target.value)}
                      onBlur={() => {
                        if (srManualName.trim()) {
                          const formatted = formatNameToLastFirstRank(srManualName.trim()).replace(/\s*\([^)]+\)$/, "");
                          setSrManualName(formatted);
                        }
                      }}
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded text-xs font-semibold text-slate-800 bg-white focus:outline-none focus:ring-1 focus:ring-sky-500"
                    />
                  </div>
                </div>

                {/* Senior Rater Effective Date */}
                <div className="space-y-1 pt-1">
                  <label className="text-[9px] font-bold text-slate-500 uppercase tracking-wider block">
                    Senior Rater Effective Date
                  </label>
                  <input
                    id="input-senior-rater-eff-date"
                    type="date"
                    value={seniorRaterEffectiveDate}
                    onChange={(e) => setSeniorRaterEffectiveDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded text-xs focus:outline-none focus:ring-1 focus:ring-sky-500 text-slate-800 bg-white font-mono"
                  />
                </div>
              </div>
            </div>
          </div>
        ) : isOic ? (
          <div className="p-3.5 bg-amber-50/70 border border-amber-200 rounded-md space-y-3 animate-fade-in">
            <div>
              <h5 className="text-[11px] font-bold text-amber-950 uppercase tracking-wider">
                OIC Rating Chain
              </h5>
              <p className="text-[10px] text-amber-800 font-medium">
                Enter an external / custom rater (not in the Element roster) or choose someone from the roster. Updating this rater will prompt to update the Element Leader&apos;s Senior Rater.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {/* 1. OIC Rater (Custom External or Roster) */}
              <div className="space-y-2.5 bg-white p-3 rounded border border-amber-200 shadow-sm md:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-[10px] font-bold text-amber-950 uppercase tracking-wider block">
                    1. Rater (Direct Supervisor)
                  </label>
                  <div className="inline-flex rounded border border-slate-200 bg-slate-100 p-0.5">
                    <button
                      type="button"
                      id="btn-oic-rater-custom"
                      onClick={() => {
                        setRaterInputMode("custom");
                        if (!raterManualName && raterId) {
                          const rList = allRecords && allRecords.length > 0 ? allRecords : records;
                          const matched = rList.find(rec => rec.id === raterId);
                          if (matched) {
                            setRaterManualRank(matched.rank || "LTC");
                            setRaterManualName(matched.name);
                          } else if (!isLooksLikeId(raterId)) {
                            const parsed = parseManualRankAndName(raterId, "LTC");
                            setRaterManualRank(parsed.rank);
                            setRaterManualName(parsed.name);
                          }
                        }
                      }}
                      className={`px-2 py-0.5 rounded text-[10px] font-bold transition-colors cursor-pointer ${
                        raterInputMode === "custom"
                          ? "bg-amber-500 text-slate-900 shadow-xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      Custom / External
                    </button>
                    <button
                      type="button"
                      id="btn-oic-rater-roster"
                      onClick={() => setRaterInputMode("roster")}
                      className={`px-2 py-0.5 rounded text-[10px] font-bold transition-colors cursor-pointer ${
                        raterInputMode === "roster"
                          ? "bg-amber-500 text-slate-900 shadow-xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      Select from Roster
                    </button>
                  </div>
                </div>

                {raterInputMode === "custom" ? (
                  <div className="space-y-2.5">
                    {manualSeniorRaters.length > 0 && (
                      <div className="space-y-1">
                        <label className="text-[9px] font-bold text-slate-400 uppercase tracking-wider block">
                          Quick-Fill Existing External Name
                        </label>
                        <select
                          id="select-oic-external-quick-fill"
                          value=""
                          onChange={(e) => {
                            const val = e.target.value;
                            if (!val) return;
                            const parsed = parseManualRankAndName(val, "LTC");
                            setRaterManualRank(parsed.rank);
                            setRaterManualName(parsed.name);
                          }}
                          className="w-full px-2.5 py-1.5 border border-slate-200 rounded text-xs text-slate-700 bg-slate-50/70 focus:outline-none focus:ring-1 focus:ring-amber-500"
                        >
                          <option value="">-- Optional: Pick a previously entered external name --</option>
                          {manualSeniorRaters.map((m) => (
                            <option key={m} value={m}>
                              {formatNameToLastFirstRank(m)}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-[9px] font-bold text-slate-500 uppercase tracking-wider block">
                          Rater Rank
                        </label>
                        <div className="flex gap-1.5">
                          <select
                            id="select-oic-rater-rank"
                            value={SENIOR_RATER_RANKS.includes(raterManualRank) ? raterManualRank : "custom"}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === "custom") {
                                setRaterManualRank("");
                              } else {
                                setRaterManualRank(val);
                              }
                            }}
                            className="flex-1 px-2.5 py-1.5 border border-slate-200 rounded text-xs font-semibold text-slate-800 bg-white focus:outline-none focus:ring-1 focus:ring-amber-500"
                          >
                            {SENIOR_RATER_RANKS.map((rk) => (
                              <option key={rk} value={rk}>
                                {rk}
                              </option>
                            ))}
                            <option value="custom">Other / Custom</option>
                          </select>
                          {!SENIOR_RATER_RANKS.includes(raterManualRank) && (
                            <input
                              id="input-oic-rater-custom-rank"
                              type="text"
                              placeholder="Rank"
                              value={raterManualRank}
                              onChange={(e) => setRaterManualRank(e.target.value.toUpperCase())}
                              className="w-20 px-2 py-1.5 border border-slate-200 rounded text-xs text-slate-800 bg-white font-bold uppercase"
                            />
                          )}
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label className="text-[9px] font-bold text-slate-500 uppercase tracking-wider block">
                          Rater Name (Last, First)
                        </label>
                        <input
                          id="input-oic-rater-name"
                          type="text"
                          placeholder="e.g. Smith, Jane"
                          value={raterManualName}
                          onChange={(e) => setRaterManualName(e.target.value)}
                          onBlur={() => {
                            if (raterManualName.trim()) {
                              const formatted = formatNameToLastFirstRank(raterManualName.trim()).replace(/\s*\([^)]+\)$/, "");
                              setRaterManualName(formatted);
                            }
                          }}
                          className="w-full px-2.5 py-1.5 border border-slate-200 rounded text-xs font-semibold text-slate-800 bg-white focus:outline-none focus:ring-1 focus:ring-amber-500"
                        />
                      </div>
                    </div>

                    {raterManualName.trim() && (
                      <p className="text-[10px] text-amber-900 font-semibold">
                        Listed as:{" "}
                        <span className="font-bold">
                          {formatNameToLastFirstRank(raterManualName.trim(), raterManualRank.trim())}
                        </span>
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="space-y-1">
                    <select
                      id="select-rater"
                      value={raterId}
                      onChange={(e) => handleRaterSelect(e.target.value)}
                      className={`w-full px-2.5 py-1.5 border rounded text-xs text-slate-800 bg-white focus:outline-none focus:ring-1 ${
                        twoRanksAboveWarning || sameRankWarning ? "border-rose-300 focus:ring-rose-500 bg-rose-50/30" : "border-slate-200 focus:ring-amber-500"
                      }`}
                    >
                      <option value="">-- None (Top Level) --</option>
                      {combinedRaterRoleOptions.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    {(twoRanksAboveWarning || sameRankWarning) && (
                      <div className="mt-1.5 text-[10px] font-semibold text-rose-600 bg-rose-50 border border-rose-100 rounded p-1.5 flex items-start gap-1">
                        <AlertTriangle className="w-3 h-3 text-rose-500 flex-shrink-0 mt-0.5 animate-pulse" />
                        <span>{twoRanksAboveWarning || sameRankWarning}</span>
                      </div>
                    )}
                  </div>
                )}

                <div className="space-y-1 pt-1">
                  <label className="text-[9px] font-bold text-slate-500 uppercase tracking-wider block">
                    Rater Effective Date
                  </label>
                  <input
                    id="input-rater-eff-date"
                    type="date"
                    value={raterEffectiveDate}
                    onChange={(e) => setRaterEffectiveDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 text-slate-800 bg-white font-mono"
                  />
                </div>
              </div>

              {/* 2. Senior Rater & Reviewer for OIC */}
              <div className="space-y-3 bg-white p-3 rounded border border-amber-200 shadow-sm">
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-amber-950 uppercase tracking-wider block">
                    2. Senior Rater
                  </label>
                  <select
                    id="select-senior-rater"
                    value={seniorRaterId}
                    onChange={(e) => setSeniorRaterId(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 text-slate-800 bg-white"
                  >
                    <option value="">-- None --</option>
                    {combinedRaterOptions.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  {seniorRaterId && (
                    <div className="pt-1 space-y-0.5">
                      <label className="text-[9px] font-bold text-slate-400 uppercase tracking-wider block">
                        Sr Rater Effective Date
                      </label>
                      <input
                        id="input-senior-rater-eff-date"
                        type="date"
                        value={seniorRaterEffectiveDate}
                        onChange={(e) => setSeniorRaterEffectiveDate(e.target.value)}
                        className="w-full px-2 py-1 border border-slate-200 rounded text-[11px] focus:outline-none focus:ring-1 focus:ring-amber-500 text-slate-800 bg-white font-mono"
                      />
                    </div>
                  )}
                </div>

                <div className="space-y-1 pt-2 border-t border-slate-100">
                  <label className="text-[10px] font-bold text-amber-950 uppercase tracking-wider block">
                    3. Reviewer
                  </label>
                  <select
                    id="select-reviewer"
                    value={reviewerId}
                    onChange={(e) => setReviewerId(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 text-slate-800 bg-white"
                  >
                    <option value="">-- None --</option>
                    {combinedRaterOptions.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  {reviewerId && (
                    <div className="pt-1 space-y-0.5">
                      <label className="text-[9px] font-bold text-slate-400 uppercase tracking-wider block">
                        Reviewer Effective Date
                      </label>
                      <input
                        id="input-reviewer-eff-date"
                        type="date"
                        value={reviewerEffectiveDate}
                        onChange={(e) => setReviewerEffectiveDate(e.target.value)}
                        className="w-full px-2 py-1 border border-slate-200 rounded text-[11px] focus:outline-none focus:ring-1 focus:ring-amber-500 text-slate-800 bg-white font-mono"
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {/* Rater */}
            <div className="space-y-1">
              <label className="text-[10px] font-medium text-slate-500 uppercase">Rater (Direct Supervisor)</label>
              <select
                id="select-rater"
                value={raterId}
                onChange={(e) => handleRaterSelect(e.target.value)}
                className={`w-full px-3 py-1.5 border rounded text-xs focus:outline-none focus:ring-1 text-slate-800 bg-slate-50/50 ${
                  twoRanksAboveWarning || sameRankWarning ? "border-rose-300 focus:ring-rose-500 bg-rose-50/30" : "border-slate-200 focus:ring-amber-500"
                }`}
              >
                <option value="">-- None (Top Level) --</option>
                {combinedRaterRoleOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
              {(twoRanksAboveWarning || sameRankWarning) && (
                <div className="mt-1.5 text-[10px] font-semibold text-rose-600 bg-rose-50 border border-rose-100 rounded p-1.5 flex items-start gap-1">
                  <AlertTriangle className="w-3 h-3 text-rose-500 flex-shrink-0 mt-0.5 animate-pulse" />
                  <span>{twoRanksAboveWarning || sameRankWarning}</span>
                </div>
              )}
              {raterId && (
                <div className="pt-1.5 space-y-0.5 animate-fade-in">
                  <label className="text-[9px] font-bold text-slate-400 uppercase tracking-wider block">Rater Effective Date</label>
                  <input
                    id="input-rater-eff-date"
                    type="date"
                    value={raterEffectiveDate}
                    onChange={(e) => setRaterEffectiveDate(e.target.value)}
                    className="w-full px-2 py-1 border border-slate-200 rounded text-[11px] focus:outline-none focus:ring-1 focus:ring-amber-500 text-slate-800 bg-slate-50/50 font-mono"
                  />
                </div>
              )}
            </div>

            {/* Senior Rater */}
            <div className="space-y-1">
              <label className="text-[10px] font-medium text-slate-500 uppercase">Senior Rater</label>
              <select
                id="select-senior-rater"
                value={seniorRaterId}
                onChange={(e) => setSeniorRaterId(e.target.value)}
                className="w-full px-3 py-1.5 border border-slate-200 rounded text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 text-slate-800 bg-slate-50/50"
              >
                <option value="">-- None --</option>
                {combinedRaterOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
              {seniorRaterId && (
                <div className="pt-1.5 space-y-0.5 animate-fade-in">
                  <label className="text-[9px] font-bold text-slate-400 uppercase tracking-wider block">Sr Rater Effective Date</label>
                  <input
                    id="input-senior-rater-eff-date"
                    type="date"
                    value={seniorRaterEffectiveDate}
                    onChange={(e) => setSeniorRaterEffectiveDate(e.target.value)}
                    className="w-full px-2 py-1 border border-slate-200 rounded text-[11px] focus:outline-none focus:ring-1 focus:ring-amber-500 text-slate-800 bg-slate-50/50 font-mono"
                  />
                </div>
              )}
            </div>

            {/* Reviewer */}
            <div className="space-y-1">
              <label className="text-[10px] font-medium text-slate-500 uppercase">Reviewer</label>
              <select
                id="select-reviewer"
                value={reviewerId}
                onChange={(e) => setReviewerId(e.target.value)}
                className="w-full px-3 py-1.5 border border-slate-200 rounded text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 text-slate-800 bg-slate-50/50"
              >
                <option value="">-- None --</option>
                {combinedRaterOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
              {reviewerId && (
                <div className="pt-1.5 space-y-0.5 animate-fade-in">
                  <label className="text-[9px] font-bold text-slate-400 uppercase tracking-wider block">Reviewer Effective Date</label>
                  <input
                    id="input-reviewer-eff-date"
                    type="date"
                    value={reviewerEffectiveDate}
                    onChange={(e) => setReviewerEffectiveDate(e.target.value)}
                    className="w-full px-2 py-1 border border-slate-200 rounded text-[11px] focus:outline-none focus:ring-1 focus:ring-amber-500 text-slate-800 bg-slate-50/50 font-mono"
                  />
                </div>
              )}
            </div>
          </div>
        )}

        {/* Exception to Policy (ETP) / Discrepancy Section */}
        <div className="pt-4 border-t border-slate-200 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4 text-amber-500" />
              <label className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                Exception to Policy (ETP) / Discrepancy Info
              </label>
            </div>
            <span className="text-[10px] text-slate-400 font-medium">Optional for rule variances</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* Reason for discrepancy & ETP */}
            <div className="space-y-1 md:col-span-2">
              <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                Reason for Discrepancy & Reason for Exception to Policy
              </label>
              <textarea
                rows={2}
                value={etpReason}
                onChange={(e) => setEtpReason(e.target.value)}
                placeholder="Enter justification / operational reason for discrepancy and why an ETP is requested..."
                className="w-full px-3 py-1.5 border border-slate-200 rounded text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 text-slate-800 bg-slate-50/50"
              />
            </div>

            {/* ETP Status */}
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                Exception to Policy Status
              </label>
              <select
                value={etpStatus}
                onChange={(e) => setEtpStatus(e.target.value)}
                className="w-full px-3 py-1.5 border border-slate-200 rounded text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 text-slate-800 bg-slate-50/50"
              >
                <option value="pending">Pending</option>
                <option value="approved">Approved</option>
                <option value="none">None / Not Requested</option>
              </select>
            </div>

            {/* Date of Approved ETP */}
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                Date of Approved ETP
              </label>
              <input
                type="date"
                value={etpApprovedDate}
                onChange={(e) => setEtpApprovedDate(e.target.value)}
                className="w-full px-3 py-1.5 border border-slate-200 rounded text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 text-slate-800 bg-slate-50/50 font-mono"
              />
            </div>

            {/* Notes */}
            <div className="space-y-1 md:col-span-2">
              <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                Notes
              </label>
              <textarea
                rows={2}
                value={etpNotes}
                onChange={(e) => setEtpNotes(e.target.value)}
                placeholder="Additional notes, memorandum tracking numbers, endorsement details..."
                className="w-full px-3 py-1.5 border border-slate-200 rounded text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 text-slate-800 bg-slate-50/50"
              />
            </div>
          </div>
        </div>
      </div>
      </div>

      {/* Buttons */}
      <div className={`flex justify-end gap-2.5 px-5 py-3 border-t shrink-0 ${
        isProjected 
          ? "bg-blue-100/40 border-blue-200" 
          : isAlternate 
            ? "bg-emerald-100/40 border-emerald-200" 
            : "bg-slate-50/90 border-slate-200"
      }`}>
        <button
          type="button"
          onClick={onCancel}
          className="px-3.5 py-1.5 border border-slate-200 rounded text-xs font-semibold text-slate-600 hover:bg-slate-100 bg-white transition-colors"
          id="btn-form-cancel"
        >
          Cancel
        </button>
        <button
          type="submit"
          className="px-4 py-1.5 bg-amber-500 hover:bg-amber-600 text-slate-900 rounded text-xs font-bold shadow-sm flex items-center gap-1 transition-colors"
          id="btn-form-save"
        >
          <Check className="w-3.5 h-3.5" />
          {editingRecord ? "SAVE CHANGES" : "ADD PROFILE"}
        </button>
      </div>

      {srChangeProposal && (
        <div className="fixed inset-0 bg-slate-900/65 flex justify-center items-center p-4 z-[300] overflow-y-auto animate-fade-in print:hidden">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-slate-200 animate-in zoom-in-95 duration-200 p-6 space-y-4">
            <div className="flex items-center gap-2.5 pb-2 border-b border-slate-100">
              <div className="p-2 bg-amber-50 rounded-full text-amber-600">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-slate-900">Rating Chain Check</h4>
                <p className="text-[10px] text-slate-500">Rater change detected</p>
              </div>
            </div>

            <div className="space-y-2.5">
              <p className="text-xs text-slate-600 leading-relaxed">
                You've changed the Rater to <strong className="text-slate-800">{srChangeProposal.newRaterName}</strong>. 
                Based on the current rating structure, the Senior Rater should typically also change to:
              </p>
              
              <div className="bg-slate-50 border border-slate-200/60 rounded-xl p-3 flex items-center justify-between">
                <div>
                  <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider block">Expected Senior Rater</span>
                  <span className="text-xs font-bold text-slate-800">{srChangeProposal.proposedSrName}</span>
                </div>
                <div className="px-2 py-1 bg-amber-100/50 text-amber-800 rounded text-[9px] font-bold tracking-wide uppercase border border-amber-200/30">
                  Recommended
                </div>
              </div>

              <div className="space-y-3 pt-2">
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                    New Rater Effective Date
                  </label>
                  <input
                    type="date"
                    value={proposalRaterEffDate}
                    onChange={(e) => {
                      const newVal = e.target.value;
                      setProposalRaterEffDate(newVal);
                      if (proposalSrEffDate === proposalRaterEffDate) {
                        setProposalSrEffDate(newVal);
                      }
                      if (proposalReviewerEffDate === proposalRaterEffDate) {
                        setProposalReviewerEffDate(newVal);
                      }
                    }}
                    className="w-full px-3 py-1.5 border border-slate-200 rounded text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 text-slate-800 font-mono bg-slate-50/30"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                    Senior Rater Effective Date
                  </label>
                  <input
                    type="date"
                    value={proposalSrEffDate}
                    onChange={(e) => setProposalSrEffDate(e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-200 rounded text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 text-slate-800 font-mono bg-slate-50/30"
                  />
                  <p className="text-[9px] text-slate-400">
                    Defaults to the new Rater's effective date.
                  </p>
                </div>
              </div>

              {srChangeProposal.requiresReviewer && (
                <div className="space-y-3 pt-3 border-t border-slate-100 mt-2">
                  <div className="bg-blue-50/50 border border-blue-200/60 rounded-xl p-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-[9px] font-bold text-blue-500 uppercase tracking-wider block">Required Reviewer (for MSG SR)</span>
                        <span className="text-xs font-bold text-slate-800">
                          {srChangeProposal.proposedReviewerName || "Unassigned (SGM rater of MSG not found)"}
                        </span>
                      </div>
                      <div className="px-2 py-1 bg-blue-100 text-blue-800 rounded text-[9px] font-bold tracking-wide uppercase border border-blue-200/30">
                        Required
                      </div>
                    </div>
                    <p className="text-[9.5px] text-slate-500 mt-1.5 leading-normal">
                      Since the recommended Senior Rater is a <strong className="text-slate-700">MSG</strong>, a Reviewer (typically the MSG's SGM/CSM rater) must be added to the rating chain.
                    </p>
                  </div>

                  {srChangeProposal.proposedReviewerId && (
                    <div className="space-y-1">
                      <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                        Reviewer Effective Date
                      </label>
                      <input
                        type="date"
                        value={proposalReviewerEffDate}
                        onChange={(e) => setProposalReviewerEffDate(e.target.value)}
                        className="w-full px-3 py-1.5 border border-slate-200 rounded text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 text-slate-800 font-mono bg-slate-50/30"
                      />
                      <p className="text-[9px] text-slate-400">
                        Defaults to the new Rater's effective date.
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setRaterEffectiveDate(proposalRaterEffDate);
                  setSrChangeProposal(null);
                }}
                className="px-3.5 py-1.5 border border-slate-200 rounded text-xs font-semibold text-slate-600 hover:bg-slate-50 bg-white transition-colors"
              >
                No, Keep Current SR
              </button>
              <button
                type="button"
                onClick={() => handleAcceptSrChange(
                  proposalRaterEffDate,
                  proposalSrEffDate,
                  srChangeProposal.proposedReviewerId,
                  proposalReviewerEffDate
                )}
                className="px-4 py-1.5 bg-amber-500 hover:bg-amber-600 text-slate-900 rounded text-xs font-bold shadow-sm flex items-center gap-1 transition-colors"
              >
                <Check className="w-3.5 h-3.5" />
                Change Senior Rater
              </button>
            </div>
          </div>
        </div>
      )}
    </form>
  );
}
