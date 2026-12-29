"""IA-1F: quantidade de slides, regras de conteúdo e número de destaque."""

from utils.content_rules import (
    SLIDE_CONTENT_RULES,
    closing_rule,
    keep_numbers_on_one_line,
    slide_count_for_content,
)
from utils.llm_calls.generate_smart_presentation import get_smart_messages


def test_auto_slide_count_follows_the_size_of_the_material():
    short = slide_count_for_content("resultados", "palavra " * 500)
    long = slide_count_for_content("resultados", "palavra " * 3000)
    assert 5 <= short < long <= 20


def test_smart_prompt_counts_cover_and_closing_and_forbids_repetition():
    messages = get_smart_messages(
        content="Resultados",
        n_slides=10,
        language="Portuguese",
        tone=None,
        verbosity=None,
        instructions=None,
        include_title_slide=True,
        include_table_of_contents=False,
        source_context="",
        community_design_context="",
    )
    prompt = str(messages[-1].content)
    assert "Generate exactly 10 total slides." in prompt
    assert closing_rule(10, True) in prompt
    assert SLIDE_CONTENT_RULES in prompt
    for rule in ("only one slide", "test data", "category name", "start at zero", "1.920"):
        assert rule in prompt


def test_headline_number_does_not_wrap():
    html = '<h2 class="text-7xl">R$ 4,82 mi</h2><p>A receita de R$ 4 mi cresceu</p><script>a > 1 < 2</script>'
    fixed = keep_numbers_on_one_line(html)
    assert ">R$&nbsp;4,82&nbsp;mi<" in fixed
    assert "A receita de R$ 4 mi cresceu" in fixed
    assert "<script>a > 1 < 2</script>" in fixed


def test_script_fechado_com_espacos_e_atributos_continua_intocado():
    html = '<script>const a = "<b>R$ 4,82 mi</b>";</script\t\n bar><p>R$ 4,82 mi</p>'
    result = keep_numbers_on_one_line(html)
    assert '<b>R$ 4,82 mi</b>' in result
    assert "<p>R$&nbsp;4,82&nbsp;mi</p>" in result
