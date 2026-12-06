"use client";

import { useCallback, useEffect, useState } from "react";
import { useAppStore } from "@/stores/app-store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Eye, EyeOff, Landmark, Link2, LogOut, RefreshCw, ShieldCheck, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { validateTokenInBrowser } from "@/lib/broker/browser-validate";

// ─── Compte Deriv connecté ───
// Le token est saisi une fois, validé par Deriv (authorize), chiffré
// AES-256-GCM côté serveur (BROKER_ENCRYPTION_KEY) et stocké en base.
// Il n'est plus jamais renvoyé au navigateur — seules les infos de
// compte (loginid, solde, devise, scopes) sont affichées.

interface BrokerAccountInfo {
  id: string;
  label: string;
  loginId: string | null;
  status: string;
  lastError?: string | null;
  currency: string | null;
  balance: number | null;
  equity: number | null;
  scopes: string[];
  isVirtual: boolean;
  lastSyncAt: string | null;
}

export function AccountPanel() {
  const { language } = useAppStore();
  const fr = language === "fr";

  const [loading, setLoading] = useState(true);
  const [account, setAccount] = useState<BrokerAccountInfo | null>(null);
  const [encryptionOk, setEncryptionOk] = useState(true);
  const [token, setToken] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refreshingBalance, setRefreshingBalance] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/broker/account");
      if (!res.ok) throw new Error("load failed");
      const data = await res.json();
      setAccount(data.account || null);
      setEncryptionOk(data.encryptionConfigured !== false);
    } catch {
      toast.error(fr ? "Impossible de charger le statut du compte" : "Failed to load account status");
    } finally {
      setLoading(false);
    }
  }, [fr]);

  useEffect(() => {
    load();
  }, [load]);

  const connect = async () => {
    const trimmed = token.trim();
    if (!trimmed) {
      toast.error(fr ? "Colle ton token Deriv" : "Paste your Deriv token");
      return;
    }
    setBusy(true);
    try {
      // 1. Sonde navigateur : Deriv est joignable depuis l'IP de l'utilisateur
      //    (le serveur peut être bloqué par Cloudflare, 520 — même mécanisme
      //    que le flux de marché de la charte).
      const probe = await validateTokenInBrowser(trimmed);
      if (!probe.ok && ["InvalidToken", "AuthorizationRequired", "UnrecognizedToken"].includes(probe.errorCode || "")) {
        toast.error(
          fr
            ? "Token Deriv invalide ou révoqué. Crée un nouveau jeton sur app.deriv.com (Réglages → jetons API)."
            : "Deriv token invalid or revoked. Create a new one at app.deriv.com (Settings → API token)."
        );
        return;
      }

      // 2. Envoi au serveur : il revalide s'il peut joindre Deriv, sinon il
      //    accepte la validation navigateur et chiffre le token.
      const res = await fetch("/api/broker/account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: trimmed, browserValidation: probe }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(data?.error || (fr ? "Connexion échouée" : "Connection failed"));
        if (data?.code === "EncryptionMissing") setEncryptionOk(false);
        return;
      }
      setAccount(data.account);
      setToken("");
      toast.success(fr ? "Compte Deriv connecté 🎉" : "Deriv account connected 🎉");
    } catch {
      toast.error(fr ? "Erreur réseau" : "Network error");
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    if (!window.confirm(fr ? "Déconnecter le compte Deriv ? Le token chiffré sera supprimé." : "Disconnect the Deriv account? The encrypted token will be deleted.")) return;
    setBusy(true);
    try {
      const res = await fetch("/api/broker/account", { method: "DELETE" });
      if (!res.ok) throw new Error();
      setAccount(null);
      toast.success(fr ? "Compte déconnecté" : "Account disconnected");
    } catch {
      toast.error(fr ? "Erreur lors de la déconnexion" : "Disconnect failed");
    } finally {
      setBusy(false);
    }
  };

  const refreshBalance = async () => {
    setRefreshingBalance(true);
    try {
      const res = await fetch("/api/broker/account/balance");
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(data?.error || (fr ? "Solde indisponible" : "Balance unavailable"));
        await load(); // peut avoir passé le compte en "error"
        return;
      }
      setAccount((prev) => prev ? { ...prev, balance: data.balance, currency: data.currency, lastSyncAt: data.lastSyncAt, status: data.status } : prev);
      toast.success(fr ? "Solde mis à jour" : "Balance updated");
    } catch {
      toast.error(fr ? "Erreur réseau" : "Network error");
    } finally {
      setRefreshingBalance(false);
    }
  };

  const fmtBalance = (v: number, cur: string | null) =>
    new Intl.NumberFormat(fr ? "fr-FR" : "en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v) + ` ${cur || "USD"}`;

  const fmtDate = (iso: string | null) =>
    iso ? new Date(iso).toLocaleString(fr ? "fr-FR" : "en-US", { dateStyle: "short", timeStyle: "short" }) : "—";

  const scopeLabels: Record<string, string> = {
    read: fr ? "Lecture" : "Read",
    trading_information: fr ? "Infos de trading" : "Trading info",
    trade: fr ? "Trading" : "Trade",
    payments: "Payments",
    admin: "Admin",
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6 p-4 md:p-6">
      {/* En-tête */}
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
          <Landmark className="w-5 h-5 text-primary" />
        </div>
        <div>
          <h3 className="text-lg font-semibold">{fr ? "Compte Deriv" : "Deriv Account"}</h3>
          <p className="text-sm text-muted-foreground">
            {fr
              ? "Connecte ton compte pour le solde en direct — les données de marché restent publiques et sans token."
              : "Connect your account for live balance — market data stays public and token-free."}
          </p>
        </div>
      </div>

      {/* Clé de chiffrement absente côté serveur */}
      {!encryptionOk && (
        <div className="rounded-lg border border-amber-400/40 bg-amber-400/10 text-amber-600 dark:text-amber-400 text-sm px-4 py-3 space-y-1">
          <div className="flex items-center gap-2 font-semibold">
            <TriangleAlert className="w-4 h-4" />
            {fr ? "Chiffrement non configuré sur le serveur" : "Encryption not configured on the server"}
          </div>
          <p>
            {fr ? (
              <>
                Ajoute la variable <code className="font-mono font-bold">BROKER_ENCRYPTION_KEY</code> sur Vercel
                (générée avec <code className="font-mono">openssl rand -hex 32</code>), puis Redeploy. Le token
                serait sinon stocké en clair — c&apos;est refusé par sécurité.
              </>
            ) : (
              <>
                Add the <code className="font-mono font-bold">BROKER_ENCRYPTION_KEY</code> variable on Vercel
                (generate with <code className="font-mono">openssl rand -hex 32</code>), then Redeploy. Storing
                tokens unencrypted is refused for security.
              </>
            )}
          </p>
        </div>
      )}

      {loading ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2" />
            {fr ? "Chargement…" : "Loading…"}
          </CardContent>
        </Card>
      ) : account ? (
        /* ─── Connecté : carte de statut ─── */
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <CardTitle className="flex items-center gap-2">
                <ShieldCheck className="w-4.5 h-4.5 text-emerald-500" />
                {account.loginId || "Deriv"}
              </CardTitle>
              <div className="flex items-center gap-2">
                <Badge variant={account.isVirtual ? "secondary" : "default"}>
                  {account.isVirtual ? (fr ? "Démo (argent virtuel)" : "Demo (virtual money)") : fr ? "Réel" : "Real"}
                </Badge>
                {account.status === "error" && (
                  <Badge variant="destructive">{fr ? "Erreur" : "Error"}</Badge>
                )}
              </div>
            </div>
            <CardDescription>{fmtDate(account.lastSyncAt)}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {account.status === "error" && account.lastError && (
              <div className="rounded-md border border-destructive/40 bg-destructive/10 text-destructive text-sm px-3 py-2">
                {account.lastError}
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-lg border p-3">
                <div className="text-xs text-muted-foreground">{fr ? "Solde" : "Balance"}</div>
                <div className="text-xl font-bold font-mono mt-1">
                  {account.balance != null ? fmtBalance(account.balance, account.currency) : "—"}
                </div>
              </div>
              <div className="rounded-lg border p-3">
                <div className="text-xs text-muted-foreground">{fr ? "Devise" : "Currency"}</div>
                <div className="text-xl font-bold font-mono mt-1">{account.currency || "USD"}</div>
              </div>
            </div>
            {account.scopes.length > 0 && (
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-xs text-muted-foreground mr-1">{fr ? "Scopes du token :" : "Token scopes:"}</span>
                {account.scopes.map((s) => (
                  <Badge key={s} variant="outline" className="text-[11px]">
                    {scopeLabels[s] || s}
                  </Badge>
                ))}
              </div>
            )}
            <div className="flex gap-2 flex-wrap pt-1">
              <Button variant="outline" size="sm" onClick={refreshBalance} disabled={refreshingBalance} className="gap-1.5">
                <RefreshCw className={`w-3.5 h-3.5 ${refreshingBalance ? "animate-spin" : ""}`} />
                {fr ? "Rafraîchir le solde" : "Refresh balance"}
              </Button>
              <Button variant="destructive" size="sm" onClick={disconnect} disabled={busy} className="gap-1.5">
                <LogOut className="w-3.5 h-3.5" />
                {fr ? "Déconnecter" : "Disconnect"}
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        /* ─── Non connecté : saisie du token ─── */
        <Card>
          <CardHeader>
            <CardTitle>{fr ? "Connecter un compte Deriv" : "Connect a Deriv account"}</CardTitle>
            <CardDescription>
              {fr ? (
                <>
                  Crée un jeton API sur{" "}
                  <a href="https://app.deriv.com/settings/api-token" target="_blank" rel="noopener noreferrer" className="underline text-primary font-medium">
                    app.deriv.com → Réglages → jetons API
                  </a>{" "}
                  puis colle-le ici. Il est validé par Deriv, chiffré (AES-256-GCM) et stocké côté serveur —
                  jamais renvoyé au navigateur.
                </>
              ) : (
                <>
                  Create an API token at{" "}
                  <a href="https://app.deriv.com/settings/api-token" target="_blank" rel="noopener noreferrer" className="underline text-primary font-medium">
                    app.deriv.com → Settings → API token
                  </a>{" "}
                  then paste it here. It is validated by Deriv, encrypted (AES-256-GCM) and stored server-side —
                  never sent back to the browser.
                </>
              )}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <div className="text-sm font-medium mb-1.5">{fr ? "Token API Deriv" : "Deriv API token"}</div>
              <div className="relative">
                <Input
                  type={showToken ? "text" : "password"}
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="a1-xxxxxxxxxxxxxxxx"
                  className="pr-10 font-mono"
                  autoComplete="off"
                  onKeyDown={(e) => e.key === "Enter" && connect()}
                />
                <button
                  type="button"
                  onClick={() => setShowToken((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  tabIndex={-1}
                >
                  {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <p className="text-xs text-muted-foreground mt-1.5">
                {fr
                  ? "Scopes conseillés : Lecture + Informations de trading (le scope Commerce n'est pas utilisé pour l'instant)."
                  : "Recommended scopes: Read + Trading information (the Trade scope is not used yet)."}
              </p>
            </div>
            <Button onClick={connect} disabled={busy || !token.trim()} className="gap-2">
              <Link2 className="w-4 h-4" />
              {busy ? (fr ? "Validation Deriv…" : "Validating with Deriv…") : fr ? "Se connecter" : "Connect"}
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
