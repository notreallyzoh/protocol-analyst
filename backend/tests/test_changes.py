from app.changes import compare_sections, split_sections
from app.parse import Line


def doc(*rows):
    """(page, text) rows; a leading # marks a heading."""
    return split_sections([Line(p, t.lstrip("# "), t.startswith("#")) for p, t in rows])


FILLER = [(1, f"This sentence number {n} is the same in both versions.") for n in "abcdefgh"]
OLD = doc(*FILLER, (2, "# 5.1 Inclusion Criteria"), (2, "Patients must have ECOG Performance"), (3, "Status 0-1. Adults only."), (4, "# 6 Removed Part"), (4, "This part goes away."))


def texts(side, changed):
    return [t for c, t in side if c == changed]


def test_changed_words_pages_and_numbers():
    new = doc(*FILLER, (5, "# 5.1 Inclusion Criteria"), (5, "Patients must have ECOG Performance Status 0-2. Adults only."), (6, "# 7 New Part"), (6, "This part is new."))
    out = compare_sections(OLD, new)
    assert out["related"]
    assert [(c["kind"], c["section"]) for c in out["changes"]] == [("changed", "5.1 Inclusion Criteria"), ("removed", "6 Removed Part"), ("added", "7 New Part")]
    ecog = out["changes"][0]
    assert texts(ecog["old"], True) == ["0-1."] and texts(ecog["new"], True) == ["0-2."]
    assert (ecog["old_page"], ecog["new_page"], ecog["numbers"]) == (2, 5, True)
    assert out["changes"][1]["new"] == [] and out["changes"][2]["old"] == []


def test_layout_and_renumbering_are_not_changes():
    new = doc(*FILLER, (2, "# 5.2 Inclusion Criteria"), (2, "Patients must have ECOG"), (2, "Performance Status 0–1. Adults"), (2, "only."), (4, "# 6 Removed Part"), (4, "This part goes away."))
    assert compare_sections(OLD, new)["changes"] == []


def test_a_retitled_section_is_followed_by_its_text():
    new = doc(*FILLER, (2, "# 5.1 Who Can Join"), (2, "Patients must have ECOG Performance Status 0-1. Adults only. Written consent is needed."), (4, "# 6 Removed Part"), (4, "This part goes away."))
    (change,) = compare_sections(OLD, new)["changes"]
    assert change["was"] == "5.1 Inclusion Criteria" and change["kind"] == "changed" and change["old"] == [] and not change["numbers"]


def test_words_broken_across_lines_match():
    a = doc(*FILLER, (1, "The follow- up lasts 5 years."))
    b = doc(*FILLER, (1, "The follow-up lasts 6 years."))
    (change,) = compare_sections(a, b)["changes"]
    assert texts(change["old"], True) == ["5"] and texts(change["new"], True) == ["6"]


def test_unrelated_files_are_not_compared():
    out = compare_sections(OLD, doc((1, "A completely different study of something else."), (1, "Nothing here is shared.")))
    assert out == {"related": False, "same": 0.0, "changes": []}
