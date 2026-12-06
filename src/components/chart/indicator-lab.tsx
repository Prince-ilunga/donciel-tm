"use client";

// ═════════════════════════════════════════════════════════════
// DONCIEL INDICATOR LAB — création d'indicateurs personnalisés.
// - Éditeur de code (numéros de ligne, aide SDK intégrée).
// - Exécution dans le sandbox Web Worker (sdk.ts) sur les données
//   réellement chargées de la charte → aperçu instantané.
// - CRUD persistant (Neon via /api/chart/indicators) + export/import
//   JSON + historique local des versions (localStorage, 10 max).
// ═════════════════════════════════════════════════════════════

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Save, Play, Trash2, Download, Upload, BookOpen, ChevronLeft, RotateCcw,
  Loader2, CheckCircle2, XCircle, FlaskConical, FilePlus2,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { useAppStore } from '@/stores/app-store';
import { useChartStore, type CustomIndicatorItem } from '@/stores/chart-store';
import { runCustomIndicator, SAMPLE_INDICATOR_CODE } from '@/lib/chart/sdk';
import { fetchCandlesViaWs, getDerivWs } from '@/lib/chart/derivWs';

interface IndicatorLabProps {
  open: boolean;
  onClose: () => void;
}

const HISTORY_KEY = 'donciel-lab-history';

interface HistoryEntry {
  name: string;
  code: string;
  savedAt: number;
}

function loadHistory(): HistoryEntry[] {
  try {
    return JSON.parse(localStorage.getItem(HISTORY_KEY) ?? '[]') as HistoryEntry[];
  } catch { return []; }
}

function pushHistory(entry: HistoryEntry) {
  try {
    const list = loadHistory().filter((h) => h.name !== entry.name);
    list.unshift(entry);
    localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, 10)));
  } catch { /* localStorage indisponible */ }
}

export function IndicatorLab({ open, onClose }: IndicatorLabProps) {
  const language = useAppStore((s) => s.language);
  const lang = language === 'en' ? 'en' : 'fr';
  const store = useChartStore();
  const [name, setName] = useState('MON INDICATEUR');
  const [code, setCode] = useState(SAMPLE_INDICATOR_CODE);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const history = loadHistory();
  const fileRef = useRef<HTMLInputElement | null>(null);

  // Charge la liste des indicateurs persistés à l'ouverture.
  useEffect(() => {
    if (!open) return;
    fetch('/api/chart/indicators')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('HTTP'))))
      .then((data) => {
        const list: CustomIndicatorItem[] = (data.indicators ?? []).map(
          (i: { id: string; name: string; code: string; version: number; updatedAt: string }) => ({
            id: i.id, name: i.name, code: i.code, version: i.version, updatedAt: i.updatedAt,
          })
        );
        store.setCustomIndicators(list);
      })
      .catch(() => {});
  }, [open]);

  const lineCount = code.split('\n').length;

  const runTest = useCallback(async () => {
    setRunning(true);
    setResult(null);
    try {
      // Utilise les bougies réellement chargées (le store n'expose pas le
      // tableau — source légère de 300 bougies : WS navigateur partagé,
      // repli sur la route serveur historique si le WS est indisponible).
      const { symbol, timeframe } = store;
      const tf = { 60: 60, 180: 180, 300: 300, 900: 900, 1800: 1800, 3600: 3600, 7200: 7200, 14400: 14400, 86400: 86400 }[timeframe as number];
      const granularity = tf ?? 3600;
      let candles: Array<{ time: number; open: number; high: number; low: number; close: number; volume?: number }> = [];
      let viaWs = true;
      try {
        const ws = getDerivWs();
        await ws.connect(5000);
        candles = await fetchCandlesViaWs(symbol, granularity, 300);
      } catch {
        viaWs = false;
      }
      if (!viaWs) {
        const res = await fetch(`/api/broker/candles?symbol=${encodeURIComponent(symbol)}&granularity=${granularity}&count=300`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Données indisponibles');
        candles = (data.candles ?? []).map(
          (c: { time: number; open: number; high: number; low: number; close: number; volume?: number }) => c
        );
      }
      const outcome = await runCustomIndicator(code, candles, {});
      if (outcome.ok) {
        setResult({
          ok: true,
          message: `${lang === 'fr' ? 'Succès' : 'Success'} — ${outcome.plots.length} série(s), ${outcome.signals.length} signal(aux). ${lang === 'fr' ? 'Ajoutez-le depuis « Indicateurs » dans la toolbar.' : 'Add it from "Indicators" in the toolbar.'}`,
        });
      } else {
        setResult({ ok: false, message: outcome.error });
      }
    } catch (e) {
      setResult({ ok: false, message: e instanceof Error ? e.message : 'Erreur' });
    } finally {
      setRunning(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, store.symbol, store.timeframe, lang]);

  const save = async () => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      toast.error(lang === 'fr' ? 'Nom requis' : 'Name required');
      return;
    }
    setSaving(true);
    try {
      const method = editingId ? 'PUT' : 'POST';
      const url = editingId ? `/api/chart/indicators/${editingId}` : '/api/chart/indicators';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editingId ? { code } : { name: trimmedName, code }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erreur');
      pushHistory({ name: trimmedName, code, savedAt: Date.now() });
      toast.success(lang === 'fr' ? 'Indicateur enregistré' : 'Indicator saved');
      // Rafraîchit la liste
      const list = await fetch('/api/chart/indicators').then((r) => r.json());
      store.setCustomIndicators(
        (list.indicators ?? []).map((i: { id: string; name: string; code: string; version: number; updatedAt: string }) => ({
          id: i.id, name: i.name, code: i.code, version: i.version, updatedAt: i.updatedAt,
        }))
      );
      if (editingId) {
        const me = (list.indicators ?? []).find((i: { id: string }) => i.id === editingId);
        if (me) setName(me.name);
      } else {
        setEditingId(data.indicator?.id ?? null);
        if (data.indicator) setName(data.indicator.name);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erreur');
    } finally {
      setSaving(false);
    }
  };

  const loadOne = (item: CustomIndicatorItem) => {
    setEditingId(item.id);
    setName(item.name);
    setCode(item.code);
    setResult(null);
  };

  const removeOne = async (item: CustomIndicatorItem) => {
    if (!window.confirm(lang === 'fr' ? `Supprimer « ${item.name} » ?` : `Delete "${item.name}"?`)) return;
    try {
      const res = await fetch(`/api/chart/indicators/${item.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Erreur');
      store.setCustomIndicators(store.customIndicators.filter((c) => c.id !== item.id));
      if (editingId === item.id) {
        setEditingId(null);
        setCode(SAMPLE_INDICATOR_CODE);
        setName('MON INDICATEUR');
      }
      toast.success(lang === 'fr' ? 'Supprimé' : 'Deleted');
    } catch {
      toast.error(lang === 'fr' ? 'Suppression impossible' : 'Delete failed');
    }
  };

  const exportOne = (item: CustomIndicatorItem) => {
    const blob = new Blob([JSON.stringify({ version: 1, product: 'DONCIEL INDICATOR LAB', indicator: { name: item.name, code: item.code } }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `donciel-indicator-${item.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const importFile = async (file: File) => {
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      const ind = data?.indicator;
      if (!ind?.name || typeof ind.code !== 'string') throw new Error(lang === 'fr' ? 'Format invalide' : 'Invalid format');
      setEditingId(null);
      setName(String(ind.name).slice(0, 60));
      setCode(ind.code);
      toast.success(lang === 'fr' ? 'Importé — vérifiez puis enregistrez' : 'Imported — review then save');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Import impossible');
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => (!v ? onClose() : null)}>
      <DialogContent className="max-w-4xl w-[calc(100vw-2rem)] md:w-[900px] h-[85vh] flex flex-col p-0 gap-0">
        <DialogHeader className="px-4 py-3 border-b border-border shrink-0">
          <DialogTitle className="flex items-center gap-2 text-base">
            <FlaskConical className="w-4 h-4 text-violet-400" />
            DONCIEL INDICATOR LAB
            {editingId && <Badge variant="secondary" className="text-[10px]">{lang === 'fr' ? 'édition' : 'editing'}</Badge>}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {lang === 'fr'
              ? 'Créez vos indicateurs avec l\'API SDK. Exécution isolée (Web Worker, sans réseau, timeout 3 s).'
              : 'Create indicators with the SDK API. Isolated execution (Web Worker, no network, 3 s timeout).'}
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 min-h-0 flex flex-col md:flex-row">
          {/* Éditeur */}
          <div className="flex-1 min-w-0 flex flex-col border-b md:border-b-0 md:border-r border-border">
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 border-b border-border/60">
              <Input
                className="h-7 text-xs font-mono w-44"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={lang === 'fr' ? 'Nom de l\'indicateur' : 'Indicator name'}
              />
              <Button size="sm" className="h-7 text-xs" onClick={save} disabled={saving}>
                {saving ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Save className="w-3 h-3 mr-1" />}
                {lang === 'fr' ? 'Enregistrer' : 'Save'}
              </Button>
              <Button size="sm" variant="outline" className="h-7 text-xs" onClick={runTest} disabled={running}>
                {running ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Play className="w-3 h-3 mr-1" />}
                {lang === 'fr' ? 'Tester' : 'Test'}
              </Button>
              <div className="flex-1" />
              <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => { setShowHistory(!showHistory); }} title={lang === 'fr' ? 'Historique des versions' : 'Version history'}>
                <RotateCcw className="w-3.5 h-3.5" />
              </Button>
              <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => fileRef.current?.click()} title={lang === 'fr' ? 'Importer' : 'Import'}>
                <Upload className="w-3.5 h-3.5" />
              </Button>
              <input
                ref={fileRef}
                type="file"
                accept="application/json"
                className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) void importFile(f); e.target.value = ''; }}
              />
              <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => { setEditingId(null); setCode(SAMPLE_INDICATOR_CODE); setName('MON INDICATEUR'); }} title={lang === 'fr' ? 'Nouveau' : 'New'}>
                <FilePlus2 className="w-3.5 h-3.5" />
              </Button>
            </div>

            {showHistory && (
              <div className="border-b border-border/60 bg-muted/30 max-h-32 overflow-y-auto">
                {history.length === 0 && <p className="text-[10px] text-muted-foreground p-2">{lang === 'fr' ? 'Aucun historique local.' : 'No local history.'}</p>}
                {history.map((h) => (
                  <button
                    key={h.savedAt}
                    onClick={() => { setCode(h.code); setName(h.name); }}
                    className="flex items-center justify-between w-full px-2.5 py-1.5 text-xs hover:bg-accent/60 text-left"
                  >
                    <span className="truncate">{h.name}</span>
                    <span className="text-[10px] text-muted-foreground shrink-0 ml-2">{new Date(h.savedAt).toLocaleString()}</span>
                  </button>
                ))}
              </div>
            )}

            <div className="flex-1 min-h-0 flex overflow-hidden">
              <div className="select-none text-right py-2 px-2 text-xs font-mono text-muted-foreground/50 bg-muted/30 border-r border-border/60 overflow-hidden">
                {Array.from({ length: lineCount }, (_, i) => (
                  <div key={i} className="leading-[1.5]">{i + 1}</div>
                ))}
              </div>
              <textarea
                value={code}
                onChange={(e) => setCode(e.target.value)}
                spellCheck={false}
                className="flex-1 resize-none p-2 text-xs font-mono leading-[1.5] bg-transparent outline-none text-foreground"
                style={{ whiteSpace: 'pre', overflowX: 'auto' }}
              />
            </div>

            <div className="border-t border-border/60 px-2.5 py-1.5 flex items-center gap-2 shrink-0 min-h-9">
              {result && (
                <div className={`flex items-center gap-1.5 text-xs ${result.ok ? 'text-green-500' : 'text-red-500'}`}>
                  {result.ok ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> : <XCircle className="w-3.5 h-3.5 shrink-0" />}
                  <span className="truncate">{result.message}</span>
                </div>
              )}
              {!result && (
                <span className="text-[10px] text-muted-foreground truncate">
                  {lang === 'fr'
                    ? `${lineCount} lignes · bougies chargées : celles du TF courant (300 max pour le test)`
                    : `${lineCount} lines · test candles: current TF (max 300)`}
                </span>
              )}
            </div>
          </div>

          {/* Aide SDK + liste */}
          <div className="w-full md:w-72 shrink-0 flex flex-col min-h-0">
            <ScrollArea className="flex-1">
              <div className="p-3 space-y-3 text-xs">
                <div className="rounded-md border border-border p-2.5">
                  <p className="font-semibold flex items-center gap-1.5 mb-1.5">
                    <BookOpen className="w-3.5 h-3.5" /> SDK
                  </p>
                  <pre className="text-[10px] font-mono whitespace-pre-wrap text-muted-foreground leading-relaxed">{`indicator({ name, overlay })
plot(data, { title, color, type, base, lineWidth })
signal(boolArray, { text, direction })

open, high, low, close, volume, time
SMA(v, n) · EMA(v, n) · WMA(v, n)
RSI(v, n) · MACD(v, f, s, sig) · ATR(c, n)
Highest(v, n) · Lowest(v, n) · Stdev(v, n)
Crossover(a, b) · Crossunder(a, b)
params: {} // entrées personnalisées`}</pre>
                </div>

                <div className="rounded-md border border-border p-2.5">
                  <p className="font-semibold mb-1.5">{lang === 'fr' ? 'Mes indicateurs' : 'My indicators'}</p>
                  {store.customIndicators.length === 0 && (
                    <p className="text-[10px] text-muted-foreground">{lang === 'fr' ? 'Aucun indicateur enregistré.' : 'No saved indicator.'}</p>
                  )}
                  <div className="space-y-1">
                    {store.customIndicators.map((item) => (
                      <div key={item.id} className="flex items-center gap-1.5 py-1 border-b border-border/40 last:border-0">
                        <button onClick={() => loadOne(item)} className="flex-1 text-left truncate hover:text-foreground">
                          <span className="font-medium">{item.name}</span>
                          <Badge variant="outline" className="text-[9px] h-4 ml-1.5">v{item.version}</Badge>
                        </button>
                        <button onClick={() => exportOne(item)} className="p-1 text-muted-foreground hover:text-foreground" title={lang === 'fr' ? 'Exporter' : 'Export'}>
                          <Download className="w-3 h-3" />
                        </button>
                        <button onClick={() => void removeOne(item)} className="p-1 text-muted-foreground hover:text-red-500" title={lang === 'fr' ? 'Supprimer' : 'Delete'}>
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-md border border-amber-500/30 bg-amber-500/5 p-2.5">
                  <p className="text-[10px] text-amber-600 dark:text-amber-400 leading-relaxed">
                    {lang === 'fr'
                      ? 'Sécurité : votre code ne peut pas accéder au réseau, aux identifiants Deriv ni au DOM. Il ne peut jamais passer d\'ordre. Limites : 20 000 bougies, 8 séries, 5 000 signaux, 3 s.'
                      : 'Security: your code cannot access the network, Deriv credentials or the DOM, and can never place orders. Limits: 20k candles, 8 plots, 5k signals, 3 s.'}
                  </p>
                </div>
              </div>
            </ScrollArea>
          </div>
        </div>

        <div className="border-t border-border px-4 py-2 flex items-center justify-between shrink-0">
          <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={onClose}>
            <ChevronLeft className="w-3.5 h-3.5 mr-1" />
            {lang === 'fr' ? 'Retour à la charte' : 'Back to chart'}
          </Button>
          <span className="text-[10px] text-muted-foreground">
            {lang === 'fr' ? 'Les indicateurs enregistrés apparaissent dans « Indicateurs » de la toolbar.' : 'Saved indicators appear under "Indicators" in the toolbar.'}
          </span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
