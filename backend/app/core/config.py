from functools import lru_cache
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# Só para desenvolvimento. O HS256 pede uma chave de pelo menos 32 bytes (RFC 7518).
DEFAULT_SECRET_KEY = "dev-only-change-me-before-production-moschos"
SECRET_KEY_MIN_BYTES = 32


class Settings(BaseSettings):
    app_name: str = "Mo$chos Pecuária API"
    environment: str = "development"
    database_url: str = "postgresql+psycopg://moschos:moschos@localhost:5432/moschos"
    secret_key: str = DEFAULT_SECRET_KEY
    access_token_minutes: int = 15
    refresh_token_days: int = 7
    frontend_origins: str = "http://localhost:5173,http://localhost:4173"
    # Fotos das notas: diretório privado, fora de qualquer pasta pública (ADR 0006).
    upload_dir: str = "uploads"
    # "local" grava em UPLOAD_DIR; "database" grava no PostgreSQL (hospedagem sem disco, ADR 0008).
    photo_storage: Literal["local", "database"] = "local"
    # O front-end reduz a foto antes do envio (RNF07); o limite barra arquivos fora do comum.
    foto_max_bytes: int = 8 * 1024 * 1024
    # Fuso das datas de negócio ("hoje"): o produtor está no Brasil (app/core/datas.py).
    fuso_horario: str = "America/Sao_Paulo"

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    @field_validator("fuso_horario")
    @classmethod
    def require_known_time_zone(cls, fuso: str) -> str:
        try:
            ZoneInfo(fuso)
        except (ZoneInfoNotFoundError, ValueError) as erro:
            raise ValueError(f"Fuso horário desconhecido: {fuso}.") from erro
        return fuso

    @model_validator(mode="after")
    def require_secret_key_outside_development(self) -> "Settings":
        if self.environment != "development":
            if self.secret_key == DEFAULT_SECRET_KEY:
                raise ValueError("Defina SECRET_KEY fora do ambiente de desenvolvimento.")
            if len(self.secret_key.encode()) < SECRET_KEY_MIN_BYTES:
                raise ValueError("SECRET_KEY precisa ter pelo menos 32 bytes.")
        return self

    @property
    def cookie_secure(self) -> bool:
        """Cookie só por HTTPS fora do desenvolvimento (ADR 0001)."""
        return self.environment != "development"

    @property
    def cors_origins(self) -> list[str]:
        return [origin.strip() for origin in self.frontend_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
