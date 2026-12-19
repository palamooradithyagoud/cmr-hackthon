from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import CurrentUser, create_access_token, get_current_user
from app.config import settings
from app.db import AppUser, get_db, init_db
from app.routers.ai import router as ai_router
from app.routers.announcements import router as announcements_router
from app.routers.items import router as items_router
from app.routers.notifications import router as notifications_router
from app.routers.repair import router as repair_router
from app.schemas import LoginRequest, LoginResponse, UserOut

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
app.include_router(items_router)
app.include_router(repair_router)
app.include_router(announcements_router)
app.include_router(ai_router)
app.include_router(notifications_router)


@app.get("/health")
def health_check():
    return {"status": "ok"}


@app.post("/api/auth/login", response_model=LoginResponse)
def login_with_username(body: LoginRequest, db: Session = Depends(get_db)):
    username = body.username.strip()
    role = body.role

    user = db.scalar(
        select(AppUser).where(AppUser.username == username, AppUser.role == role)
    )
    if user is None:
        user = AppUser(username=username, role=role)
        db.add(user)
        db.commit()
        db.refresh(user)

    token = create_access_token(user_id=user.id, username=user.username, role=user.role)
    return LoginResponse(
        access_token=token,
        user=UserOut(id=user.id, username=user.username, role=user.role),
    )


@app.get("/api/auth/me", response_model=UserOut)
def get_me(user: CurrentUser = Depends(get_current_user)):
    return UserOut(id=user.id, username=user.username, role=user.role)
