from pathlib import Path

from scanner import scan_folder


def test_scan_rejects_missing_folder(tmp_path: Path):
    missing = tmp_path / "missing"
    try:
        scan_folder(str(missing))
    except ValueError as error:
        assert "does not exist" in str(error)
    else:
        raise AssertionError("Expected missing folder to be rejected")


def test_scan_ignores_non_audio_files(tmp_path: Path):
    (tmp_path / "notes.txt").write_text("not music", encoding="utf-8")
    assert scan_folder(str(tmp_path)) == []
