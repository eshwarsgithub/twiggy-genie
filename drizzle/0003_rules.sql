CREATE INDEX "tokens_user_idx" ON "tokens" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_quantity_range" CHECK ("cart_items"."quantity" between 1 and 50);--> statement-breakpoint
ALTER TABLE "dishes" ADD CONSTRAINT "dishes_veg_type_known" CHECK ("dishes"."veg_type" in ('veg', 'egg', 'nonveg'));--> statement-breakpoint
ALTER TABLE "dishes" ADD CONSTRAINT "dishes_price_positive" CHECK ("dishes"."price" > 0);--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_total_positive" CHECK ("orders"."total" > 0);--> statement-breakpoint
ALTER TABLE "tokens" ADD CONSTRAINT "tokens_kind_known" CHECK ("tokens"."kind" in ('session', 'mcp'));--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_diet_known" CHECK ("users"."diet" in ('veg', 'jain', 'eggetarian', 'nonveg'));--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_kind_known" CHECK ("users"."kind" in ('member', 'demo', 'eval'));--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_budget_positive" CHECK ("users"."default_budget" > 0);