ALTER TABLE "content_files" DROP CONSTRAINT "content_files_source_check";--> statement-breakpoint
ALTER TABLE "content_items" DROP CONSTRAINT "content_items_type_check";--> statement-breakpoint
ALTER TABLE "content_files" ADD COLUMN "external_url" text;--> statement-breakpoint
ALTER TABLE "content_files" ADD CONSTRAINT "content_files_source_check" CHECK (num_nonnulls("content_files"."r2_key", "content_files"."video_url", "content_files"."external_url") = 1);--> statement-breakpoint
ALTER TABLE "content_items" ADD CONSTRAINT "content_items_type_check" CHECK ("content_items"."type" in ('pdf','audio','video','link','xlsx'));