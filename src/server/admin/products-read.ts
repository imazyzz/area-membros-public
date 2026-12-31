import "server-only";
import { asc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { products } from "@/db/schema";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Page reads (caller ran requireAdmin()). shortcut: unbounded list, fine for a handful of products; paginate past ~100. */
export async function listProducts() {
  return getDb().select({ id: products.id, slug: products.slug, name: products.name, hosts: products.hosts }).from(products).orderBy(asc(products.name));
}

export async function getAdminProduct(id: string) {
  if (!UUID.test(id)) return null;
  const [row] = await getDb().select().from(products).where(eq(products.id, id));
  return row ?? null;
}
