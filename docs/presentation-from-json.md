# Presentation from JSON

Builds a presentation from slide content you supply, with no LLM involved.
Each slide names a template layout and carries a `content` object that must
satisfy that layout's JSON schema. Self-hosted equivalent of the Cloud
`from-json` flow.

## 1. Discover layouts and their schemas

```
GET /api/v1/ppt/template/{template_id}/schemas
```

`template_id` is a template id or a bundled template name (e.g. `general`).
Response:

```json
{
  "template_id": "general",
  "layouts": [
    {"id": "title_intro", "name": "...", "description": "...", "json_schema": {}}
  ]
}
```

`json_schema` is the schema the generation flow gives the LLM, except that
resolved asset URLs (`image_url`, `icon_url`, `__image_url__`, `__icon_url__`)
are not required: the server resolves them from `image_prompt` / `icon_query`.

Most bundled templates (e.g. `general`) also set `additionalProperties: false`
and list only `image_prompt` for images, so send `image_prompt`, not
`image_url`: an `image_url` is rejected with 422 unless that layout's schema
lists it. Read each layout's `json_schema` rather than assuming.

## 2. Create

```
POST /api/v1/ppt/presentation/from-json
```

| Field | Default | Notes |
|---|---|---|
| `slides[]` | required, min 1 | `{id?, layout, content, speaker_note?}` |
| `template` | `general` | template id or bundled name |
| `title` | `null` | also used as the export file name |
| `language` | `English` | |
| `export_as` | `pptx` | `pptx` or `pdf` |

Response: `{presentation_id, path, edit_path}`, the same shape as `/generate`.

Errors:

- `400`: unknown template, or more slides than `MAX_NUMBER_OF_SLIDES`.
- `422`: FastAPI validation shape (`detail: [{loc, msg, type}]`). Every problem
  across all slides is reported at once. `loc` is
  `["body", "slides", <index>, "layout" | "content", ...path]`. Covers unknown
  layouts (the message lists the valid ones), schema violations and duplicate
  slide ids.
- `500`: the failure webhook is sent, like `/generate`.

Nothing is written when validation fails. On success the completion webhook
is sent.

## Behaviour notes

- `image_prompt` / `icon_query` inside `content` are resolved to assets exactly
  as in generation (image provider, icon finder, placeholder fallback).
- The deck has no outline or structure, so it cannot be regenerated from the
  editor (`can_regenerate` is false). `include_title_slide` is `false`: you
  decide the slides.
- Not implemented: `png` export.

## Async variant

```
POST /api/v1/ppt/presentation/from-json/async
GET  /api/v1/ppt/presentation/status/{task_id}
```

Same body as `/from-json`. The template and every slide are validated before
the task is created, so a bad request fails immediately with the same 400/422
and no task is left behind. A valid request returns an `AsyncTaskModel`
(`type: "presentation.from_json"`, `status: "pending"`) right away and the
deck is built in the background.

Poll the status endpoint (the same one `generate/async` uses). While running,
`status` stays `pending` and `message` moves through `Queued for creation`,
`Fetching assets for slides` and `Exporting presentation`. Then:

- `completed`: `data` has `presentation_id`, `path`, `edit_path`,
  `created_slides`, `remaining_slides` (`0`).
- `error`: `error` holds the same body the synchronous endpoint would have
  returned (`status_code`, `detail`). A task never stays `pending` after a
  failure, including when the template cannot be resolved in the background.

`data.presentation_id` is present from the moment the task is created, so it
can be read even when the task ends in `error`. The failure/completion
webhooks fire exactly as in `/from-json`. Unlike `/from-json`, the `path`
is not rewritten to an absolute MCP link, same as `generate/async`.

Code: `utils/from_json.py` (validation), `models/create_presentation_from_json.py`,
`create_presentation_from_json` in `api/v1/ppt/endpoints/presentation.py`,
`get_template_layout_schemas` in `api/v1/ppt/endpoints/template.py`.
Tests: `servers/fastapi/tests/unit/test_from_json.py`.
