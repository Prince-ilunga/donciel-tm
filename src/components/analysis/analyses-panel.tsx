"use client";

import React, { useMemo, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import { Camera, NotebookPen, Search, Trash2 } from "lucide-react";

// ═════════════════════════════════════════════════════════════
// Analyses sauvegardées : liste, recherche, ouverture, capture,
// suppression + dialogue « Enregistrer mon analyse ».
// ═════════════════════════════════════════════════════════════

export interface AnalysisItem {
  id: string;
  symbol: string;
  timeframe: string | null;
  direction: string | null;
  title: string | null;
  notes: string | null;
  data: unknown;
  snapshotUrl: string | null;
  createdAt: string;
}

interface AnalysesPanelProps {
  analyses: AnalysisItem[];
  currentSymbol: string | null;
  tr: (key: string) => string;
  language: "fr" | "en";
  onOpen: (analysis: AnalysisItem) => void;
  onRefresh: () => void;
}

function DirectionBadge({ direction, tr }: { direction: string | null; tr: (key: string) => string }) {
  if (!direction) return null;
  const cls =
    direction === "LONG"
      ? "bg-green-600/15 text-green-700 dark:text-green-400 border-green-600/30"
      : direction === "SHORT"
        ? "bg-red-600/15 text-red-700 dark:text-red-400 border-red-600/30"
        : "bg-muted text-muted-foreground border-border";
  const label =
    direction === "LONG"
      ? tr("analysisDirectionLong")
      : direction === "SHORT"
        ? tr("analysisDirectionShort")
        : tr("analysisDirectionNeutral");
  return (
    <Badge variant="outline" className={`text-[10px] ${cls}`}>
      {direction === "LONG" ? "▲ " : direction === "SHORT" ? "▼ " : ""}
      {label}
    </Badge>
  );
}

export function AnalysesPanel({ analyses, currentSymbol, tr, language, onOpen, onRefresh }: AnalysesPanelProps) {
  const [search, setSearch] = useState("");
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [viewing, setViewing] = useState<AnalysisItem | null>(null);

  const filtered = useMemo(() => {
    if (!search.trim()) return analyses;
    const q = search.trim().toLowerCase();
    return analyses.filter(
      (a) =>
        a.symbol.toLowerCase().includes(q) ||
        (a.title || "").toLowerCase().includes(q) ||
        (a.notes || "").toLowerCase().includes(q)
    );
  }, [analyses, search]);

  const handleDelete = async () => {
    if (!deleteId) return;
    try {
      const res = await fetch(`/api/broker/analyses/${deleteId}`, { method: "DELETE" });
      if (res.ok) {
        toast.success(tr("analysisDeleted"));
        onRefresh();
      } else {
        const data = await res.json();
        toast.error(data.error || tr("analysisSaveFailed"));
      }
    } catch {
      toast.error(tr("analysisSaveFailed"));
    } finally {
      setDeleteId(null);
    }
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
          <div className="flex-1 min-w-0 space-y-1">
            <CardTitle className="flex items-center gap-2 text-base">
              <NotebookPen className="h-4 w-4" />
              {tr("analysisMyAnalyses")}
              {analyses.length > 0 && (
                <Badge variant="secondary" className="text-[10px]">{analyses.length}</Badge>
              )}
            </CardTitle>
            {currentSymbol && (
              <CardDescription className="font-mono">{currentSymbol}</CardDescription>
            )}
          </div>
          <div className="relative sm:w-64 shrink-0">
            <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={tr("analysisSearchAnalyses")}
              className="pl-9 h-9"
            />
          </div>
        </div>
      </CardHeader>
      <CardContent className="pt-0">
        {analyses.length === 0 ? (
          <p className="text-sm text-muted-foreground py-6 text-center">{tr("analysisNoAnalysis")}</p>
        ) : filtered.length === 0 ? (
          <p className="text-sm text-muted-foreground py-6 text-center">{tr("analysisSearchAnalyses")}</p>
        ) : (
          <ScrollArea className="max-h-[380px]">
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-3 pr-2">
              {filtered.map((a) => (
                <div key={a.id} className="rounded-lg border bg-card overflow-hidden">
                  {a.snapshotUrl ? (
                    <button
                      className="block w-full text-left"
                      onClick={() => setViewing(a)}
                      title={tr("analysisFieldSnapshot")}
                    >
                      <img
                        src={a.snapshotUrl}
                        alt={`Capture ${a.symbol}`}
                        className="w-full h-32 object-cover object-top border-b bg-muted/30"
                      />
                    </button>
                  ) : null}
                  <div className="p-3 space-y-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-sm">{a.symbol}</span>
                      <DirectionBadge direction={a.direction} tr={tr} />
                      {a.timeframe && (
                        <Badge variant="outline" className="text-[10px] font-mono">{a.timeframe}</Badge>
                      )}
                      <span className="ml-auto text-[10px] text-muted-foreground">
                        {new Date(a.createdAt).toLocaleDateString(language === "fr" ? "fr-FR" : "en-GB")}
                      </span>
                    </div>
                    {a.title && (
                      <p className="text-sm font-medium line-clamp-1">{a.title}</p>
                    )}
                    {a.notes && (
                      <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                        {a.notes}
                      </p>
                    )}
                    <div className="flex items-center gap-1.5 pt-1">
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs"
                        onClick={() => onOpen(a)}
                      >
                        {tr("analysisOpen")}
                      </Button>
                      {a.snapshotUrl && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 text-xs"
                          onClick={() => setViewing(a)}
                        >
                          {tr("analysisFieldSnapshot")}
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 text-xs text-red-600 hover:text-red-700 ml-auto"
                        onClick={() => setDeleteId(a.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </ScrollArea>
        )}
      </CardContent>

      {/* Visionneuse de capture */}
      <Dialog open={!!viewing} onOpenChange={(open) => !open && setViewing(null)}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 flex-wrap">
              {viewing?.symbol}
              {viewing?.timeframe && (
                <Badge variant="outline" className="text-[10px] font-mono">{viewing.timeframe}</Badge>
              )}
              {viewing && <DirectionBadge direction={viewing.direction} tr={tr} />}
            </DialogTitle>
            {viewing?.title && <DialogDescription>{viewing.title}</DialogDescription>}
          </DialogHeader>
          {viewing?.snapshotUrl && (
            <img
              src={viewing.snapshotUrl}
              alt={`Capture ${viewing.symbol}`}
              className="w-full rounded-md border bg-muted/30"
            />
          )}
          {viewing?.notes && (
            <p className="text-sm text-muted-foreground whitespace-pre-wrap leading-relaxed">
              {viewing.notes}
            </p>
          )}
        </DialogContent>
      </Dialog>

      {/* Confirmation de suppression */}
      <AlertDialog open={!!deleteId} onOpenChange={(open) => !open && setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("analysisDeleteAnalysis")}</AlertDialogTitle>
            <AlertDialogDescription>{tr("analysisDeleteConfirm")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("brokerCancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-red-600 hover:bg-red-700">
              {tr("analysisDeleteAnalysis")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

// ─── Dialogue : enregistrer une analyse ─────────────────────────

interface SaveAnalysisDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  symbol: string;
  displayName: string;
  defaultTfLabel: string;
  snapshot: string | null;
  tr: (key: string) => string;
  onSaved: () => void;
}

export function SaveAnalysisDialog({
  open,
  onOpenChange,
  symbol,
  displayName,
  defaultTfLabel,
  snapshot,
  tr,
  onSaved,
}: SaveAnalysisDialogProps) {
  // Le composant est remonté par son parent à chaque ouverture (key) :
  // l'état initial frais est garanti sans useEffect.
  const [title, setTitle] = useState("");
  const [direction, setDirection] = useState<"LONG" | "SHORT" | "NEUTRAL">("NEUTRAL");
  const [timeframe, setTimeframe] = useState(defaultTfLabel);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await fetch("/api/broker/analyses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          symbol,
          timeframe: timeframe.trim() || null,
          direction,
          title: title.trim() || null,
          notes: notes.trim() || null,
          snapshotUrl: snapshot,
          data: { savedAt: new Date().toISOString(), tf: defaultTfLabel },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || tr("analysisSaveFailed"));
        return;
      }
      toast.success(`${tr("analysisSaved")} · ${displayName}`);
      onSaved();
      onOpenChange(false);
    } catch {
      toast.error(tr("analysisSaveFailed"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Camera className="h-4 w-4" />
            {tr("analysisSaveDialogTitle")}
          </DialogTitle>
          <DialogDescription>
            <span className="font-mono">{symbol}</span> — {tr("analysisSaveDialogDesc")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="analysis-title">{tr("analysisFieldTitle")}</Label>
            <Input
              id="analysis-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={tr("analysisFieldTitlePlaceholder")}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label>{tr("analysisFieldDirection")}</Label>
              <div className="grid grid-cols-3 gap-1.5">
                {(["LONG", "SHORT", "NEUTRAL"] as const).map((d) => {
                  const active = direction === d;
                  const cls =
                    d === "LONG"
                      ? active
                        ? "bg-green-600 text-white border-green-600"
                        : "border-green-600/40 text-green-700 dark:text-green-400 hover:bg-green-600/10"
                      : d === "SHORT"
                        ? active
                          ? "bg-red-600 text-white border-red-600"
                          : "border-red-600/40 text-red-700 dark:text-red-400 hover:bg-red-600/10"
                        : active
                          ? "bg-primary text-primary-foreground"
                          : "";
                  return (
                    <Button
                      key={d}
                      type="button"
                      variant="outline"
                      size="sm"
                      className={`h-8 text-[11px] px-1 ${cls}`}
                      onClick={() => setDirection(d)}
                    >
                      {d === "LONG"
                        ? tr("analysisDirectionLong")
                        : d === "SHORT"
                          ? tr("analysisDirectionShort")
                          : tr("analysisDirectionNeutral")}
                    </Button>
                  );
                })}
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="analysis-tf">{tr("analysisFieldTimeframe")}</Label>
              <Input
                id="analysis-tf"
                value={timeframe}
                onChange={(e) => setTimeframe(e.target.value)}
                className="font-mono"
                placeholder="H1"
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="analysis-notes">{tr("analysisFieldNotes")}</Label>
            <Textarea
              id="analysis-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={tr("analysisFieldNotesPlaceholder")}
              rows={4}
            />
          </div>

          <div className="space-y-2">
            <Label>{tr("analysisFieldSnapshot")}</Label>
            {snapshot ? (
              <img
                src={snapshot}
                alt={tr("analysisFieldSnapshot")}
                className="w-full rounded-md border bg-muted/30"
              />
            ) : (
              <p className="text-xs text-muted-foreground leading-relaxed">
                {tr("analysisSnapshotNone")}
              </p>
            )}
            <p className="text-[10px] text-muted-foreground">{tr("analysisSnapshotHint")}</p>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {tr("brokerCancel")}
          </Button>
          <Button onClick={handleSave} disabled={saving}>
            {saving ? tr("brokerLoading") : tr("brokerSave")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
