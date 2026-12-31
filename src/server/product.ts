import "server-only";
import { arrayContains, eq } from "drizzle-orm";
import { cache } from "react";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getDb } from "@/db";
import { products } from "@/db/schema";
import { getAdminHost, getDevProductSlug } from "@/lib/env";

export type Product = typeof products.$inferSelect;

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

const hostName = (host: string) => host.trim().toLowerCase().replace(/:\d+$/, "");

/** True only when ADMIN_HOST is set and `host` is it. */
export const isAdminHost = (host: string) => {
  const admin = getAdminHost();
  return Boolean(admin) && hostName(host) === admin;
};

// cache(): one header read per request for the root layout and the guards.
export const onAdminHost = cache(async () => isAdminHost((await headers()).get("host") ?? ""));

export async function getProductByHost(host: string): Promise<Product | null> {
  const name = hostName(host);
  const db = getDb();
  const [byHost] = await db.select().from(products).where(arrayContains(products.hosts, [name])).limit(1);
  if (byHost) return byHost;
  const slug = LOCAL_HOSTS.has(name) && process.env.NODE_ENV !== "production" ? getDevProductSlug() : undefined;
  if (!slug) return null;
  const [bySlug] = await db.select().from(products).where(eq(products.slug, slug)).limit(1);
  return bySlug ?? null;
}

export async function getProductBySlug(slug: string): Promise<Product | null> {
  const [row] = await getDb().select().from(products).where(eq(products.slug, slug)).limit(1);
  return row ?? null;
}

// cache(): layout, metadata and page share one lookup per request.
export const currentProduct = cache(async (): Promise<Product> => {
  const product = await getProductByHost((await headers()).get("host") ?? "");
  if (!product) notFound();
  return product;
});
