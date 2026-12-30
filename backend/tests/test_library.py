import pymupdf
import pytest

from app.library import Rejected, check_pdf, make_id
from app.pages import locate, render


def make_pdf(*pages: str, **save) -> bytes:
    doc = pymupdf.open()
    for text in pages:
        doc.new_page().insert_textbox((72, 72, 400, 700), text)
    return doc.tobytes(**save)


BODY = "A maximum of 50 patients will be accrued to this trial, and progression-free survival is the primary endpoint. " * 3


def test_quote_is_boxed_on_the_right_page(tmp_path):
    path = tmp_path / "x.pdf"
    path.write_bytes(make_pdf("Nothing relevant here.", "Before.\n" + BODY))
    out = locate(path, "50 patients will be accrued to this trial, and progression-free survival", 1, 2)
    assert out["page"] == 2 and len(out["boxes"]) == 2  # the quote wraps onto a second line
    assert all(0 < b["x"] < 1 and 0 < b["y"] < 1 and b["w"] > 0 and b["h"] > 0 for b in out["boxes"])
    assert locate(path, "sixty patients", 1, 2) == {"page": 1, "boxes": []}
    assert render(path, 2)[:2] == b"\xff\xd8" and render(path, 3) is None


@pytest.mark.parametrize("data,reason", [
    (b"hello", "isn't a PDF"),
    (b"%PDF-1.7 broken", "damaged|no readable text"),
    (make_pdf(""), "no readable text"),
    (make_pdf(BODY, encryption=pymupdf.PDF_ENCRYPT_AES_256, user_pw="x", owner_pw="y"), "password"),
])
def test_unusable_uploads_are_refused_with_a_reason(data, reason):
    with pytest.raises(Rejected, match=reason):
        check_pdf(data)


def test_good_upload_and_ids():
    data = make_pdf(BODY)
    assert check_pdf(data) == 1
    assert make_id("Prot_nct01234567_v2.pdf", data) == "NCT01234567"
    assert make_id("../../etc/passwd", data).startswith("DOC-")


def test_another_version_of_a_trial_gets_its_own_id():
    assert make_id("NCT01234567_v2.pdf", b"x", {"NCT01234567"}) == "NCT01234567-v2"
    assert make_id("NCT01234567_v3.pdf", b"x", {"NCT01234567", "NCT01234567-v2"}) == "NCT01234567-v3"
