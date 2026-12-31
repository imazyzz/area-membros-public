"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { adminAction } from "@/server/admin/action";
import * as service from "@/server/catalog/product-settings";
import { createCatalogProduct, createProductSchema } from "@/server/catalog/products";

export type { ProductField, ProductResult } from "@/server/catalog/product-settings";

export const createProduct = adminAction(createProductSchema, async (input, { admin }) => {
  const result = await createCatalogProduct(input, admin.user.id);
  if ("ok" in result) revalidatePath("/admin");
  return result;
});

export const updateProduct = adminAction(service.updateProduct.schema, async (input, ctx) => {
  const result = await service.updateProduct.execute(input, { ...ctx, currentHost: (await headers()).get("host") ?? "" });
  if ("ok" in result) revalidatePath("/", "layout");
  return result;
});

export const uploadBrandAsset = adminAction(service.uploadBrandAsset.schema, async (input, ctx) => {
  const result = await service.uploadBrandAsset.execute(input, ctx);
  if ("ok" in result) revalidatePath("/", "layout");
  return result;
});
