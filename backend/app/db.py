from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4

from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
    create_engine,
    text,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, sessionmaker

from app.config import settings

SQLITE_PATH = Path(__file__).resolve().parents[1] / "looplocal.db"


class Base(DeclarativeBase):
    pass


class AppUser(Base):
    __tablename__ = "app_users"
    __table_args__ = (UniqueConstraint("username", "role", name="uq_app_users_username_role"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    username: Mapped[str] = mapped_column(String(60), nullable=False)
    role: Mapped[str] = mapped_column(String(20), nullable=False)
    full_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    business_code: Mapped[str | None] = mapped_column(String(60), nullable=True)
    password_hash: Mapped[str | None] = mapped_column(String(200), nullable=True)
    phone_verified: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )


class AppOtpChallenge(Base):
    __tablename__ = "app_otp_challenges"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    phone_e164: Mapped[str] = mapped_column(String(25), nullable=False, index=True)
    phone_digits: Mapped[str] = mapped_column(String(20), nullable=False, index=True)
    role: Mapped[str] = mapped_column(String(20), nullable=False, default="user")
    full_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    business_code: Mapped[str | None] = mapped_column(String(60), nullable=True)
    password_hash: Mapped[str] = mapped_column(String(200), nullable=False)
    otp_code: Mapped[str] = mapped_column(String(12), nullable=False)
    verify_ref: Mapped[str] = mapped_column(String(24), nullable=False, index=True)
    delivery_method: Mapped[str] = mapped_column(String(30), nullable=False, default="pending")
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="pending", index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    last_sent_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )


class AppItem(Base):
    __tablename__ = "app_items"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    seller_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("app_users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    title: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    category: Mapped[str] = mapped_column(String(60), nullable=False, default="General")
    condition: Mapped[str] = mapped_column(String(40), nullable=False, default="Good")
    is_negotiable: Mapped[bool] = mapped_column(nullable=False, default=True)
    image_url: Mapped[str] = mapped_column(Text, nullable=False)
    base_price: Mapped[float] = mapped_column(Float, nullable=False)
    current_highest_bid: Mapped[float | None] = mapped_column(Float, nullable=True)
    highest_bidder_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("app_users.id", ondelete="SET NULL"), nullable=True
    )
    bid_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="auction", index=True)
    auction_ends_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc) + timedelta(hours=24),
    )
    sold_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )


class AppBid(Base):
    __tablename__ = "app_bids"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    item_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("app_items.id", ondelete="CASCADE"), nullable=False, index=True
    )
    bidder_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("app_users.id", ondelete="CASCADE"), nullable=False
    )
    amount: Mapped[float] = mapped_column(Float, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )


class AppOffer(Base):
    __tablename__ = "app_offers"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    item_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("app_items.id", ondelete="CASCADE"), nullable=False, index=True
    )
    buyer_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("app_users.id", ondelete="CASCADE"), nullable=False
    )
    buyer_username: Mapped[str] = mapped_column(String(60), nullable=False)
    amount: Mapped[float] = mapped_column(Float, nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="pending")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )


class AppNotification(Base):
    __tablename__ = "app_notifications"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("app_users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    actor_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    actor_username: Mapped[str] = mapped_column(String(80), nullable=False, default="Someone")
    item_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("app_items.id", ondelete="CASCADE"), nullable=True, index=True
    )
    item_title: Mapped[str] = mapped_column(String(120), nullable=False, default="")
    notif_type: Mapped[str] = mapped_column(String(30), nullable=False, default="view")
    message: Mapped[str] = mapped_column(Text, nullable=False)
    buyer_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    is_read: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )


class AppChatMessage(Base):
    __tablename__ = "app_chat_messages"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    thread_key: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    item_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("app_items.id", ondelete="CASCADE"), nullable=False, index=True
    )
    seller_id: Mapped[str] = mapped_column(String(36), nullable=False, index=True)
    buyer_id: Mapped[str] = mapped_column(String(36), nullable=False, index=True)
    sender_id: Mapped[str] = mapped_column(String(36), nullable=False)
    sender_username: Mapped[str] = mapped_column(String(80), nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    offer_amount: Mapped[float | None] = mapped_column(Float, nullable=True)
    offer_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    offer_status: Mapped[str | None] = mapped_column(String(20), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )


class AppAnnouncement(Base):
    __tablename__ = "app_announcements"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    business_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("app_users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    business_name: Mapped[str] = mapped_column(String(120), nullable=False)
    title: Mapped[str] = mapped_column(String(140), nullable=False)
    category: Mapped[str] = mapped_column(String(60), nullable=False, default="Metal & Scrap")
    required_quantity: Mapped[float] = mapped_column(Float, nullable=False)
    unit: Mapped[str] = mapped_column(String(20), nullable=False, default="kg")
    fulfilled_quantity: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    image_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    offered_rate: Mapped[str | None] = mapped_column(String(60), nullable=True)
    pickup_mode: Mapped[str] = mapped_column(String(30), nullable=False, default="both")
    urgency: Mapped[str] = mapped_column(String(30), nullable=False, default="standard")
    contact_name: Mapped[str] = mapped_column(String(80), nullable=False)
    phone: Mapped[str] = mapped_column(String(30), nullable=False)
    whatsapp_number: Mapped[str] = mapped_column(String(30), nullable=False)
    address: Mapped[str] = mapped_column(Text, nullable=False)
    locality: Mapped[str] = mapped_column(String(100), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="open", index=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )


class AppPledge(Base):
    __tablename__ = "app_pledges"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    announcement_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("app_announcements.id", ondelete="CASCADE"), nullable=False, index=True
    )
    contributor_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("app_users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    contributor_name: Mapped[str] = mapped_column(String(80), nullable=False)
    phone: Mapped[str] = mapped_column(String(30), nullable=False)
    quantity: Mapped[float] = mapped_column(Float, nullable=False)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    photo_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    pickup_slot: Mapped[str | None] = mapped_column(String(120), nullable=True)
    actual_quantity: Mapped[float | None] = mapped_column(Float, nullable=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="pending")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )


class AppServerpodOutbox(Base):
    __tablename__ = "app_serverpod_outbox"
    __table_args__ = (
        UniqueConstraint("entity_type", "source_id", name="uq_serverpod_outbox_entity_source"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    entity_type: Mapped[str] = mapped_column(String(30), nullable=False)
    source_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    payload_json: Mapped[str] = mapped_column(Text, nullable=False)
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    last_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )


def _build_engine():
    db_url = (settings.database_url or "").strip()
    if db_url.startswith("postgresql://"):
        pg_url = db_url.replace("postgresql://", "postgresql+psycopg://", 1)
        try:
            pg_engine = create_engine(pg_url, connect_args={"connect_timeout": 5}, pool_pre_ping=True)
            with pg_engine.connect() as conn:
                conn.execute(text("select 1"))
            print("[db] Connected to PostgreSQL (Supabase)")
            return pg_engine
        except Exception as exc:
            print(f"[db] PostgreSQL unreachable ({exc}); falling back to local SQLite at {SQLITE_PATH}")

    sqlite_engine = create_engine(
        f"sqlite:///{SQLITE_PATH}", connect_args={"check_same_thread": False}
    )
    print(f"[db] Using local SQLite at {SQLITE_PATH}")
    return sqlite_engine


engine = _build_engine()
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)


def init_db() -> None:
    Base.metadata.create_all(bind=engine)
    # Lightweight additive column migration for existing databases
    with engine.begin() as conn:
        for ddl in (
            "alter table app_users add column full_name varchar(120)",
            "alter table app_users add column business_code varchar(60)",
            "alter table app_users add column password_hash varchar(200)",
            "alter table app_users add column phone_verified boolean not null default false",
            "alter table app_items add column condition varchar(40) not null default 'Good'",
            "alter table app_items add column is_negotiable boolean not null default true",
            "alter table app_announcements add column image_url text",
            "alter table app_pledges add column photo_url text",
            "alter table app_pledges add column pickup_slot varchar(120)",
            "alter table app_pledges add column actual_quantity float",
        ):
            try:
                conn.execute(text(ddl))
            except Exception:
                pass


def get_db():
    db: Session = SessionLocal()
    try:
        yield db
    finally:
        db.close()
