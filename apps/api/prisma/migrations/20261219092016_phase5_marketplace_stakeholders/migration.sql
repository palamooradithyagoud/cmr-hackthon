-- CreateTable
CREATE TABLE "stakeholder_profiles" (
    "id" TEXT NOT NULL,
    "org_name" TEXT NOT NULL,
    "stakeholder_type" TEXT NOT NULL,
    "accepted_materials" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "service_radius_km" DOUBLE PRECISION NOT NULL DEFAULT 25,
    "capacity_kg" DOUBLE PRECISION NOT NULL DEFAULT 500,
    "availability_status" TEXT NOT NULL DEFAULT 'AVAILABLE',
    "location_label" TEXT NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "verified" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stakeholder_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "listings" (
    "id" TEXT NOT NULL,
    "item_id" TEXT,
    "investigation_id" TEXT,
    "seller_id" TEXT NOT NULL,
    "listing_type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "reserve_price" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "expires_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "listings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bids_and_quotes" (
    "id" TEXT NOT NULL,
    "listing_id" TEXT NOT NULL,
    "bidder_name" TEXT NOT NULL,
    "bidder_type" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "transport_cost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "processing_cost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "net_recovery_value" DOUBLE PRECISION NOT NULL,
    "notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bids_and_quotes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "listings_seller_id_idx" ON "listings"("seller_id");

-- CreateIndex
CREATE INDEX "bids_and_quotes_listing_id_idx" ON "bids_and_quotes"("listing_id");

-- AddForeignKey
ALTER TABLE "listings" ADD CONSTRAINT "listings_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bids_and_quotes" ADD CONSTRAINT "bids_and_quotes_listing_id_fkey" FOREIGN KEY ("listing_id") REFERENCES "listings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
