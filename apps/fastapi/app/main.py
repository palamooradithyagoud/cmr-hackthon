from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from .config import settings
from .routers import health, investigations, marketplace, neighbourhood
from .services.storage import get_upload_dir

app = FastAPI(
    title="CircularOS API (Agent: Chitti)",
    version="0.1.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.CORS_ORIGIN, "http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/api/uploads", StaticFiles(directory=str(get_upload_dir())), name="uploads")

app.include_router(health.router)
app.include_router(investigations.router)
app.include_router(marketplace.router)
app.include_router(neighbourhood.router)
