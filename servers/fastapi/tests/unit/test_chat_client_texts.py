"""IA-1L: o que o chat de ajustes mostra ao cliente é português e sem nome técnico."""

from services.chat import context_budget, prompts
from services.chat.service import (
    NO_RESPONSE_MESSAGE,
    TOOL_LIMIT_MESSAGE,
    PresentationChatService,
)


def test_resposta_de_reserva_nao_repete_a_mensagem_da_ferramenta():
    tool_results = [
        {"ok": True, "result": {"message": "Smart slide at index 4 was replaced."}}
    ]

    assert (
        PresentationChatService._build_tool_limit_fallback(tool_results)
        == TOOL_LIMIT_MESSAGE
    )
    assert "index" not in TOOL_LIMIT_MESSAGE
    assert NO_RESPONSE_MESSAGE == "Não consegui gerar uma resposta para esse pedido."


def test_erros_do_editor_saem_em_portugues():
    for message in (
        context_budget.CONTEXT_ERROR_DETAIL,
        context_budget.TRUNCATED_ERROR_DETAIL,
    ):
        assert message.startswith(("O pedido", "A resposta"))
        assert "model" not in message and "LLM_" not in message


def test_instrucoes_proibem_nome_de_modelo_e_indice_na_resposta():
    for prompt in (
        prompts.CHAT_AI_ASSISTANT_SYSTEM_PROMPT,
        prompts.SMART_CHAT_AI_ASSISTANT_SYSTEM_PROMPT,
    ):
        assert "Never mention AI model or provider names" in prompt
