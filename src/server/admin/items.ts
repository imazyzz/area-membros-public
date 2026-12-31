"use server";

import * as service from "@/server/catalog/items";
import { adminAction } from "@/server/admin/action";
import { refresh } from "@/server/admin/catalog-shared";

export const createItem = adminAction(service.createItem.schema, async (input, ctx) => {
  const result = await service.createItem.execute(input, ctx);
  if ("ok" in result) refresh();
  return result;
});

export const updateItem = adminAction(service.updateItem.schema, async (input, ctx) => {
  const result = await service.updateItem.execute(input, ctx);
  if ("ok" in result) refresh();
  return result;
});

export const deleteItem = adminAction(service.deleteItem.schema, async (input, ctx) => {
  const result = await service.deleteItem.execute(input, ctx);
  if ("ok" in result) refresh();
  return result;
});

export const moveItem = adminAction(service.moveItem.schema, async (input, ctx) => {
  const result = await service.moveItem.execute(input, ctx);
  if ("ok" in result) refresh();
  return result;
});

export const setItemFile = adminAction(service.setItemFile.schema, async (input, ctx) => {
  const result = await service.setItemFile.execute(input, ctx);
  if ("ok" in result) refresh();
  return result;
});

export const setItemVideo = adminAction(service.setItemVideo.schema, async (input, ctx) => {
  const result = await service.setItemVideo.execute(input, ctx);
  if ("ok" in result) refresh();
  return result;
});

export const clearItemFile = adminAction(service.clearItemFile.schema, async (input, ctx) => {
  const result = await service.clearItemFile.execute(input, ctx);
  if ("ok" in result) refresh();
  return result;
});

export const setItemLink = adminAction(service.setItemLink.schema, async (input, ctx) => {
  const result = await service.setItemLink.execute(input, ctx);
  if ("ok" in result) refresh();
  return result;
});
