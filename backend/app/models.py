"""Embedding and reranking on CPU via ONNX, loaded from local files only."""
from functools import lru_cache
from threading import Lock

import numpy as np
import onnxruntime as ort
from tokenizers import Padding, Tokenizer, Truncation

from .config import MODELS_DIR

ort.disable_telemetry_events()
QUERY_PREFIX = "Represent this sentence for searching relevant passages: "


class OnnxModel:
    def __init__(self, name: str):
        root = MODELS_DIR / name
        self.tok = Tokenizer.from_file(str(root / "tokenizer.json")).compile()
        options = ort.SessionOptions()
        options.enable_cpu_mem_arena = False  # hand memory back after each batch instead of keeping the peak
        self.session = ort.InferenceSession(str(root / "model.onnx"), options, providers=["CPUExecutionProvider"])
        self.lock = Lock()  # one batch at a time: parallel batches multiply memory without going faster
        self.inputs = {i.name for i in self.session.get_inputs()}

    def run(self, batch):
        enc = self.tok.encode_batch(batch, truncation=Truncation(512), padding=Padding())
        feed = {
            "input_ids": np.array([e.ids for e in enc], dtype=np.int64),
            "attention_mask": np.array([e.attention_mask for e in enc], dtype=np.int64),
            "token_type_ids": np.array([e.type_ids for e in enc], dtype=np.int64),
        }
        with self.lock:
            return self.session.run(None, {k: v for k, v in feed.items() if k in self.inputs})[0]

    def run_batched(self, items, length, size: int = 8):
        """Similar lengths together keeps padding down; results come back in input order."""
        order = sorted(range(len(items)), key=lambda i: length(items[i]))
        out = [None] * len(items)
        for start in range(0, len(order), size):
            idx = order[start:start + size]
            for i, row in zip(idx, self.run([items[i] for i in idx])):
                out[i] = row
        return out


@lru_cache
def embedder() -> OnnxModel:
    return OnnxModel("bge-small")


@lru_cache
def reranker() -> OnnxModel:
    return OnnxModel("reranker")


def embed(texts: list[str]) -> np.ndarray:
    cls = np.array([row[0] for row in embedder().run_batched(texts, len)], dtype=np.float32)
    return cls / np.linalg.norm(cls, axis=1, keepdims=True)


def embed_query(text: str) -> np.ndarray:
    return embed([QUERY_PREFIX + text])[0]


def rerank_scores(query: str, passages: list[str]) -> list[float]:
    if not passages:
        return []
    return [float(row[0]) for row in reranker().run_batched([(query, p) for p in passages], lambda pair: len(pair[1]))]
