"use server";

import * as service from "@/server/catalog/popup";
import { adminAction } from "@/server/admin/action";
import { refresh } from "@/server/admin/catalog-shared";

export const savePopup = adminAction(service.savePopup.schema, async (input, ctx) => {
  const result = await service.savePopup.execute(input, ctx);
  if ("ok" in result) refresh();
  return result;
});

export const setPopupImage = adminAction(service.setPopupImage.schema, async (input, ctx) => {
  const result = await service.setPopupImage.execute(input, ctx);
  if ("ok" in result) refresh();
  return result;
});
