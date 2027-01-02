import asyncio
from types import SimpleNamespace

from services import reviewer
from services.billing.enforcement import _BILLABLE_PATTERNS

SOURCES = [
    ("relatorio.docx", "Arujá atingiu 84% da meta. Receita de 1.250 mil em 2026."),
    ("planilha.xlsx", "Arujá | 0.82\nReceita | 1250"),
]


def _slide(**content):
    return SimpleNamespace(content=content, html_content=None)


def _presentation(**extra):
    base = {"n_slides": 2, "theme": None, "content": "Resultados", "instructions": None}
    return SimpleNamespace(file_paths=["a", "b"], **{**base, **extra})


def _run(monkeypatch, slides, answer, presentation=None, sources=SOURCES):
    async def load(_paths):
        return sources

    async def ask(*_args):
        return answer

    monkeypatch.setattr(reviewer, "load_sources", load)
    monkeypatch.setattr(reviewer, "_ask_model", ask)
    return asyncio.run(
        reviewer.review_presentation(presentation or _presentation(), slides)
    )


def test_counts_numbers_and_reports_the_confirmed_difference(monkeypatch):
    slides = [
        _slide(title="Arujá: 84%", body="Receita de 1.250 mil em 2026", __image_url__="/x/999.png"),
        _slide(items=["1", "Crescimento de 37%"]),
    ]
    answer = {
        "differences": [
            {"item": "Arujá", "values": [
                {"file": "relatorio.docx", "value": "84%"},
                {"file": "planilha.xlsx", "value": "82%"},
            ]},
            # Inventada pela IA: 91% não está no arquivo.
            {"item": "Santos", "values": [
                {"file": "relatorio.docx", "value": "91%"},
                {"file": "planilha.xlsx", "value": "82%"},
            ]},
        ],
        "unsupported": [],
    }

    result = _run(monkeypatch, slides, answer)

    assert result["numbers"] == {"checked": 4, "missing": ["37%"]}
    assert [d["item"] for d in result["differences"]] == ["Arujá"]
    assert result["differences"][0]["used"] == "84%"
    assert result["slides"] == {"requested": 2, "delivered": 2, "closing": False}


def test_without_files_only_slide_count_is_checked(monkeypatch):
    presentation = _presentation(theme={"source": "brand_kit"})
    presentation.file_paths = None

    result = _run(monkeypatch, [_slide(t="50%")] * 3, {}, presentation=presentation)

    assert result["numbers"] is None and result["differences"] is None
    assert result["slides"] == {"requested": 2, "delivered": 3, "closing": True}


def test_lost_attachments_are_declared_instead_of_checked(monkeypatch):
    result = _run(monkeypatch, [_slide(t="50%")], {}, sources=[])

    assert result["files_unavailable"] is True and result["numbers"] is None


def test_names_and_flag(monkeypatch):
    assert reviewer.source_name("/tmp/u/x/relatorio.docx.txt") == "relatorio.docx"
    assert reviewer.source_name("/tmp/u/x/notas.txt") == "notas.txt"
    monkeypatch.delenv("PRESENTON_REVIEWER", raising=False)
    assert reviewer.is_reviewer_enabled() is False
    monkeypatch.setenv("PRESENTON_REVIEWER", "1")
    assert reviewer.is_reviewer_enabled() is True


def test_review_route_is_blocked_without_credits_but_status_is_not():
    def billable(path):
        return any(p.match(path) for p in _BILLABLE_PATTERNS)

    assert billable("/api/v1/ppt/review/91688d0d-db90-42d8-aad2-8042083573c0")
    assert not billable("/api/v1/ppt/review/status")


def test_response_schema_is_accepted_by_strict_providers():
    schema = reviewer._ReviewAnswer.model_json_schema()
    for node in [schema, *schema["$defs"].values()]:
        assert node["additionalProperties"] is False
        assert sorted(node["required"]) == sorted(node["properties"])


def test_review_records_usage_without_charging():
    from services.billing import metering
    from services.billing.enforcement import is_billable_path

    def record():
        return metering.UsageRecord(
            kind="llm", owner_id=None, provider="anthropic", model="m",
            input_tokens=9000, output_tokens=1000,
        )

    with metering.free_of_charge():
        free = record()
    assert free.credits == 0 and free.input_tokens == 9000
    assert record().credits > 0
    assert not is_billable_path("/api/v1/ppt/review/00000000-0000-0000-0000-000000000000")
