import numpy as np
import pytest

from app.config import MODELS_DIR
from app.models import embed, embed_query, rerank_scores

pytestmark = pytest.mark.skipif(not (MODELS_DIR / "bge-small/model.onnx").exists(), reason="models not downloaded")
RIGHT = "Patients must have an ECOG performance status of 0 to 1."
WRONG = "Study drug is stored in a refrigerator at 2 to 8 degrees."


def test_relevant_passage_scores_higher():
    question = "What performance status is needed to join the trial?"
    right, wrong = embed([RIGHT, WRONG]) @ embed_query(question)
    assert right > wrong
    a, b = rerank_scores(question, [RIGHT, WRONG])
    assert a > b


def test_batching_and_long_text_do_not_change_vectors():
    texts = [RIGHT, WRONG, "dose " * 2000]
    together = embed(texts)
    assert np.allclose(together, np.vstack([embed([t]) for t in texts]), atol=1e-3)
    assert np.allclose(np.linalg.norm(together, axis=1), 1, atol=1e-5)


def test_reranking_keeps_input_order_across_batches():
    passages = [f"{'Filler sentence. ' * (i % 7)}{WRONG}" for i in range(20)]
    passages[13] = RIGHT
    scores = rerank_scores("What performance status is needed to join the trial?", passages)
    assert len(scores) == 20 and max(range(20), key=scores.__getitem__) == 13
