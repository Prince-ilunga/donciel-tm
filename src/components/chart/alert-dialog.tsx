"use client";

// ═════════════════════════════════════════════════════════════
// DONCIEL CHART PRO — création d'alertes (prix / RSI / EMA / MACD).
// Persistance via /api/chart/alerts ; notifications navigateur si
// permission accordée ; historique de déclenchement en base.
// ═════════════════════════════════════════════════════════════

import { useEffect, useState } from 'react';
import { Bell, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { useAppStore } from '@/stores/app-store';
import { useChartStore } from '@/stores/chart-store';
import { tfBySeconds } from '@/lib/chart/timeframes';
import type { ChartAlertItem } from './chart-canvas';

interface AlertDialogProps {
  open: boolean;
  onClose: () => void;
  onSaved: (alert: ChartAlertItem) => void;
  /** Prix courant suggéré. */
  currentPrice?: number | null;
}

const TYPES = [
  { id: 'price_above', fr: 'Prix ≥ niveau', en: 'Price ≥ level' },
  { id: 'price_below', fr: 'Prix ≤ niveau', en: 'Price ≤ level' },
  { id: 'price_cross_up', fr: 'Prix croise au-dessus du niveau', en: 'Price crosses above level' },
  { id: 'price_cross_down', fr: 'Prix croise en-dessous du niveau', en: 'Price crosses below level' },
  { id: 'rsi_above', fr: 'RSI ≥ seuil', en: 'RSI ≥ threshold' },
  { id: 'rsi_below', fr: 'RSI ≤ seuil', en: 'RSI ≤ threshold' },
  { id: 'ema_cross_up', fr: 'EMA croise au-dessus du niveau', en: 'EMA crosses above level' },
  { id: 'ema_cross_down', fr: 'EMA croise en-dessous du niveau', en: 'EMA crosses below level' },
  { id: 'macd_cross_up', fr: 'Croisement MACD haussier', en: 'Bullish MACD cross' },
  { id: 'macd_cross_down', fr: 'Croisement MACD baissier', en: 'Bearish MACD cross' },
] as const;

const NEEDS_VALUE: Set<string> = new Set(TYPES.map((t) => t.id as string).filter((id) => !id.startsWith('macd')));

export function AlertDialog({ open, onClose, onSaved, currentPrice }: AlertDialogProps) {
  const language = useAppStore((s) => s.language);
  const lang = language === 'en' ? 'en' : 'fr';
  const symbol = useChartStore((s) => s.symbol);
  const symbolName = useChartStore((s) => s.symbolName);
  const timeframe = useChartStore((s) => s.timeframe);

  const [type, setType] = useState<string>('price_above');
  const [value, setValue] = useState('');
  const [period, setPeriod] = useState('14');
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>('default');

  useEffect(() => {
    if (open) {
      setValue(currentPrice ? String(currentPrice) : '');
      setName('');
      setNotifPermission(typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);
    }
  }, [open, currentPrice]);

  const submit = async () => {
    const numValue = Number(value);
    if (NEEDS_VALUE.has(type as string) && !Number.isFinite(numValue)) {
      toast.error(lang === 'fr' ? 'Niveau numérique requis' : 'Numeric level required');
      return;
    }
    setSaving(true);
    try {
      // Demande la permission notifications à la première alerte créée.
      try {
        if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
          void Notification.requestPermission();
        }
      } catch { /* noop */ }
      const cond = {
        type,
        value: Number.isFinite(numValue) ? numValue : 0,
        ...(type.startsWith('rsi') || type.startsWith('ema') ? { period: Number(period) || 14 } : {}),
      };
      const label = name.trim() || `${symbolName} — ${TYPES.find((t) => t.id === type)?.[lang]} ${value}`;
      const res = await fetch('/api/chart/alerts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: label, symbol, timeframe, condition: cond }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erreur');
      onSaved({
        id: data.alert.id,
        name: data.alert.name,
        symbol: data.alert.symbol,
        timeframe: data.alert.timeframe,
        active: data.alert.active,
        condition: cond,
        lastTriggeredAt: data.alert.lastTriggeredAt,
      });
      toast.success(lang === 'fr' ? 'Alerte créée' : 'Alert created');
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erreur');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => (!v ? onClose() : null)}>
      <DialogContent className="max-w-md w-[calc(100vw-2rem)]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Bell className="w-4 h-4 text-amber-400" />
            {lang === 'fr' ? 'Nouvelle alerte' : 'New alert'}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {lang === 'fr'
              ? `Actif : ${symbolName} · TF : ${tfBySeconds(timeframe)?.label ?? timeframe}s. Active pendant que l'application est ouverte.`
              : `Symbol: ${symbolName} · TF: ${tfBySeconds(timeframe)?.label ?? timeframe}s. Active while the app is open.`}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-1">
          <div>
            <label className="text-xs text-muted-foreground">{lang === 'fr' ? 'Condition' : 'Condition'}</label>
            <Select value={type} onValueChange={setType}>
              <SelectTrigger className="h-9 mt-1 text-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TYPES.map((t) => (
                  <SelectItem key={t.id} value={t.id} className="text-sm">
                    {t[lang]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {NEEDS_VALUE.has(type as string) && (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs text-muted-foreground">
                  {type.startsWith('price') ? (lang === 'fr' ? 'Niveau de prix' : 'Price level') : (lang === 'fr' ? 'Seuil' : 'Threshold')}
                </label>
                <Input className="h-9 mt-1 text-sm font-mono" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} />
              </div>
              {(type.startsWith('rsi') || type.startsWith('ema')) && (
                <div>
                  <label className="text-xs text-muted-foreground">{lang === 'fr' ? 'Période' : 'Period'}</label>
                  <Input className="h-9 mt-1 text-sm" type="number" min={2} max={400} value={period} onChange={(e) => setPeriod(e.target.value)} />
                </div>
              )}
            </div>
          )}

          <div>
            <label className="text-xs text-muted-foreground">{lang === 'fr' ? 'Nom (optionnel)' : 'Name (optional)'}</label>
            <Input className="h-9 mt-1 text-sm" value={name} onChange={(e) => setName(e.target.value)} placeholder={`XAUUSD — prix ≥ ${value || '…'}`} />
          </div>

          {notifPermission === 'unsupported' && (
            <p className="text-[10px] text-muted-foreground">
              {lang === 'fr' ? 'Notifications navigateur non supportées — alertes par toast uniquement.' : 'Browser notifications unsupported — toast alerts only.'}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={onClose}>
            {lang === 'fr' ? 'Annuler' : 'Cancel'}
          </Button>
          <Button size="sm" onClick={submit} disabled={saving}>
            {saving && <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />}
            {lang === 'fr' ? 'Créer l\'alerte' : 'Create alert'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
