import asyncio
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.config import settings
from app.db import init_db
from app.routers.ai import router as ai_router
from app.routers.announcements import router as announcements_router
from app.routers.auth import router as auth_router
from app.routers.items import router as items_router
from app.routers.notifications import router as notifications_router
from app.routers.repair import router as repair_router
from app.services.n8n_automation import (
    is_n8n_configured,
    is_n8n_pledge_configured,
    is_supabase_storage_configured,
)
from app.services.serverpod_db import dispose_serverpod_engine, is_serverpod_configured
from app.services.serverpod_sync import sync_initial_backfill_async

UPLOAD_ROOT = Path(__file__).resolve().parents[1] / "uploads"
UPLOAD_ROOT.mkdir(parents=True, exist_ok=True)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    backfill_task: asyncio.Task | None = None
    if is_serverpod_configured():
        backfill_task = asyncio.create_task(sync_initial_backfill_async())
    try:
        yield
    finally:
        if backfill_task is not None and not backfill_task.done():
            backfill_task.cancel()
        dispose_serverpod_engine()


app = FastAPI(
    title="Circular Economy Local Ecosystem API",
    version="0.2.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_origin_regex=r"https://.*\.vercel\.app",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/uploads", StaticFiles(directory=str(UPLOAD_ROOT)), name="uploads")
app.include_router(auth_router)
app.include_router(items_router)
app.include_router(repair_router)
app.include_router(announcements_router)
app.include_router(ai_router)
app.include_router(notifications_router)


@app.get("/health")
def health_check():
    return {
        "status": "ok",
        "n8n_publish_ready": is_n8n_configured(),
        "n8n_pledge_ready": is_n8n_pledge_configured(),
        "supabase_storage_ready": is_supabase_storage_configured(),
        "serverpod_ready": is_serverpod_configured(),
    }
