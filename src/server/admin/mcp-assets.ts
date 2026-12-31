"use server";

import { adminAction } from "@/server/admin/action";
import { refresh } from "@/server/admin/catalog-shared";
import {
  getMcpAssetUpload, getMcpAssetUploadSchema, prepareMcpAssetUpload,
  uploadMcpBrandAsset, uploadMcpBrandAssetSchema,
} from "@/server/mcp/assets";

export const prepareIntegrationUpload = adminAction(getMcpAssetUploadSchema, (input, { admin }) => prepareMcpAssetUpload(input, admin));
export const checkIntegrationUpload = adminAction(getMcpAssetUploadSchema, (input, { admin }) => getMcpAssetUpload(input, admin));
export const uploadIntegrationBrand = adminAction(uploadMcpBrandAssetSchema, async (input, { admin }) => {
  const data = new FormData();
  data.set("ticketId", input.ticketId);
  data.set("file", input.file);
  const result = await uploadMcpBrandAsset(data, admin);
  if ("ok" in result) refresh();
  return result;
});
