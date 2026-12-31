"use server";

import * as service from "@/server/catalog/uploads";
import { adminAction } from "@/server/admin/action";
export type { UploadTicket } from "@/server/catalog/uploads";

export const requestUpload = adminAction(service.requestUpload.schema, service.requestUpload.execute);
