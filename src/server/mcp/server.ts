import "server-only";
import { McpServer } from "@modelcontextprotocol/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { logger } from "@/lib/logger";
import type { OperationContext } from "@/server/catalog/operations";
import { createCatalogProduct, createProductSchema } from "@/server/catalog/products";
import { updateProduct } from "@/server/catalog/product-settings";
import * as content from "@/server/catalog/content";
import * as items from "@/server/catalog/items";
import * as offers from "@/server/catalog/offers";
import * as banners from "@/server/catalog/banners";
import * as popup from "@/server/catalog/popup";
import { authorizeMcpActor } from "./authorization";
import { getMcpProduct, getMcpProductSchema, listMcpProducts, listMcpProductsSchema, validateMcpProduct, validateMcpProductSchema } from "./catalog-read";
import { executeMcpMutation } from "./mutations";
import { mutationProduct } from "./mutation-product";
import { requestMcpAssetUpload, requestMcpAssetUploadSchema, getMcpAssetUpload, getMcpAssetUploadSchema, attachMcpAsset, attachMcpAssetSchema } from "./assets";
import { mcpOrigin } from "./config";

export type McpActor = NonNullable<Awaited<ReturnType<typeof authorizeMcpActor>>>;

export function createMcpServer(actor: McpActor) {
  const server = new McpServer({ name: "area-membros", version: "1.0.0" });
  const context: OperationContext = { admin: actor };

  function tool<I, O>(name: string, description: string, schema: z.ZodType<I>, execute: (input: I) => Promise<O>, write = false, destructive = false) {
    const annotations = { readOnlyHint: !write, destructiveHint: destructive, idempotentHint: true, openWorldHint: name.includes("gateway") || name.includes("asset") };
    async function run(input: I, metadata?: { requestId: string; expectedRevision?: number }) {
      if (metadata && !actor.scopes.includes("products:write")) return result({ error: "insufficient_scope", requiredScope: "products:write" });
      try {
        let value: unknown;
        if (metadata) {
          value = await executeMcpMutation({ actor, tool: name, ...metadata, input, productId: () => mutationProduct(name, input, actor.user.id) }, () => execute(input));
          if (value && typeof value === "object" && "data" in value && value.data && typeof value.data === "object") {
            value = { ...value.data, ...("revision" in value ? { revision: value.revision } : {}), ...("replayed" in value ? { replayed: value.replayed } : {}) };
          }
        } else value = await execute(input);
        if (metadata && !(value && typeof value === "object" && "error" in value)) revalidatePath("/", "layout");
        return result(value);
      } catch (error) {
        logger.error({ tool: name, actorId: actor.user.id, clientId: actor.clientId, errorType: error instanceof Error ? error.name : "unknown" }, "mcp_tool_failed");
        return result({ error: "internal_error" });
      }
    }
    if (write) {
      server.registerTool(name, { description: `${description} Writes require a UUID requestId (reuse it on retry) and the product expectedRevision from get_product.`, annotations,
        inputSchema: z.strictObject({ requestId: z.uuid(), expectedRevision: z.number().int().positive().optional(), input: schema }),
      }, ({ input, ...metadata }) => run(input, metadata));
    } else server.registerTool(name, { description, annotations, inputSchema: schema }, (input) => run(input));
  }
  function mutation<I, O>(name: string, description: string, operation: { schema: z.ZodType<I>; execute: (input: I, ctx: OperationContext) => Promise<O> }) {
    tool(name, description, operation.schema, (input) => operation.execute(input, context), true);
  }

  tool("list_products", "List products with a cursor. No buyer data is exposed.", listMcpProductsSchema, listMcpProducts);
  tool("get_product", "Read one product section. Paginate collections before editing; preserve fields you did not intend to change.", getMcpProductSchema, getMcpProduct);
  tool("validate_product_setup", "Report missing configuration and files. DNS, SMTP and checkout delivery are not verified by this report.", validateMcpProductSchema, validateMcpProduct);
  tool("create_product", "Create a product without public hosts or brand assets. Supply a unique slug and accessible colors. A duplicate slug is a conflict, not a second product.", createProductSchema, async (input) => {
    const created = await createCatalogProduct(input, actor.user.id);
    return "id" in created && created.id ? { ...created, adminUrl: `${mcpOrigin()}/admin/produtos/${created.id}` } : created;
  }, true);
  mutation("update_product", "Replace product settings with the supplied complete values. Hosts may make this product publicly reachable. Read existing values first.", updateProduct);
  mutation("create_offerable", "Create a locally sellable deliverable. Does not create an external checkout offer.", offers.createOfferable);
  mutation("update_offerable", "Edit a deliverable. Purchased deliverables retain their existing access rules.", offers.updateOfferable);
  mutation("create_section", "Create a section with localized title (pt-BR required).", content.createSection);
  mutation("update_section", "Update a section title.", content.updateSection);
  mutation("move_section", "Move a section up or down within its product.", content.moveSection);
  mutation("create_module", "Create a standard module. Configure access rules with update_module next.", content.createModule);
  mutation("update_module", "Replace module settings and access links. Read existing values first; changes affect existing members immediately.", content.updateModule);
  mutation("move_module", "Move a module within its section.", content.moveModule);
  mutation("create_item", "Create an audio, PDF, Excel spreadsheet (xlsx), video or external link lesson; its media or URL is attached separately.", items.createItem);
  mutation("move_item", "Move a lesson within its module.", items.moveItem);
  mutation("set_item_link", "Attach an https external link to a link lesson in one locale.", items.setItemLink);
  mutation("set_item_video", "Attach a supported YouTube, Vimeo or Panda Video link to a lesson in one locale.", items.setItemVideo);
  tool("update_item", "Update a lesson. Changing its type removes existing file links: obtain explicit user approval before setting confirmFileRemoval=true.",
    items.updateItem.schema.and(z.object({ confirmFileRemoval: z.boolean().default(false) })), async (input) => {
      return items.updateItem.execute(input, { ...context, allowFileRemoval: input.confirmFileRemoval });
    }, true, true);
  mutation("create_banner", "Create a banner from an uploaded, verified image key. Configure desktop and optional mobile images.", banners.createBanner);
  mutation("update_banner", "Update banner settings, preserving fields read from the existing banner.", banners.updateBanner);
  mutation("move_banner", "Move a banner within its product.", banners.moveBanner);
  mutation("save_popup", "Save pop-up text, link and visibility, preserving its image. Changes are visible to existing members.", popup.savePopup);
  tool("list_gateway_offers", "List real Cakto offers using server credentials. Does not create offers or purchases.", offers.fetchCaktoOffers.schema, (input) => offers.fetchCaktoOffers.execute(input, context));
  mutation("link_gateway_offer", "Link an existing Cakto offer ID to a deliverable, language and checkout URL.", offers.linkGatewayOffer);
  tool("request_asset_upload", "Request a short-lived direct PUT upload or an authenticated upload page. Never claim the file is ready until get_asset_upload reports uploaded/completed.", requestMcpAssetUploadSchema, (input) => requestMcpAssetUpload(input, actor), true);
  tool("get_asset_upload", "Read an upload ticket status. Does not return a permanent file URL.", getMcpAssetUploadSchema, (input) => getMcpAssetUpload(input, actor));
  tool("attach_asset", "Verify and attach the uploaded file to a lesson (pdf, audio or xlsx), module cover, banner/mobile image or pop-up. Branding is finalized on the upload page.", attachMcpAssetSchema, (input) => attachMcpAsset(input, actor), true);
  return { server, tool };
}

function result(value: unknown) {
  const data = value && typeof value === "object" ? value as Record<string, unknown> : { value };
  return { content: [{ type: "text" as const, text: JSON.stringify(data) }], structuredContent: data, isError: "error" in data };
}
