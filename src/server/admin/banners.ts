"use server";

import * as service from "@/server/catalog/banners";
import { adminAction } from "@/server/admin/action";
import { refresh } from "@/server/admin/catalog-shared";

export const createBanner = adminAction(service.createBanner.schema, async (input, ctx) => {
  const result = await service.createBanner.execute(input, ctx);
  if ("ok" in result) refresh();
  return result;
});

export const updateBanner = adminAction(service.updateBanner.schema, async (input, ctx) => {
  const result = await service.updateBanner.execute(input, ctx);
  if ("ok" in result) refresh();
  return result;
});

export const deleteBanner = adminAction(service.deleteBanner.schema, async (input, ctx) => {
  const result = await service.deleteBanner.execute(input, ctx);
  if ("ok" in result) refresh();
  return result;
});

export const moveBanner = adminAction(service.moveBanner.schema, async (input, ctx) => {
  const result = await service.moveBanner.execute(input, ctx);
  if ("ok" in result) refresh();
  return result;
});
