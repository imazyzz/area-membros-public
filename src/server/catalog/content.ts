import "server-only";

import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, isNull, max } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import * as s from "@/db/schema";
import { defineOperation } from "@/server/catalog/operations";
import { audit } from "@/server/admin/audit";
import {
  type CatalogResult, direction, localized, moduleWithProduct, moveInList, productSlug, requiredLocalized, writeOrder,
} from "@/server/admin/catalog-shared";
import { verifyUpload } from "@/server/admin/upload-check";

const MODULE_KINDS = ["standard", "bonus", "trail", "monthly"] as const;

// ---- Sections ----

export const createSection = defineOperation(
  z.object({ productId: z.uuid(), title: requiredLocalized(80) }),
  async ({ productId, title }, { admin }): Promise<CatalogResult> => {
    if (!(await productSlug(productId))) return { error: "product.notFound" };
    const id = await getDb().transaction(async (tx) => {
      const [last] = await tx.select({ n: max(s.sections.position) }).from(s.sections).where(eq(s.sections.productId, productId));
      const [row] = await tx.insert(s.sections).values({ productId, title, position: (last?.n ?? 0) + 1 }).returning({ id: s.sections.id });
      await audit(admin.user.id, "create_section", null, { productId, sectionId: row!.id }, tx);
      return row!.id;
    });
    return { ok: true, id };
  },
);

export const updateSection = defineOperation(
  z.object({ sectionId: z.uuid(), title: requiredLocalized(80) }),
  async ({ sectionId, title }, { admin }): Promise<CatalogResult> => {
    const ok = await getDb().transaction(async (tx) => {
      const [row] = await tx.update(s.sections).set({ title }).where(eq(s.sections.id, sectionId)).returning({ id: s.sections.id });
      if (row) await audit(admin.user.id, "update_section", null, { sectionId }, tx);
      return Boolean(row);
    });
    if (!ok) return { error: "catalog.notFound" };
    return { ok: true };
  },
);

/** Its modules stay and fall into the untitled row (FK on delete set null). */
export const deleteSection = defineOperation(z.object({ sectionId: z.uuid() }), async ({ sectionId }, { admin }): Promise<CatalogResult> => {
  const ok = await getDb().transaction(async (tx) => {
    const [row] = await tx.delete(s.sections).where(eq(s.sections.id, sectionId)).returning({ id: s.sections.id });
    if (row) await audit(admin.user.id, "delete_section", null, { sectionId }, tx);
    return Boolean(row);
  });
  if (!ok) return { error: "catalog.notFound" };
  return { ok: true };
});

export const moveSection = defineOperation(
  z.object({ sectionId: z.uuid(), dir: direction }),
  async ({ sectionId, dir }): Promise<CatalogResult> => {
    const db = getDb();
    const [sec] = await db.select({ productId: s.sections.productId }).from(s.sections).where(eq(s.sections.id, sectionId));
    if (!sec) return { error: "catalog.notFound" };
    await db.transaction(async (tx) => {
      const ids = (await tx.select({ id: s.sections.id }).from(s.sections)
        .where(eq(s.sections.productId, sec.productId)).orderBy(asc(s.sections.position))).map((r) => r.id);
      const order = moveInList(ids, sectionId, dir);
      if (order) await writeOrder(order, (id, position) => tx.update(s.sections).set({ position }).where(eq(s.sections.id, id)));
    });
    return { ok: true };
  },
);

// ---- Modules ----

export const createModule = defineOperation(
  z.object({ productId: z.uuid(), sectionId: z.uuid().nullable(), title: requiredLocalized(120) }),
  async ({ productId, sectionId, title }, { admin }): Promise<CatalogResult> => {
    const db = getDb();
    if (!(await productSlug(productId))) return { error: "product.notFound" };
    if (sectionId) {
      const [sec] = await db.select({ id: s.sections.id }).from(s.sections)
        .where(and(eq(s.sections.id, sectionId), eq(s.sections.productId, productId)));
      if (!sec) return { error: "catalog.notFound" };
    }
    const id = await db.transaction(async (tx) => {
      const [last] = await tx.select({ n: max(s.modules.position) }).from(s.modules).where(eq(s.modules.productId, productId));
      const [row] = await tx.insert(s.modules).values({
        productId, sectionId, title, description: {}, kind: "standard",
        slug: `m-${randomUUID().slice(0, 8)}`, position: (last?.n ?? 0) + 1,
      }).returning({ id: s.modules.id });
      await audit(admin.user.id, "create_module", null, { productId, moduleId: row!.id }, tx);
      return row!.id;
    });
    return { ok: true, id };
  },
);

export const updateModule = defineOperation(
  z.object({
    moduleId: z.uuid(),
    title: requiredLocalized(120),
    description: localized(600),
    kind: z.enum(MODULE_KINDS),
    sectionId: z.uuid().nullable(),
    releasedAt: z.iso.datetime({ offset: true }).nullable(),
    dripDays: z.number().int().min(1).max(365).nullable(),
    offerableIds: z.array(z.uuid()).max(50),
  }),
  async ({ moduleId, offerableIds, releasedAt, ...input }, { admin }): Promise<CatalogResult> => {
    const db = getDb();
    const mod = await moduleWithProduct(moduleId);
    if (!mod) return { error: "catalog.notFound" };
    // Sections and offers must belong to the module's own product.
    if (input.sectionId) {
      const [sec] = await db.select({ id: s.sections.id }).from(s.sections)
        .where(and(eq(s.sections.id, input.sectionId), eq(s.sections.productId, mod.productId)));
      if (!sec) return { error: "catalog.notFound" };
    }
    const ids = [...new Set(offerableIds)];
    if (ids.length) {
      const found = await db.select({ id: s.offerables.id }).from(s.offerables)
        .where(and(inArray(s.offerables.id, ids), eq(s.offerables.productId, mod.productId)));
      if (found.length !== ids.length) return { error: "catalog.notFound" };
    }
    // A monthly module stays hidden until released (access rules), so it needs a date.
    if (input.kind === "monthly" && !releasedAt) return { error: "catalog.releaseRequired" };
    await db.transaction(async (tx) => {
      await tx.update(s.modules).set({ ...input, releasedAt: releasedAt ? new Date(releasedAt) : null }).where(eq(s.modules.id, moduleId));
      await tx.delete(s.offerableModules).where(eq(s.offerableModules.moduleId, moduleId));
      if (ids.length) await tx.insert(s.offerableModules).values(ids.map((offerableId) => ({ offerableId, moduleId })));
      await audit(admin.user.id, "update_module", null, { moduleId, kind: input.kind, sectionId: input.sectionId, offerableIds: ids }, tx);
    });
    return { ok: true };
  },
);

export const setModuleCover = defineOperation(
  z.object({ moduleId: z.uuid(), key: z.string().max(300) }),
  async ({ moduleId, key }, { admin }): Promise<CatalogResult> => {
    const mod = await moduleWithProduct(moduleId);
    if (!mod) return { error: "catalog.notFound" };
    if (!(await verifyUpload(mod.slug, "cover", key))) return { error: "upload.invalid" };
    await getDb().transaction(async (tx) => {
      await tx.update(s.modules).set({ coverKey: key }).where(eq(s.modules.id, moduleId));
      await audit(admin.user.id, "set_module_cover", null, { moduleId, key }, tx);
    });
    return { ok: true };
  },
);

/** Deletes its items, files rows, progress and module-level grants too (FK cascade); the UI confirms first. */
export const deleteModule = defineOperation(z.object({ moduleId: z.uuid() }), async ({ moduleId }, { admin }): Promise<CatalogResult> => {
  const ok = await getDb().transaction(async (tx) => {
    const [row] = await tx.delete(s.modules).where(eq(s.modules.id, moduleId)).returning({ id: s.modules.id, productId: s.modules.productId });
    if (row) await audit(admin.user.id, "delete_module", null, { moduleId, productId: row.productId }, tx);
    return Boolean(row);
  });
  if (!ok) return { error: "catalog.notFound" };
  return { ok: true };
});

/** Moves a module one step among the modules of its own section (or among those without a section). */
export const moveModule = defineOperation(
  z.object({ moduleId: z.uuid(), dir: direction }),
  async ({ moduleId, dir }): Promise<CatalogResult> => {
    const mod = await moduleWithProduct(moduleId);
    if (!mod) return { error: "catalog.notFound" };
    await getDb().transaction(async (tx) => {
      const all = await tx.select({ id: s.modules.id, position: s.modules.position }).from(s.modules)
        .where(and(eq(s.modules.productId, mod.productId), mod.sectionId ? eq(s.modules.sectionId, mod.sectionId) : isNull(s.modules.sectionId)))
        .orderBy(asc(s.modules.position));
      const order = moveInList(all.map((m) => m.id), moduleId, dir);
      if (!order) return;
      // Reuse the siblings' own slots so modules of other sections keep their positions.
      const slots = all.map((m) => m.position);
      for (const [i, id] of order.entries()) await tx.update(s.modules).set({ position: slots[i]! }).where(eq(s.modules.id, id));
    });
    return { ok: true };
  },
);
