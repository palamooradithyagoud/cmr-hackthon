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

    model_config = SettingsConfigDict(env_file=str(ENV_PATH), env_file_encoding="utf-8", extra="ignore")

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


settings = Settings()
