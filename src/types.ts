/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export enum RatingRole {
  OIC = "OIC",
  ELEMENT_LEADER = "Element Leader",
  GROUP_LEADER = "Group Leader",
  KEY_LEADER = "Key Leader",
  SECTION_LEADER = "Section Leader",
  MASTER_MUSICIAN = "Master Musician",
  SENIOR_MUSICIAN = "Senior Musician",
  SENIOR_SUPPORT_MUSICIAN = "Senior Support Musician",
  MUSICIAN = "Musician",
  SUPPORT_MUSICIAN = "Support Musician"
}


export interface RatingScheme {
  id: string;
  name: string;
  userId: string;
  createdAt: number;
  updatedAt: number;
  isShared?: boolean;
  allowEdit?: boolean;
  allowEditCurrent?: boolean;
  effectiveAsOf?: string;
  proposedEffectiveDateFuture?: string;
  proposedEffectiveDateAlternate?: string;
}

export interface ArmyRatingRecord {
  id: string;
  userId?: string;
  schemeId?: string;
  element: string; // e.g. Brass, Woodwinds, Percussion, Command
  dutyMosc: string; // Duty MOSC (e.g. 42R, 42S)
  rank: string; // Rank (e.g. MAJ, SGM, SFC, SSG, SGT, SPC, CPL, PFC)
  name: string; // Name (Last, First)
  from: string; // From Date (YYYY-MM-DD)
  thru: string; // Thru Date (YYYY-MM-DD)
  dueHqda: string; // Due to HQDA Date (YYYY-MM-DD)
  raterId: string; // ID of Rater (links to another ArmyRatingRecord)
  raterEffectiveDate?: string; // Effective Date of Rater (YYYY-MM-DD)
  seniorRaterId: string; // ID of Senior Rater
  seniorRaterEffectiveDate?: string; // Effective Date of Senior Rater (YYYY-MM-DD)
  reviewerId: string; // ID of Reviewer
  reviewerEffectiveDate?: string; // Effective Date of Reviewer (YYYY-MM-DD)
  submissionType?: string; // Submission Type (ANN, COR, CTR, EXANN)
  corNewRaterId?: string; // New Rater ID for Change of Rater (links to another ArmyRatingRecord)
  corEffectiveDate?: string; // Effective Date for Change of Rater (YYYY-MM-DD)
  role: RatingRole | string; // Principal Duty Title / Role in the organization layout
  elementKeyLeaderTitle?: string; // Element Key Leader Title (e.g. Music Director, Lead Producer, or custom)
  isUnitKeyLeader?: boolean; // Checkbox indicating soldier is a Unit Key Leader (pink bubble)
  keyLeaderTitle?: string; // Custom title for unit key leader positions
  etpReason?: string; // Reason for discrepancy and reason for exception to policy
  etpStatus?: "pending" | "approved" | "none" | string; // Exception to policy status
  etpApprovedDate?: string; // Date of approved ETP (YYYY-MM-DD)
  etpNotes?: string; // Notes for the exception to policy
  version?: "current" | "future" | "alternate" | string; // Version profile draft
  ncoerStatus?: string; // NCOER Status
  ncoerStatusDate?: string; // NCOER Status change date/timestamp (YYYY-MM-DD)
  isLateMode?: boolean; // Flag if record is in 'Late' mode for NCOER
  priorThru?: string; // Prior Thru Date for late mode
  priorDueHqda?: string; // Prior Due to HQDA Date for late mode
  lateRaterId?: string; // Historical Rater ID for late mode
  lateSeniorRaterId?: string; // Historical Senior Rater ID for late mode
  isCustomStatus?: boolean; // Flag if status is custom
  parentRecordId?: string; // If this is a history entry, the ID of the parent record
  isHistoryEntry?: boolean; // Flag if this is a history entry
  updatedAt?: any; // Firestore timestamp or number
}

export interface Note {
  id: string;
  schemeId: string;
  userId: string;
  soldierName: string; // lowercase trimmed to carry over across rosters
  content: string;
  createdAt?: any; // timestamp or number
  updatedAt?: any; // timestamp or number
}

export interface OrgNode {
  record: ArmyRatingRecord;
  children: OrgNode[];
}

export const SENIOR_RATER_RANKS = ["MAJ", "LTC", "COL", "BG", "MG", "LTG", "GEN", "CPT", "1LT", "2LT", "CSM", "SGM", "1SG", "MSG", "SFC", "SSG", "CW5", "CW4", "CW3", "CW2", "WO1"];

const EXTENDED_RANK_PREFIXES = [...SENIOR_RATER_RANKS, "CIV", "SES", "DR", "MR", "MS", "MRS"];

export function isLooksLikeId(val: string): boolean {
  if (!val) return false;
  const s = val.trim();
  if (s === "-" || s === "") return true;
  // Common internal id prefixes
  if (/^(imported_|record_|rec_|proj_|alt_|note-|hist_|oic-|el-|gl-|sl-|sm-|m-)/i.test(s)) return true;
  // UUID pattern (8-4-4-4-12)
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) return true;
  // Long single token alphanumeric/hash without spaces or commas (Firestore doc ID, random hash, etc.)
  if (!s.includes(" ") && !s.includes(",") && s.length >= 12 && /^[a-zA-Z0-9_-]+$/.test(s)) return true;
  return false;
}

export function formatNameToLastFirstRank(nameStr: string, rankStr: string = ""): string {
  if (!nameStr) return "";
  let raw = nameStr.trim();
  if (!raw) return "";

  // If this string is clearly an internal ID that couldn't be resolved, don't format it as a name
  if (isLooksLikeId(raw)) {
    return "";
  }

  let extractedRank = rankStr ? rankStr.trim() : "";

  // 1. Extract rank in parentheses at the end if present, e.g. "Alger, Bonnie (CPT)" or "Bonnie Alger (CPT)"
  const parenMatch = raw.match(/^(.*?)\s*\(([^)]+)\)$/);
  if (parenMatch) {
    raw = parenMatch[1].trim();
    if (!extractedRank) {
      extractedRank = parenMatch[2].trim();
    }
  }

  // Strip explicitly passed rank if raw already begins with it
  if (extractedRank && raw.toUpperCase().startsWith(extractedRank.toUpperCase() + " ")) {
    raw = raw.substring(extractedRank.length + 1).trim();
  }

  // 2. Extract leading rank if present, e.g. "CPT Alger, Bonnie" or "CPT Bonnie Alger"
  const upperRaw = raw.toUpperCase();
  for (const rk of EXTENDED_RANK_PREFIXES) {
    if (upperRaw.startsWith(rk + " ")) {
      if (!extractedRank) {
        extractedRank = rk;
      }
      raw = raw.substring(rk.length + 1).trim();
      break;
    }
  }

  // 3. Format name into Last, First
  let formattedName = raw;
  if (raw.includes(",")) {
    const parts = raw.split(",");
    const last = parts[0].trim();
    const first = parts.slice(1).join(",").trim();
    formattedName = first ? `${last}, ${first}` : last;
  } else {
    const tokens = raw.split(/\s+/);
    if (tokens.length >= 2) {
      const last = tokens[tokens.length - 1];
      const first = tokens.slice(0, tokens.length - 1).join(" ");
      formattedName = `${last}, ${first}`;
    } else {
      formattedName = raw;
    }
  }

  // 4. Combine with rank without parentheses: e.g. "MAJ Morris, Patrick"
  if (extractedRank) {
    if (formattedName.startsWith(extractedRank + " ")) {
      return formattedName;
    }
    return `${extractedRank} ${formattedName}`;
  }
  return formattedName;
}
