"use server";

import * as service from "@/server/catalog/content";
import { adminAction } from "@/server/admin/action";
import { refresh } from "@/server/admin/catalog-shared";

export const createSection = adminAction(service.createSection.schema, async (input, ctx) => {
  const result = await service.createSection.execute(input, ctx);
  if ("ok" in result) refresh();
  return result;
});

export const updateSection = adminAction(service.updateSection.schema, async (input, ctx) => {
  const result = await service.updateSection.execute(input, ctx);
  if ("ok" in result) refresh();
  return result;
});

export const deleteSection = adminAction(service.deleteSection.schema, async (input, ctx) => {
  const result = await service.deleteSection.execute(input, ctx);
  if ("ok" in result) refresh();
  return result;
});

export const moveSection = adminAction(service.moveSection.schema, async (input, ctx) => {
  const result = await service.moveSection.execute(input, ctx);
  if ("ok" in result) refresh();
  return result;
});

export const createModule = adminAction(service.createModule.schema, async (input, ctx) => {
  const result = await service.createModule.execute(input, ctx);
  if ("ok" in result) refresh();
  return result;
});

export const updateModule = adminAction(service.updateModule.schema, async (input, ctx) => {
  const result = await service.updateModule.execute(input, ctx);
  if ("ok" in result) refresh();
  return result;
});

export const setModuleCover = adminAction(service.setModuleCover.schema, async (input, ctx) => {
  const result = await service.setModuleCover.execute(input, ctx);
  if ("ok" in result) refresh();
  return result;
});

export const deleteModule = adminAction(service.deleteModule.schema, async (input, ctx) => {
  const result = await service.deleteModule.execute(input, ctx);
  if ("ok" in result) refresh();
  return result;
});

export const moveModule = adminAction(service.moveModule.schema, async (input, ctx) => {
  const result = await service.moveModule.execute(input, ctx);
  if ("ok" in result) refresh();
  return result;
});
