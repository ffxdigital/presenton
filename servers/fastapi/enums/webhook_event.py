from enum import Enum


class WebhookEvent(str, Enum):
    PRESENTATION_GENERATION_COMPLETED = "presentation.generation.completed"
    PRESENTATION_GENERATION_FAILED = "presentation.generation.failed"
    CREDITS_LOW = "credits.low"
    CREDITS_EXHAUSTED = "credits.exhausted"
