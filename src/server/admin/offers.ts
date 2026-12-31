"use server";

import * as service from "@/server/catalog/offers";
import { adminAction } from "@/server/admin/action";
import { refresh } from "@/server/admin/catalog-shared";

export type { FetchedOffer } from "@/server/catalog/offers";

export const createOfferable = adminAction(service.createOfferable.schema, async (input, ctx) => {
  const result = await service.createOfferable.execute(input, ctx);
  if ("ok" in result) refresh();
  return result;
});

export const deleteOfferable = adminAction(service.deleteOfferable.schema, async (input, ctx) => {
  const result = await service.deleteOfferable.execute(input, ctx);
  if ("ok" in result) refresh();
  return result;
});

export const linkGatewayOffer = adminAction(service.linkGatewayOffer.schema, async (input, ctx) => {
  const result = await service.linkGatewayOffer.execute(input, ctx);
  if ("ok" in result) refresh();
  return result;
});

export const unlinkGatewayOffer = adminAction(service.unlinkGatewayOffer.schema, async (input, ctx) => {
  const result = await service.unlinkGatewayOffer.execute(input, ctx);
  if ("ok" in result) refresh();
  return result;
});

export const fetchCaktoOffers = adminAction(service.fetchCaktoOffers.schema, service.fetchCaktoOffers.execute);

export const updateOfferable = adminAction(service.updateOfferable.schema, async (input, ctx) => {
  const result = await service.updateOfferable.execute(input, ctx);
  if ("ok" in result) refresh();
  return result;
});
