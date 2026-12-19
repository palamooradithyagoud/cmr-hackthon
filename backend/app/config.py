from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

ENV_PATH = Path(__file__).resolve().parents[1] / ".env"


class Settings(BaseSettings):
    database_url: str = ""
    jwt_secret: str = "looplocal-hackathon-dev-secret-key-change-me"
    backend_public_url: str = "http://127.0.0.1:8000"
    cors_origins: str = "http://localhost:3000"
    google_maps_api_key: str = ""
    groq_api_key: str = ""
    groq_text_model: str = "openai/gpt-oss-120b"
    groq_audio_model: str = "whisper-large-v3-turbo"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.5-flash-lite"
    nvidia_api_key: str = ""
    nvidia_model: str = "nvidia/nemotron-3.5-lightning-30b-a3b"
    whatsapp_service_url: str = "http://127.0.0.1:3001"
    whatsapp_bot_number: str = "917330602101"
    whatsapp_webhook_secret: str = "angadi-whatsapp-dev-secret"
    supabase_url: str = ""
    supabase_anon_key: str = ""
    supabase_service_role_key: str = ""
    supabase_storage_bucket: str = "item-images"
    supabase_default_seller_id: str = ""
    n8n_webhook_url: str = ""
    n8n_pledge_webhook_url: str = ""
    n8n_webhook_header_name: str = "X-Webhook-Secret"
    n8n_webhook_secret: str = ""
    n8n_webhook_timeout_seconds: float = 10.0
    serverpod_database_url: str = ""
    serverpod_sync_enabled: bool = True
    serverpod_sync_max_retries: int = 3
    serverpod_sync_retry_base_seconds: float = 1.5

    model_config = SettingsConfigDict(env_file=str(ENV_PATH), env_file_encoding="utf-8", extra="ignore")

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


settings = Settings()
