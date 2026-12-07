/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ArmyRatingRecord, RatingRole, formatNameToLastFirstRank } from "../types";
import { add90Days } from "./dateUtils";

export interface NcoerReportExportItem {
  record: ArmyRatingRecord;
  thru: string;
  isLate: boolean;
}

export interface NcoerReportImageOptions {
  reportItems: NcoerReportExportItem[];
  records: ArmyRatingRecord[];
  allRecords?: ArmyRatingRecord[];
  activeSchemeName: string;
  getEffectiveStatus: (record: ArmyRatingRecord) => {
    status: string;
    isCustom: boolean;
  };
}

function parseLocalDate(dateStr: string): Date {
  const trimmed = dateStr.trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? new Date(trimmed + "T00:00:00")
    : new Date(trimmed);
}

function formatNiceDate(dateStr: string | undefined): string {
  if (!dateStr) return "N/A";
  try {
    const d = parseLocalDate(dateStr);
    if (isNaN(d.getTime())) return dateStr || "N/A";
    return d.toLocaleDateString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  } catch {
    return dateStr || "N/A";
  }
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const rawLines = (text || "").split("\n");
  const lines: string[] = [];

  for (const rawLine of rawLines) {
    const words = rawLine.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push("");
      continue;
    }

    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const candidate = `${current} ${words[i]}`;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
  }

  return lines.length > 0 ? lines : ["—"];
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function getStatusColors(
  status: string,
  isCustom: boolean
): { bg: string; text: string } {
  if (!status || isCustom) {
    return { bg: "#F1F5F9", text: "#475569" };
  }
  switch (status) {
    case "Not Submitted to HR":
      return { bg: "#E11D48", text: "#FFFFFF" };
    case "Submitted to HR":
    case "Reviewing - HR":
    case "Reviewing - CSM":
    case "Reviewing - BN":
    case "Reviewing - BDE":
      return { bg: "#2563EB", text: "#FFFFFF" };
    case "Returned for Edits":
    case "Out for Signatures":
      return { bg: "#D97706", text: "#FFFFFF" };
    case "Submitted to HQDA":
      return { bg: "#059669", text: "#FFFFFF" };
    case "Late":
      return { bg: "#BE123C", text: "#FFFFFF" };
    default:
      return { bg: "#F1F5F9", text: "#475569" };
  }
}

export function exportNcoerReportToImage({
  reportItems,
  records,
  allRecords,
  activeSchemeName,
  getEffectiveStatus,
}: NcoerReportImageOptions): void {
  const now = new Date();
  now.setHours(0, 0, 0, 0);

  const width = 1400;
  const padX = 36;
  const contentW = width - padX * 2;
  const scale = 2;

  const lookupPool = allRecords && allRecords.length > 0 ? allRecords : records;

  const findCurrentRec = (rec: ArmyRatingRecord): ArmyRatingRecord => {
    const found = lookupPool.find(
      (x) => x.id === rec.id && (x.version || "current") === "current"
    );
    return found || rec;
  };

  const helperGetName = (id: string): string => {
    if (!id || id === "-") return "—";
    const rec = lookupPool.find((x) => x.id === id) || records.find((x) => x.id === id);
    return rec ? formatNameToLastFirstRank(rec.name, rec.rank) : formatNameToLastFirstRank(id);
  };

  const getDaysRemainingInfo = (
    thruStr: string | undefined
  ): { text: string; color: string } => {
    if (!thruStr) return { text: "N/A", color: "#64748B" };
    try {
      const thruDate = parseLocalDate(thruStr);
      if (isNaN(thruDate.getTime())) return { text: "N/A", color: "#64748B" };
      thruDate.setHours(0, 0, 0, 0);
      const diffTime = thruDate.getTime() - now.getTime();
      const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
      if (diffDays < 0) {
        return { text: `${Math.abs(diffDays)}d OVERDUE`, color: "#E11D48" };
      }
      if (diffDays === 0) {
        return { text: "DUE TODAY", color: "#D97706" };
      }
      return { text: `${diffDays}d REMAINING`, color: "#D97706" };
    } catch {
      return { text: "N/A", color: "#64748B" };
    }
  };

  let totalPastDue = 0;
  let totalComingDue = 0;
  reportItems.forEach((item) => {
    if (item.thru) {
      const thruDate = parseLocalDate(item.thru);
      if (!isNaN(thruDate.getTime())) {
        thruDate.setHours(0, 0, 0, 0);
        const diffTime = thruDate.getTime() - now.getTime();
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        if (diffDays < 0) totalPastDue++;
        else totalComingDue++;
      }
    }
  });

  // Column definitions (total = 1328px)
  const cols = [
    { label: "SOLDIER (RANK / NAME)", x: padX, w: 215 },
    { label: "ELEMENT", x: padX + 215, w: 105 },
    { label: "DUTY TITLE & MOSC", x: padX + 320, w: 190 },
    { label: "THRU DATE (DAYS)", x: padX + 510, w: 145 },
    { label: "RATER", x: padX + 655, w: 175 },
    { label: "SENIOR RATER", x: padX + 830, w: 175 },
    { label: "NCOER STATUS", x: padX + 1005, w: 195 },
    { label: "DUE TO HQDA", x: padX + 1200, w: 128 },
  ];

  // Measurement canvas for accurate row heights before allocating final canvas
  const measureCanvas = document.createElement("canvas");
  const mCtx = measureCanvas.getContext("2d");
  if (!mCtx) return;

  interface PreparedRow {
    soldierLines: string[];
    elementLines: string[];
    roleLines: string[];
    thruFormatted: string;
    daysInfo: { text: string; color: string };
    raterLines: string[];
    srLines: string[];
    statusToDraw: string;
    isCustom: boolean;
    hqdaFormatted: string;
    rowHeight: number;
  }

  const lineHeight = 16;
  const preparedRows: PreparedRow[] = reportItems.map((item) => {
    const r = item.record;
    const currentRec = findCurrentRec(r);
    const thruToUse = item.thru;
    const daysInfo = getDaysRemainingInfo(thruToUse);
    const ncoerInfo = getEffectiveStatus(r);

    let statusToDraw = ncoerInfo.status;
    if (item.isLate) {
      statusToDraw =
        currentRec.ncoerStatus && currentRec.ncoerStatus !== "-"
          ? currentRec.ncoerStatus
          : "Not Submitted to HR";
    }

    const isActuallyLate =
      item.isLate || currentRec.ncoerStatus === "Late" || !!currentRec.priorThru;
    const raterToUse =
      isActuallyLate && currentRec.lateRaterId ? currentRec.lateRaterId : r.raterId;
    const srToUse =
      isActuallyLate && currentRec.lateSeniorRaterId
        ? currentRec.lateSeniorRaterId
        : r.seniorRaterId;

    const soldierStr = `${r.rank} ${r.name}`;
    const roleStr =
      r.role === RatingRole.KEY_LEADER && r.keyLeaderTitle
        ? `${r.role}\n(${r.keyLeaderTitle})`
        : r.role;
    const moscAndRole = `${roleStr}\n[MOSC: ${r.dutyMosc || "—"}]`;

    mCtx.font = "bold 13px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
    const soldierLines = wrapText(mCtx, soldierStr, cols[0].w - 18);

    mCtx.font = "12px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
    const elementLines = wrapText(mCtx, r.element || "—", cols[1].w - 14);
    const roleLines = wrapText(mCtx, moscAndRole, cols[2].w - 16);
    const raterLines = wrapText(mCtx, helperGetName(raterToUse), cols[4].w - 16);
    const srLines = wrapText(mCtx, helperGetName(srToUse), cols[5].w - 16);

    const hqdaDueStr = isActuallyLate
      ? currentRec.priorDueHqda || add90Days(thruToUse)
      : r.dueHqda || add90Days(r.thru);

    const maxLines = Math.max(
      soldierLines.length,
      elementLines.length,
      roleLines.length,
      raterLines.length,
      srLines.length,
      2
    );

    const rowHeight = Math.max(48, maxLines * lineHeight + 18);

    return {
      soldierLines,
      elementLines,
      roleLines,
      thruFormatted: formatNiceDate(thruToUse),
      daysInfo,
      raterLines,
      srLines,
      statusToDraw,
      isCustom: ncoerInfo.isCustom,
      hqdaFormatted: formatNiceDate(hqdaDueStr),
      rowHeight,
    };
  });

  const headerH = 88;
  const goldBarH = 5;
  const summaryTop = headerH + goldBarH + 18;
  const summaryH = 66;
  const tableHeaderTop = summaryTop + summaryH + 18;
  const tableHeaderH = 38;
  const bodyTop = tableHeaderTop + tableHeaderH;
  const bodyH =
    preparedRows.length > 0
      ? preparedRows.reduce((sum, row) => sum + row.rowHeight, 0)
      : 110;
  const footerH = 48;
  const totalHeight = bodyTop + bodyH + footerH;

  const canvas = document.createElement("canvas");
  canvas.width = width * scale;
  canvas.height = totalHeight * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.scale(scale, scale);

  // Page background
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, width, totalHeight);

  // Top dark slate banner
  ctx.fillStyle = "#1E293B";
  ctx.fillRect(0, 0, width, headerH);

  // Gold accent line
  ctx.fillStyle = "#F59E0B";
  ctx.fillRect(0, headerH, width, goldBarH);

  // Header Title
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "bold 20px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(
    `NCOER STATUS MONITORING REPORT - ${(activeSchemeName || "ACTIVE RATING SCHEME").toUpperCase()}`,
    padX,
    headerH / 2
  );

  // As-Of Date
  const todayStr = new Date().toLocaleDateString("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });
  ctx.fillStyle = "#FBBF24";
  ctx.font = "bold 14px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  ctx.textAlign = "right";
  ctx.fillText(`AS OF: ${todayStr.toUpperCase()}`, width - padX, headerH / 2);

  // Summary strip
  ctx.fillStyle = "#F8FAFC";
  ctx.strokeStyle = "#E2E8F0";
  ctx.lineWidth = 1.5;
  drawRoundedRect(ctx, padX, summaryTop, contentW, summaryH, 8);
  ctx.fill();
  ctx.stroke();

  const card1W = Math.round(contentW * 0.36);
  const card2W = Math.round(contentW * 0.32);

  // Vertical dividers in summary box
  ctx.beginPath();
  ctx.moveTo(padX + card1W, summaryTop);
  ctx.lineTo(padX + card1W, summaryTop + summaryH);
  ctx.moveTo(padX + card1W + card2W, summaryTop);
  ctx.lineTo(padX + card1W + card2W, summaryTop + summaryH);
  ctx.stroke();

  ctx.textAlign = "left";
  ctx.textBaseline = "top";

  if (preparedRows.length === 0) {
    ctx.fillStyle = "#64748B";
    ctx.font = "bold 11px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
    ctx.fillText("REPORT COVERAGE", padX + 18, summaryTop + 13);
    ctx.fillStyle = "#94A3B8";
    ctx.font = "bold 16px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
    ctx.fillText("No matching NCOER items found", padX + 18, summaryTop + 32);
  } else {
    // Card 1
    ctx.fillStyle = "#64748B";
    ctx.font = "bold 11px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
    ctx.fillText("REPORT FOCUS", padX + 18, summaryTop + 13);
    ctx.fillStyle = "#1E293B";
    ctx.font = "bold 15px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
    ctx.fillText("NCOERs Due within 60 Days / Overdue", padX + 18, summaryTop + 33);

    // Card 2
    ctx.fillStyle = "#64748B";
    ctx.font = "bold 11px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
    ctx.fillText("CRITICAL OVERDUE", padX + card1W + 18, summaryTop + 13);
    ctx.fillStyle = "#E11D48";
    ctx.font = "bold 17px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
    ctx.fillText(`${totalPastDue} Soldiers Overdue`, padX + card1W + 18, summaryTop + 32);

    // Card 3
    ctx.fillStyle = "#64748B";
    ctx.font = "bold 11px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
    ctx.fillText("UPCOMING ACTION (60 DAYS)", padX + card1W + card2W + 18, summaryTop + 13);
    ctx.fillStyle = "#D97706";
    ctx.font = "bold 17px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
    ctx.fillText(
      `${totalComingDue} Soldiers Upcoming`,
      padX + card1W + card2W + 18,
      summaryTop + 32
    );
  }

  // Table header bar
  ctx.fillStyle = "#334155";
  ctx.fillRect(padX, tableHeaderTop, contentW, tableHeaderH);

  ctx.fillStyle = "#FFFFFF";
  ctx.font = "bold 11.5px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  ctx.textBaseline = "middle";
  cols.forEach((col, i) => {
    if (i === 6) {
      ctx.textAlign = "center";
      ctx.fillText(col.label, col.x + col.w / 2, tableHeaderTop + tableHeaderH / 2);
    } else if (i === 7) {
      ctx.textAlign = "right";
      ctx.fillText(col.label, col.x + col.w - 12, tableHeaderTop + tableHeaderH / 2);
    } else {
      ctx.textAlign = "left";
      ctx.fillText(col.label, col.x + 10, tableHeaderTop + tableHeaderH / 2);
    }
  });

  // Table body
  if (preparedRows.length === 0) {
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(padX, bodyTop, contentW, bodyH);
    ctx.strokeStyle = "#E2E8F0";
    ctx.lineWidth = 1;
    ctx.strokeRect(padX, tableHeaderTop, contentW, tableHeaderH + bodyH);

    ctx.fillStyle = "#64748B";
    ctx.font = "14px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(
      "All NCOER schedules are currently up-to-date. No records are past due or within 60 days of their thru date.",
      width / 2,
      bodyTop + bodyH / 2
    );
  } else {
    let y = bodyTop;
    preparedRows.forEach((row, idx) => {
      // Zebra background
      ctx.fillStyle = idx % 2 === 1 ? "#F8FAFC" : "#FFFFFF";
      ctx.fillRect(padX, y, contentW, row.rowHeight);

      // Row divider
      ctx.strokeStyle = "#E2E8F0";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padX, y + row.rowHeight);
      ctx.lineTo(padX + contentW, y + row.rowHeight);
      ctx.stroke();

      ctx.textBaseline = "top";
      ctx.textAlign = "left";
      const textTopY = y + 10;

      // Col 0: Soldier
      ctx.fillStyle = "#1E293B";
      ctx.font = "bold 13px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
      row.soldierLines.forEach((line, lIdx) => {
        ctx.fillText(line, cols[0].x + 10, textTopY + lIdx * lineHeight);
      });

      // Col 1: Element
      ctx.fillStyle = "#475569";
      ctx.font = "12px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
      row.elementLines.forEach((line, lIdx) => {
        ctx.fillText(line, cols[1].x + 10, textTopY + lIdx * lineHeight);
      });

      // Col 2: Duty Title & MOSC
      row.roleLines.forEach((line, lIdx) => {
        if (line.startsWith("[MOSC:")) {
          ctx.fillStyle = "#0E7490";
          ctx.font = "bold 11.5px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
        } else {
          ctx.fillStyle = "#475569";
          ctx.font = "12px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
        }
        ctx.fillText(line, cols[2].x + 10, textTopY + lIdx * lineHeight);
      });

      // Col 3: Thru Date + Days
      ctx.fillStyle = "#1E293B";
      ctx.font = "bold 12.5px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
      ctx.fillText(row.thruFormatted, cols[3].x + 10, textTopY);
      ctx.fillStyle = row.daysInfo.color;
      ctx.font = "bold 11px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
      ctx.fillText(row.daysInfo.text, cols[3].x + 10, textTopY + lineHeight + 2);

      // Col 4: Rater
      ctx.fillStyle = "#334155";
      ctx.font = "12px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
      row.raterLines.forEach((line, lIdx) => {
        ctx.fillText(line, cols[4].x + 10, textTopY + lIdx * lineHeight);
      });

      // Col 5: Senior Rater
      row.srLines.forEach((line, lIdx) => {
        ctx.fillText(line, cols[5].x + 10, textTopY + lIdx * lineHeight);
      });

      // Col 6: Status Pill
      const pillColors = getStatusColors(row.statusToDraw, row.isCustom);
      const pillW = 166;
      const pillH = 26;
      const pillX = cols[6].x + (cols[6].w - pillW) / 2;
      const pillY = y + (row.rowHeight - pillH) / 2;

      ctx.fillStyle = pillColors.bg;
      drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 5);
      ctx.fill();

      ctx.fillStyle = pillColors.text;
      ctx.font = "bold 11px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(row.statusToDraw || "—", pillX + pillW / 2, pillY + pillH / 2, pillW - 12);

      // Col 7: Due to HQDA
      ctx.fillStyle = "#475569";
      ctx.font = "bold 12px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
      ctx.textAlign = "right";
      ctx.textBaseline = "top";
      ctx.fillText(row.hqdaFormatted, cols[7].x + cols[7].w - 12, textTopY);

      y += row.rowHeight;
    });

    // Outer table border
    ctx.strokeStyle = "#CBD5E1";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(padX, tableHeaderTop, contentW, tableHeaderH + bodyH);
  }

  // Footer
  const footerY = totalHeight - footerH;
  ctx.strokeStyle = "#E2E8F0";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padX, footerY + 14);
  ctx.lineTo(width - padX, footerY + 14);
  ctx.stroke();

  ctx.fillStyle = "#64748B";
  ctx.font = "11px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(
    `Active Rating Scheme: ${activeSchemeName || "Active Roster"} • Total Listed: ${preparedRows.length}`,
    padX,
    footerY + 31
  );

  ctx.textAlign = "right";
  ctx.fillText(
    `Generated ${new Date().toLocaleDateString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
    })}`,
    width - padX,
    footerY + 31
  );

  const sanitizedRoster = (activeSchemeName || "Active_Roster")
    .replace(/[^a-zA-Z0-9-_ ]/g, "")
    .trim()
    .replace(/\s+/g, "_");
  const filename = `NCOER_Due_Report_${sanitizedRoster}_${new Date().toISOString().split("T")[0]}.png`;

  const triggerDownload = (href: string, revokeAfter = false) => {
    const link = document.createElement("a");
    link.href = href;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    if (revokeAfter) {
      setTimeout(() => URL.revokeObjectURL(href), 1000);
    }
  };

  if (canvas.toBlob) {
    canvas.toBlob((blob) => {
      if (blob) {
        triggerDownload(URL.createObjectURL(blob), true);
      } else {
        triggerDownload(canvas.toDataURL("image/png"));
      }
    }, "image/png");
  } else {
    triggerDownload(canvas.toDataURL("image/png"));
  }
}
