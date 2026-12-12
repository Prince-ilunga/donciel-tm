import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser, demoReadonlyGuard } from '@/lib/auth';

export const dynamic = 'force-dynamic';

// ─── Galerie : albums de modèles de prises de position ──────────────
// GET    : liste des albums + items (crée l'album « Général » si absent)
// POST   : { kind:'album', name } ou { kind:'item', albumId, url, caption? }
// PATCH  : { id, name } (renommer un album) ou { id, caption } (légende)
// DELETE : ?id=<album|item> — un album supprime ses items (cascade)

const MAX_NAME = 60;
const MAX_CAPTION = 300;

function cleanName(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, MAX_NAME) : '';
}

export async function GET() {
  try {
    const result = await getAuthUser();
    if (result.error) {
      return NextResponse.json({ error: result.error }, { status: 401 });
    }

    let albums = await db.galleryAlbum.findMany({
      where: { userId: result.user.id },
      orderBy: { createdAt: 'asc' },
    });
    if (albums.length === 0) {
      await db.galleryAlbum.create({
        data: { userId: result.user.id, name: 'Général' },
      });
      albums = await db.galleryAlbum.findMany({
        where: { userId: result.user.id },
        orderBy: { createdAt: 'asc' },
      });
    }

    const items = await db.galleryItem.findMany({
      where: { userId: result.user.id },
      orderBy: { createdAt: 'desc' },
    });

    return NextResponse.json({ ok: true, albums, items });
  } catch (error) {
    console.error('Gallery GET error:', error);
    return NextResponse.json(
      { ok: false, error: 'Erreur lors du chargement de la galerie' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const result = await getAuthUser();
    if (result.error) {
      return NextResponse.json({ error: result.error }, { status: 401 });
    }
    const demoGuard = demoReadonlyGuard(result.user?.email);
    if (demoGuard) return demoGuard;

    const body = await request.json();

    if (body.kind === 'album') {
      const name = cleanName(body.name);
      if (!name) {
        return NextResponse.json({ error: "Nom d'album requis" }, { status: 400 });
      }
      const album = await db.galleryAlbum.create({
        data: { userId: result.user.id, name },
      }).catch(() => null);
      if (!album) {
        return NextResponse.json({ error: 'Un album avec ce nom existe déjà' }, { status: 409 });
      }
      return NextResponse.json({ ok: true, album }, { status: 201 });
    }

    if (body.kind === 'item') {
      const albumId = typeof body.albumId === 'string' ? body.albumId : '';
      const url = typeof body.url === 'string' ? body.url.slice(0, 1000) : '';
      const caption = typeof body.caption === 'string' ? body.caption.trim().slice(0, MAX_CAPTION) : '';
      if (!albumId || !url) {
        return NextResponse.json({ error: 'Album et image requis' }, { status: 400 });
      }
      const album = await db.galleryAlbum.findFirst({
        where: { id: albumId, userId: result.user.id },
      });
      if (!album) {
        return NextResponse.json({ error: 'Album introuvable' }, { status: 404 });
      }
      const item = await db.galleryItem.create({
        data: { userId: result.user.id, albumId, url, caption },
      });
      return NextResponse.json({ ok: true, item }, { status: 201 });
    }

    return NextResponse.json({ error: 'Requête invalide' }, { status: 400 });
  } catch (error) {
    console.error('Gallery POST error:', error);
    return NextResponse.json(
      { ok: false, error: "Erreur lors de l'ajout à la galerie" },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const result = await getAuthUser();
    if (result.error) {
      return NextResponse.json({ error: result.error }, { status: 401 });
    }
    const demoGuard = demoReadonlyGuard(result.user?.email);
    if (demoGuard) return demoGuard;

    const body = await request.json();
    const id = typeof body.id === 'string' ? body.id : '';

    // Renommage d'album
    if (typeof body.name === 'string') {
      const name = cleanName(body.name);
      if (!id || !name) {
        return NextResponse.json({ error: "Identifiant et nom requis" }, { status: 400 });
      }
      const updated = await db.galleryAlbum.updateMany({
        where: { id, userId: result.user.id },
        data: { name },
      }).catch(() => ({ count: 0 }));
      if (updated.count === 0) {
        return NextResponse.json(
          { error: "Album introuvable ou un album avec ce nom existe déjà" },
          { status: 409 }
        );
      }
      return NextResponse.json({ ok: true });
    }

    // Légende d'un item
    if (typeof body.caption === 'string') {
      const caption = body.caption.trim().slice(0, MAX_CAPTION);
      if (!id) {
        return NextResponse.json({ error: 'Identifiant requis' }, { status: 400 });
      }
      const updated = await db.galleryItem.updateMany({
        where: { id, userId: result.user.id },
        data: { caption },
      });
      if (updated.count === 0) {
        return NextResponse.json({ error: 'Image introuvable' }, { status: 404 });
      }
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: 'Requête invalide' }, { status: 400 });
  } catch (error) {
    console.error('Gallery PATCH error:', error);
    return NextResponse.json(
      { ok: false, error: 'Erreur lors de la modification' },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const result = await getAuthUser();
    if (result.error) {
      return NextResponse.json({ error: result.error }, { status: 401 });
    }
    const demoGuard = demoReadonlyGuard(result.user?.email);
    if (demoGuard) return demoGuard;

    const id = request.nextUrl.searchParams.get('id');
    if (!id) {
      return NextResponse.json({ error: 'Identifiant requis' }, { status: 400 });
    }

    // Album d'abord (cascade sur ses items), sinon item seul.
    const album = await db.galleryAlbum.deleteMany({ where: { id, userId: result.user.id } });
    if (album.count === 0) {
      const item = await db.galleryItem.deleteMany({ where: { id, userId: result.user.id } });
      if (item.count === 0) {
        return NextResponse.json({ error: 'Introuvable' }, { status: 404 });
      }
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Gallery DELETE error:', error);
    return NextResponse.json(
      { ok: false, error: 'Erreur lors de la suppression' },
      { status: 500 }
    );
  }
}
