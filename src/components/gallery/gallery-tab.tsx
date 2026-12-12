"use client";

import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useAppStore } from "@/stores/app-store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import {
  Images,
  Plus,
  Upload,
  Trash2,
  Pencil,
  Loader2,
  FolderOpen,
} from "lucide-react";

// ─── Onglet Galerie ─────────────────────────────────────────────
// Albums différenciés de « modèles de prises de position » : chaque
// album est un dossier nommé qui persiste (même vide), les images sont
// téléversées (même moteur que le Plan) avec légende optionnelle.

interface Album {
  id: string;
  name: string;
  createdAt: string;
}
interface Item {
  id: string;
  albumId: string;
  url: string;
  caption: string;
  createdAt: string;
}

export function GalleryTab() {
  const { language } = useAppStore();
  const isFr = language === "fr";

  const [albums, setAlbums] = useState<Album[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedAlbumId, setSelectedAlbumId] = useState<string | null>(null); // null = Tous
  const [uploading, setUploading] = useState(0);

  const fileRef = useRef<HTMLInputElement>(null);

  // Dialogs : nouvel album / renommage / suppression album / visionneuse
  const [newAlbumOpen, setNewAlbumOpen] = useState(false);
  const [newAlbumName, setNewAlbumName] = useState("");
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameName, setRenameName] = useState("");
  const [deleteAlbumId, setDeleteAlbumId] = useState<string | null>(null);
  const [viewer, setViewer] = useState<Item | null>(null);
  const [viewerCaption, setViewerCaption] = useState("");
  const [savingCaption, setSavingCaption] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/gallery", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Erreur");
      setAlbums(data.albums || []);
      setItems(data.items || []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Erreur de chargement");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const counts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const it of items) map[it.albumId] = (map[it.albumId] || 0) + 1;
    return map;
  }, [items]);

  const visibleItems = useMemo(
    () => (selectedAlbumId ? items.filter((it) => it.albumId === selectedAlbumId) : items),
    [items, selectedAlbumId]
  );
  const activeAlbum = albums.find((a) => a.id === selectedAlbumId) || null;
  const uploadTarget = activeAlbum || albums[0] || null;
  const albumToDelete = albums.find((a) => a.id === deleteAlbumId) || null;

  // ─── Actions ──────────────────────────────────────────────────
  const uploadFiles = async (files: FileList) => {
    if (!uploadTarget) {
      toast.error(isFr ? "Créez d'abord un album" : "Create an album first");
      return;
    }
    setUploading(files.length);
    let ok = 0;
    for (const file of Array.from(files)) {
      try {
        if (!file.type.startsWith("image/")) throw new Error(isFr ? "Fichier non image" : "Not an image");
        if (file.size > 8 * 1024 * 1024) throw new Error(isFr ? "Image trop volumineuse (max 8 Mo)" : "Image too large (max 8 MB)");
        const fd = new FormData();
        fd.append("file", file);
        const up = await fetch("/api/plan/image", { method: "POST", body: fd });
        const upData = await up.json();
        if (!up.ok || !upData.url) throw new Error(upData.error || "Erreur d'upload");
        const res = await fetch("/api/gallery", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ kind: "item", albumId: uploadTarget.id, url: upData.url }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || "Erreur");
        setItems((prev) => [{ ...data.item } as Item, ...prev]);
        ok += 1;
      } catch (err: unknown) {
        toast.error(err instanceof Error ? err.message : "Erreur");
      } finally {
        setUploading((n) => n - 1);
      }
    }
    if (ok > 0) toast.success(isFr ? `${ok} image(s) ajoutée(s) à « ${uploadTarget.name} »` : `${ok} image(s) added to “${uploadTarget.name}”`);
  };

  const createAlbum = async () => {
    const name = newAlbumName.trim();
    if (!name) return;
    const res = await fetch("/api/gallery", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "album", name }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      toast.error(data.error || "Erreur");
      return;
    }
    setAlbums((prev) => [...prev, data.album as Album]);
    setSelectedAlbumId(data.album.id);
    setNewAlbumOpen(false);
    setNewAlbumName("");
    toast.success(isFr ? `Album « ${name} » créé` : `Album “${name}” created`);
  };

  const renameAlbum = async () => {
    const name = renameName.trim();
    if (!activeAlbum || !name || name === activeAlbum.name) {
      setRenameOpen(false);
      return;
    }
    const res = await fetch("/api/gallery", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: activeAlbum.id, name }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      toast.error(data.error || "Erreur");
      return;
    }
    setAlbums((prev) => prev.map((a) => (a.id === activeAlbum.id ? { ...a, name } : a)));
    setRenameOpen(false);
    toast.success(isFr ? "Album renommé" : "Album renamed");
  };

  const deleteAlbum = async () => {
    if (!albumToDelete) return;
    const res = await fetch(`/api/gallery?id=${albumToDelete.id}`, { method: "DELETE" });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      toast.error(data.error || "Erreur");
      return;
    }
    const removed = new Set(items.filter((it) => it.albumId === albumToDelete.id).map((it) => it.id));
    setItems((prev) => prev.filter((it) => !removed.has(it.id)));
    setAlbums((prev) => prev.filter((a) => a.id !== albumToDelete.id));
    setSelectedAlbumId(null);
    setDeleteAlbumId(null);
    toast.success(isFr ? "Album supprimé" : "Album deleted");
  };

  const deleteItem = async (item: Item) => {
    const res = await fetch(`/api/gallery?id=${item.id}`, { method: "DELETE" });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      toast.error(data.error || "Erreur");
      return;
    }
    setItems((prev) => prev.filter((it) => it.id !== item.id));
    if (viewer?.id === item.id) setViewer(null);
    toast.success(isFr ? "Image supprimée" : "Image deleted");
  };

  const saveCaption = async () => {
    if (!viewer) return;
    setSavingCaption(true);
    try {
      const res = await fetch("/api/gallery", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: viewer.id, caption: viewerCaption }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Erreur");
      setItems((prev) => prev.map((it) => (it.id === viewer.id ? { ...it, caption: viewerCaption.trim() } : it)));
      setViewer((v) => (v ? { ...v, caption: viewerCaption.trim() } : v));
      toast.success(isFr ? "Légende enregistrée" : "Caption saved");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Erreur");
    } finally {
      setSavingCaption(false);
    }
  };

  // ─── Rendu ────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="flex items-center justify-center py-24 text-muted-foreground">
        <Loader2 className="w-6 h-6 animate-spin" />
      </div>
    );
  }

  return (
    <div className="p-3 sm:p-4 max-w-6xl mx-auto flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Images className="w-5 h-5" aria-hidden />
            {isFr ? "Galerie" : "Gallery"}
          </h1>
          <p className="text-sm text-muted-foreground mt-1 max-w-xl">
            {isFr
              ? "Vos modèles de prises de position : enregistrez vos captures de setups dans des albums différenciés."
              : "Your trade entry models: save your setup screenshots in separate albums."}
          </p>
        </div>
        <Button size="sm" onClick={() => fileRef.current?.click()} disabled={!uploadTarget || uploading > 0}>
          {uploading > 0 ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Upload className="h-4 w-4" aria-hidden />}
          {uploading > 0 ? `${uploading}…` : isFr ? "Ajouter des images" : "Add images"}
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) uploadFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      {/* Albums */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setSelectedAlbumId(null)}
          className={cn(
            "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm border transition-colors",
            selectedAlbumId === null
              ? "bg-primary text-primary-foreground border-primary"
              : "bg-background text-muted-foreground hover:bg-muted border-border"
          )}
        >
          <Images className="w-3.5 h-3.5" aria-hidden />
          {isFr ? "Tous" : "All"}
          <span className="text-xs opacity-70">({items.length})</span>
        </button>
        {albums.map((a) => (
          <button
            key={a.id}
            type="button"
            onClick={() => setSelectedAlbumId(a.id)}
            className={cn(
              "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm border transition-colors",
              selectedAlbumId === a.id
                ? "bg-primary text-primary-foreground border-primary"
                : "bg-background text-muted-foreground hover:bg-muted border-border"
            )}
          >
            <FolderOpen className="w-3.5 h-3.5" aria-hidden />
            {a.name}
            <span className="text-xs opacity-70">({counts[a.id] || 0})</span>
          </button>
        ))}
        <Button variant="outline" size="sm" className="rounded-full" onClick={() => setNewAlbumOpen(true)}>
          <Plus className="h-4 w-4" aria-hidden />
          {isFr ? "Nouvel album" : "New album"}
        </Button>
        {activeAlbum && (
          <>
            <Button
              variant="ghost"
              size="sm"
              className="rounded-full"
              onClick={() => {
                setRenameName(activeAlbum.name);
                setRenameOpen(true);
              }}
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden />
              {isFr ? "Renommer" : "Rename"}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="rounded-full text-destructive hover:bg-destructive/10"
              onClick={() => setDeleteAlbumId(activeAlbum.id)}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden />
              {isFr ? "Supprimer l'album" : "Delete album"}
            </Button>
          </>
        )}
      </div>

      {selectedAlbumId === null && uploadTarget && (
        <p className="text-xs text-muted-foreground">
          {isFr
            ? `Les nouvelles images seront ajoutées à l'album « ${uploadTarget.name} ». Sélectionnez un album pour choisir la destination.`
            : `New images will be added to the “${uploadTarget.name}” album. Select an album to choose the destination.`}
        </p>
      )}

      {error && (
        <div className="text-sm text-destructive py-4">{error}</div>
      )}

      {/* Grille */}
      {visibleItems.length === 0 ? (
        <div className="text-center py-16 text-muted-foreground">
          <Images className="w-10 h-10 mx-auto mb-3 opacity-40" aria-hidden />
          <p className="text-sm">
            {selectedAlbumId
              ? (isFr ? `L'album « ${activeAlbum?.name} » est vide. Cliquez sur « Ajouter des images ».` : `The “${activeAlbum?.name}” album is empty. Click “Add images”.`)
              : (isFr ? "La galerie est vide. Créez un album et ajoutez vos modèles de prises de position." : "The gallery is empty. Create an album and add your trade entry models.")}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
          {visibleItems.map((it) => (
            <figure key={it.id} className="group relative rounded-lg overflow-hidden border border-border bg-muted/30">
              <button
                type="button"
                onClick={() => {
                  setViewer(it);
                  setViewerCaption(it.caption);
                }}
                className="block w-full"
                aria-label={it.caption || (isFr ? "Voir l'image" : "View image")}
              >
                <img
                  src={it.url}
                  alt={it.caption || ""}
                  loading="lazy"
                  className="w-full aspect-square object-cover"
                />
              </button>
              <button
                type="button"
                onClick={() => deleteItem(it)}
                className="absolute top-1.5 right-1.5 p-1.5 rounded-md bg-background/90 backdrop-blur border border-border text-destructive hover:bg-background shadow"
                title={isFr ? "Supprimer l'image" : "Delete image"}
                aria-label={isFr ? "Supprimer l'image" : "Delete image"}
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden />
              </button>
              <figcaption className="px-2 py-1.5 text-xs text-muted-foreground truncate border-t border-border bg-background/60">
                {it.caption || (isFr ? "Sans légende" : "No caption")}
              </figcaption>
            </figure>
          ))}
        </div>
      )}

      {/* Nouvel album */}
      <Dialog open={newAlbumOpen} onOpenChange={setNewAlbumOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{isFr ? "Nouvel album" : "New album"}</DialogTitle>
            <DialogDescription>
              {isFr ? "Nommez un dossier pour regrouper vos modèles de prises de position." : "Name a folder to group your trade entry models."}
            </DialogDescription>
          </DialogHeader>
          <Input
            autoFocus
            value={newAlbumName}
            onChange={(e) => setNewAlbumName(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") createAlbum(); }}
            placeholder={isFr ? "Ex. : Breakouts, Retracements…" : "E.g.: Breakouts, Pullbacks…"}
          />
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setNewAlbumOpen(false)}>
              {isFr ? "Annuler" : "Cancel"}
            </Button>
            <Button size="sm" onClick={createAlbum} disabled={!newAlbumName.trim()}>
              {isFr ? "Créer" : "Create"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Renommer l'album */}
      <Dialog open={renameOpen} onOpenChange={setRenameOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{isFr ? "Renommer l'album" : "Rename album"}</DialogTitle>
          </DialogHeader>
          <Input
            autoFocus
            value={renameName}
            onChange={(e) => setRenameName(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") renameAlbum(); }}
          />
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setRenameOpen(false)}>
              {isFr ? "Annuler" : "Cancel"}
            </Button>
            <Button size="sm" onClick={renameAlbum} disabled={!renameName.trim()}>
              {isFr ? "Enregistrer" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Supprimer l'album */}
      <Dialog open={!!deleteAlbumId} onOpenChange={(open) => !open && setDeleteAlbumId(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{isFr ? "Supprimer l'album ?" : "Delete album?"}</DialogTitle>
            <DialogDescription>
              {isFr
                ? `L'album « ${albumToDelete?.name} » et ses ${counts[albumToDelete?.id || ""] || 0} image(s) seront supprimés définitivement.`
                : `The “${albumToDelete?.name}” album and its ${counts[albumToDelete?.id || ""] || 0} image(s) will be permanently deleted.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setDeleteAlbumOpen(false)}>
              {isFr ? "Annuler" : "Cancel"}
            </Button>
            <Button size="sm" variant="destructive" onClick={deleteAlbum}>
              {isFr ? "Supprimer" : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Visionneuse */}
      <Dialog open={!!viewer} onOpenChange={(open) => !open && setViewer(null)}>
        <DialogContent className="max-w-3xl">
          <DialogHeader className="sr-only">
            <DialogTitle>{viewer?.caption || (isFr ? "Image" : "Image")}</DialogTitle>
          </DialogHeader>
          {viewer && (
            <div className="flex flex-col gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={viewer.url}
                alt={viewer.caption || ""}
                className="max-h-[65vh] w-auto mx-auto rounded-lg border border-border object-contain"
              />
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <Input
                  value={viewerCaption}
                  onChange={(e) => setViewerCaption(e.target.value)}
                  placeholder={isFr ? "Légende (modèle de prise de position…)" : "Caption (trade entry model…)"}
                  className="flex-1"
                />
                <div className="flex gap-2">
                  <Button size="sm" onClick={saveCaption} disabled={savingCaption}>
                    {savingCaption ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                    {isFr ? "Enregistrer" : "Save"}
                  </Button>
                  <Button size="sm" variant="destructive" onClick={() => deleteItem(viewer)}>
                    <Trash2 className="h-4 w-4" aria-hidden />
                    {isFr ? "Supprimer" : "Delete"}
                  </Button>
                  <Button size="sm" variant="outline" asChild>
                    <a href={viewer.url} target="_blank" rel="noopener noreferrer">
                      {isFr ? "Ouvrir" : "Open"}
                    </a>
                  </Button>
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
