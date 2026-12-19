-- CreateTable
CREATE TABLE "collection_requests" (
    "id" TEXT NOT NULL,
    "item_id" TEXT NOT NULL,
    "investigation_id" TEXT,
    "requester_id" TEXT NOT NULL,
    "collector_name" TEXT NOT NULL,
    "pickup_location" TEXT NOT NULL,
    "scheduled_window" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SCHEDULED',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "collection_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "material_passports" (
    "id" TEXT NOT NULL,
    "passport_code" TEXT NOT NULL,
    "item_id" TEXT NOT NULL,
    "investigation_id" TEXT,
    "collection_request_id" TEXT,
    "origin_user_id" TEXT NOT NULL,
    "composition_json" JSONB NOT NULL,
    "condition_history_json" JSONB NOT NULL,
    "ownership_chain_json" JSONB NOT NULL,
    "recovery_outcome" TEXT,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "material_passports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "verification_evidences" (
    "id" TEXT NOT NULL,
    "passport_id" TEXT NOT NULL,
    "uploaded_by_id" TEXT NOT NULL,
    "evidence_type" TEXT NOT NULL,
    "file_url" TEXT,
    "notes" TEXT NOT NULL,
    "verified" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "verification_evidences_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "collection_requests_requester_id_idx" ON "collection_requests"("requester_id");

-- CreateIndex
CREATE INDEX "collection_requests_investigation_id_idx" ON "collection_requests"("investigation_id");

-- CreateIndex
CREATE UNIQUE INDEX "material_passports_passport_code_key" ON "material_passports"("passport_code");

-- CreateIndex
CREATE UNIQUE INDEX "material_passports_collection_request_id_key" ON "material_passports"("collection_request_id");

-- CreateIndex
CREATE INDEX "material_passports_origin_user_id_idx" ON "material_passports"("origin_user_id");

-- CreateIndex
CREATE INDEX "material_passports_investigation_id_idx" ON "material_passports"("investigation_id");

-- CreateIndex
CREATE INDEX "verification_evidences_passport_id_idx" ON "verification_evidences"("passport_id");

-- AddForeignKey
ALTER TABLE "material_passports" ADD CONSTRAINT "material_passports_collection_request_id_fkey" FOREIGN KEY ("collection_request_id") REFERENCES "collection_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "verification_evidences" ADD CONSTRAINT "verification_evidences_passport_id_fkey" FOREIGN KEY ("passport_id") REFERENCES "material_passports"("id") ON DELETE CASCADE ON UPDATE CASCADE;
