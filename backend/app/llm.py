import json

import httpx

from .config import LLM_MODEL, LLM_URL


def ask_json(system: str, user: str, schema: dict, max_tokens: int = 900) -> dict:
    """Schema-constrained call to the local OpenAI-compatible server."""
    response = httpx.post(f"{LLM_URL}/chat/completions", timeout=120, json={
        "model": LLM_MODEL,
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
        "temperature": 0, "max_tokens": max_tokens,
        "response_format": {"type": "json_schema", "json_schema": {"name": "reply", "schema": schema}},
        "chat_template_kwargs": {"enable_thinking": False},
    })
    response.raise_for_status()
    return json.loads(response.json()["choices"][0]["message"]["content"])
