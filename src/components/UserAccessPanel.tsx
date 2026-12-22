"use client";

import { Archive, ArrowLeft, LockKeyhole, RotateCcw } from "lucide-react";
import { colors, radius } from "@/app/design";

type ArchiveProps = {
  archived: boolean;
  count: number;
  disabled: boolean;
  onSwitch: () => void;
};

export function UserArchiveButton({ archived, count, disabled, onSwitch }: ArchiveProps) {
  const Icon = archived ? ArrowLeft : Archive;
  return (
    <button type="button" disabled={disabled} onClick={onSwitch}
      style={{ display: "inline-flex", alignItems: "center", gap: 9, padding: "10px 14px",
        border: "1px solid " + colors.border, background: colors.white, color: colors.navy,
        borderRadius: radius.button, fontWeight: 750, cursor: disabled ? "wait" : "pointer" }}>
      <Icon aria-hidden size={17} />
      {archived ? "Wróć do aktywnych" : "Nieaktywni"}
      {!archived && <span style={{ borderRadius: 20, padding: "2px 8px", fontSize: 13,
        background: colors.inputBackground, fontVariantNumeric: "tabular-nums" }}>{count}</span>}
    </button>
  );
}

export function UserAccessButton({ restore, disabled, onClick }: {
  restore: boolean; disabled: boolean; onClick: () => void;
}) {
  const Icon = restore ? RotateCcw : LockKeyhole;
  return (
    <button type="button" disabled={disabled} onClick={onClick}
      style={{ display: "inline-flex", justifyContent: "center", alignItems: "center", gap: 6,
        padding: "8px 12px", borderRadius: radius.button, fontWeight: 750, gridColumn: "1 / -1",
        cursor: disabled ? "default" : "pointer", opacity: disabled ? .6 : 1,
        background: restore ? "#eef9f4" : "#fff5f5", color: restore ? "#136241" : colors.danger,
        border: "1px solid " + (restore ? "#b8e3cf" : "#f4caca") }}>
      <Icon aria-hidden size={15} />
      {restore ? "Przywróć" : "Zablokuj"}
    </button>
  );
}
