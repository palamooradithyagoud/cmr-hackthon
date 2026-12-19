-- CreateTable
CREATE TABLE "civic_issues" (
    "id" TEXT NOT NULL,
    "reporter_id" TEXT NOT NULL,
    "issue_type" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "location_label" TEXT NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "civic_issues_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "business_demands" (
    "id" TEXT NOT NULL,
    "business_name" TEXT NOT NULL,
    "material_category" TEXT NOT NULL,
    "quantity_needed_kg" DOUBLE PRECISION NOT NULL,
    "max_price_per_kg" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "location_label" TEXT NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "business_demands_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "civic_issues_status_idx" ON "civic_issues"("status");

-- CreateIndex
CREATE INDEX "business_demands_active_idx" ON "business_demands"("active");
