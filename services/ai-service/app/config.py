from __future__ import annotations

import os
import shutil
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


def resolve_env_files(config_file: Path | None = None) -> tuple[str, ...]:
    """Build dotenv paths safely when flattened inside Docker (/app/app/config.py)."""
    parents = (config_file or Path(__file__)).resolve().parents
    files: list[str] = []
    if len(parents) > 3:
        files.append(str(parents[3] / ".env"))
    files.append(".env")
    return tuple(files)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=resolve_env_files(),
        extra="ignore",
    )

    ai_service_host: str = "0.0.0.0"
    ai_service_port: int = 8000
    ffmpeg_path: str = "ffmpeg"
    whisper_model_size: str = "base"
    whisper_device: str = "cpu"
    openai_api_key: str = ""
    gemini_api_key: str = ""

    @property
    def llm_configured(self) -> bool:
        return bool(self.gemini_api_key.strip() or self.openai_api_key.strip())

    @property
    def llm_provider(self) -> str:
        if self.gemini_api_key.strip():
            return "gemini"
        if self.openai_api_key.strip():
            return "openai"
        return "local-fallback"

    def resolve_ffmpeg(self) -> str | None:
        direct = shutil.which(self.ffmpeg_path)
        if direct:
            return direct
        if os.path.isabs(self.ffmpeg_path) and os.path.exists(self.ffmpeg_path):
            return self.ffmpeg_path
        local_app_data = os.environ.get("LOCALAPPDATA", "")
        if local_app_data:
            winget_dir = Path(local_app_data) / "Microsoft" / "WinGet" / "Packages"
            if winget_dir.exists():
                for candidate in winget_dir.rglob("ffmpeg.exe"):
                    return str(candidate)
        return None


settings = Settings()
