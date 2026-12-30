import os
from pathlib import Path

DATABASE_URL = os.getenv("DATABASE_URL", "postgresql://analyst:local-dev-only@localhost:5432/analyst")
LLM_URL = os.getenv("LLM_URL", "http://localhost:8000/v1")
LLM_MODEL = os.getenv("LLM_MODEL", "qwen3-4b")
MODELS_DIR = Path(os.getenv("MODELS_DIR", "models"))
PDF_DIR = Path(os.getenv("PDF_DIR", "data/pdfs"))
UPLOAD_DIR = Path(os.getenv("UPLOAD_DIR", "data/uploads"))
TOP_K = int(os.getenv("TOP_K", "6"))
