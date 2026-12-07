import uuid
from typing import Any, List, Literal, Optional

from pydantic import BaseModel, Field


class FromJsonSlide(BaseModel):
    id: Optional[uuid.UUID] = Field(
        default=None, description="Optional slide id; generated when omitted"
    )
    layout: str = Field(
        description="Layout id from GET /api/v1/ppt/template/{id}/schemas"
    )
    content: dict[str, Any] = Field(
        description="Slide content; must satisfy the layout's json_schema"
    )
    speaker_note: Optional[str] = None


class CreatePresentationFromJsonRequest(BaseModel):
    title: Optional[str] = None
    language: str = "English"
    template: str = Field(
        default="general", description="Template id or bundled template name"
    )
    slides: List[FromJsonSlide] = Field(min_length=1)
    export_as: Literal["pptx", "pdf"] = "pptx"
    use_brand_kit: bool = Field(
        default=True,
        description="Apply the user's brand kit theme and font when enabled",
    )


class TemplateLayoutSchema(BaseModel):
    id: str
    name: Optional[str] = None
    description: Optional[str] = None
    json_schema: dict[str, Any]


class TemplateLayoutSchemasResponse(BaseModel):
    template_id: str
    layouts: List[TemplateLayoutSchema]
