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

UPLOAD_ROOT = Path(__file__).resolve().parents[1] / "uploads"
UPLOAD_ROOT.mkdir(parents=True, exist_ok=True)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    yield


app = FastAPI(
    title="Circular Economy Local Ecosystem API",
    version="0.2.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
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
    return {"status": "ok"}
