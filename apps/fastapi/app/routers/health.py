from datetime import datetime, timezone
from fastapi import APIRouter

router = APIRouter(prefix="/api/health", tags=["health"])


@router.get("")
def get_health():
    return {
        "status": "ok",
        "platform": "CircularOS",
        "agent": "Chitti",
        "backend": "FastAPI",
        "storage": "in-memory",
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }
