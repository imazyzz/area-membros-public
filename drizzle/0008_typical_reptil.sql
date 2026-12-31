CREATE TABLE "mcp_mutation" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_id" text NOT NULL,
	"tool" text NOT NULL,
	"request_id" uuid NOT NULL,
	"input_hash" text NOT NULL,
	"result" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mcp_mutation_actor_tool_request_unique" UNIQUE("actor_id","tool","request_id")
);
--> statement-breakpoint
CREATE TABLE "mcp_asset_upload" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_id" text NOT NULL,
	"product_id" uuid NOT NULL,
	"purpose" text NOT NULL,
	"key" text,
	"mime" text,
	"size" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"completed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "revision" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "mcp_mutation" ADD CONSTRAINT "mcp_mutation_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcp_asset_upload" ADD CONSTRAINT "mcp_asset_upload_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcp_asset_upload" ADD CONSTRAINT "mcp_asset_upload_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mcp_asset_upload_actor_idx" ON "mcp_asset_upload" USING btree ("actor_id");--> statement-breakpoint
CREATE INDEX "mcp_asset_upload_product_idx" ON "mcp_asset_upload" USING btree ("product_id");--> statement-breakpoint
-- Resolve both the old and new parent so moving an entity invalidates both snapshots.
CREATE FUNCTION mcp_catalog_product_ids(table_name text, row_data jsonb) RETURNS SETOF uuid
LANGUAGE sql STABLE AS $$
  SELECT (row_data->>'product_id')::uuid
  WHERE table_name IN ('sections', 'modules', 'offerables', 'banners')
  UNION
  SELECT product_id FROM modules
  WHERE table_name = 'content_items' AND id = (row_data->>'module_id')::uuid
  UNION
  SELECT m.product_id FROM content_items i JOIN modules m ON m.id = i.module_id
  WHERE table_name = 'content_files' AND i.id = (row_data->>'item_id')::uuid
  UNION
  SELECT product_id FROM offerables
  WHERE table_name IN ('offerable_modules', 'gateway_offers') AND id = (row_data->>'offerable_id')::uuid
  UNION
  SELECT product_id FROM modules
  WHERE table_name = 'offerable_modules' AND id = (row_data->>'module_id')::uuid
$$;
--> statement-breakpoint
CREATE FUNCTION mcp_bump_catalog_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE products SET revision = revision + 1
  WHERE id IN (
    SELECT mcp_catalog_product_ids(TG_TABLE_NAME, CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE to_jsonb(OLD) END)
    UNION
    SELECT mcp_catalog_product_ids(TG_TABLE_NAME, CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE to_jsonb(NEW) END)
  );
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION mcp_bump_product_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.revision := OLD.revision + 1;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER mcp_product_revision BEFORE UPDATE ON products
FOR EACH ROW WHEN (
  (to_jsonb(OLD) - 'revision') IS DISTINCT FROM (to_jsonb(NEW) - 'revision')
) EXECUTE FUNCTION mcp_bump_product_revision();
--> statement-breakpoint
CREATE TRIGGER mcp_sections_revision AFTER INSERT OR UPDATE OR DELETE ON sections
FOR EACH ROW EXECUTE FUNCTION mcp_bump_catalog_revision();
--> statement-breakpoint
CREATE TRIGGER mcp_modules_revision AFTER INSERT OR UPDATE OR DELETE ON modules
FOR EACH ROW EXECUTE FUNCTION mcp_bump_catalog_revision();
--> statement-breakpoint
CREATE TRIGGER mcp_content_items_revision AFTER INSERT OR UPDATE OR DELETE ON content_items
FOR EACH ROW EXECUTE FUNCTION mcp_bump_catalog_revision();
--> statement-breakpoint
CREATE TRIGGER mcp_content_files_revision AFTER INSERT OR UPDATE OR DELETE ON content_files
FOR EACH ROW EXECUTE FUNCTION mcp_bump_catalog_revision();
--> statement-breakpoint
CREATE TRIGGER mcp_offerables_revision AFTER INSERT OR UPDATE OR DELETE ON offerables
FOR EACH ROW EXECUTE FUNCTION mcp_bump_catalog_revision();
--> statement-breakpoint
CREATE TRIGGER mcp_offerable_modules_revision AFTER INSERT OR UPDATE OR DELETE ON offerable_modules
FOR EACH ROW EXECUTE FUNCTION mcp_bump_catalog_revision();
--> statement-breakpoint
CREATE TRIGGER mcp_banners_revision AFTER INSERT OR UPDATE OR DELETE ON banners
FOR EACH ROW EXECUTE FUNCTION mcp_bump_catalog_revision();
--> statement-breakpoint
CREATE TRIGGER mcp_gateway_offers_revision AFTER INSERT OR UPDATE OR DELETE ON gateway_offers
FOR EACH ROW EXECUTE FUNCTION mcp_bump_catalog_revision();
