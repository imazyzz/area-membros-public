DROP INDEX "content_items_module_idx";--> statement-breakpoint
ALTER TABLE "content_items" ADD CONSTRAINT "content_items_module_position_unique" UNIQUE("module_id","position");