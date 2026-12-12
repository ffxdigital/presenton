import asyncio
import logging
from unittest.mock import AsyncMock

import pytest

from services import export_task_service
from services.export_task_service import summarize_render_check


def _service(monkeypatch, response):
    # Estes testes são do render-check: a flag de fontes embutidas, ligada no ambiente
    # (container de homologação), tentaria embutir fontes de um arquivo que não existe.
    monkeypatch.delenv("PRESENTON_EMBED_FONTS", raising=False)
    monkeypatch.delenv("PRESENTON_TEXT_SLACK", raising=False)
    service = object.__new__(export_task_service.ExportTaskService)
    monkeypatch.setattr(service, "_run_task", AsyncMock(return_value=response))
    monkeypatch.setattr(service, "_resolve_output_path", lambda data: "/exports/deck.pptx")
    monkeypatch.setattr(service, "_move_export_to_owner", lambda path: path)
    monkeypatch.setattr(service, "_ensure_output_readable", lambda path: None)
    return service


RAW_ISSUES = {
    "status": "issues",
    "issueCount": 3,
    "slides": [
        {"index": 1, "issues": []},
        {
            "index": 2,
            "issues": [
                {"kind": "content-clipped", "element": "p.x", "text": "TEXTO CONFIDENCIAL"},
                {"kind": "content-clipped", "element": "div", "text": "outro"},
            ],
        },
    ],
    "fonts": {"loaded": ["Poppins"], "failed": ["Inter"]},
}


def test_summary_keeps_counts_and_drops_user_content():
    summary = summarize_render_check(RAW_ISSUES)
    assert summary == {
        "status": "issues",
        "issue_count": 3,
        "slides": [{"index": 2, "issues": {"content-clipped": 2}}],
        "failed_fonts": ["Inter"],
    }
    assert "CONFIDENCIAL" not in repr(summary)


@pytest.mark.parametrize("raw", [None, "ok", [], {}, {"status": "weird"}, {"status": 3}])
def test_summary_ignores_missing_or_invalid_reports(raw):
    assert summarize_render_check(raw) is None


def test_summary_tolerates_malformed_slides_and_counts():
    summary = summarize_render_check(
        {"status": "ok", "issueCount": "x", "slides": ["a", {"issues": [1, {"kind": 5}]}], "fonts": []}
    )
    assert summary == {"status": "ok", "issue_count": 0, "slides": [], "failed_fonts": []}


def test_export_result_carries_render_check_and_warns_without_content(monkeypatch, caplog):
    service = _service(monkeypatch, {"filePath": "/x", "render_check": RAW_ISSUES})
    with caplog.at_level(logging.WARNING, logger=export_task_service.LOGGER.name):
        result = asyncio.run(service.export_from_url("https://h/pdf-maker", "Deck", "pptx"))
    assert result.path == "/exports/deck.pptx"
    assert result.render_check["status"] == "issues"
    warning = [r.getMessage() for r in caplog.records if r.levelno == logging.WARNING]
    assert len(warning) == 1 and "render_check" in warning[0]
    assert "CONFIDENCIAL" not in warning[0]


def test_export_without_render_check_is_unchanged(monkeypatch, caplog):
    service = _service(monkeypatch, {"filePath": "/x"})
    with caplog.at_level(logging.WARNING, logger=export_task_service.LOGGER.name):
        result = asyncio.run(service.export_from_url("https://h/pdf-maker", "Deck", "pdf"))
    assert result.render_check is None
    assert not [r for r in caplog.records if r.levelno == logging.WARNING]


def test_clean_report_does_not_warn(monkeypatch, caplog):
    service = _service(monkeypatch, {"render_check": {"status": "ok", "slides": [], "issueCount": 0}})
    with caplog.at_level(logging.WARNING, logger=export_task_service.LOGGER.name):
        result = asyncio.run(service.export_from_url("https://h/pdf-maker", "Deck", "pptx"))
    assert result.render_check["status"] == "ok"
    assert not [r for r in caplog.records if r.levelno == logging.WARNING]
