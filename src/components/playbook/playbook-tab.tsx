"use client";

import { PlanEditor } from "./plan-editor";

// ─── Playbook Tab (in-app Plan editor) ──────────────────────
// Fully self-contained plan editor — rich text blocks (Notion-like),
// image upload, TradingView charts. No external dependency.
// docKey : "plan" (onglet Plan) ou "process" (onglet Process) — même
// éditeur, documents séparés.
export function PlaybookTab({ docKey = "plan" }: { docKey?: "plan" | "process" } = {}) {
  return <PlanEditor docKey={docKey} />;
}
