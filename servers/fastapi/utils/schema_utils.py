import re
from copy import deepcopy
from typing import Any, List

from jsonschema.exceptions import ValidationError
from jsonschema.validators import extend, validator_for
from openai import NOT_GIVEN

from utils.dict_utils import (
    get_dict_paths_with_key,
    get_dict_at_path,
    has_more_than_n_keys,
)

supported_string_formats = [
    "date-time",
    "time",
    "date",
    "duration",
    "email",
    "hostname",
    "ipv4",
    "ipv6",
    "uuid",
]


# Os nomes de propriedade vêm dos nomes dos elementos do template, que podem ter
# espaço ou acento ("Group 6"). A Anthropic só aceita este padrão e responde 400.
# A troca vale só na ida ao provedor: o conteúdo volta com os nomes originais.
_PROPERTY_NAME_REJECTED_RE = re.compile(r"[^a-zA-Z0-9_.-]+")
_PROPERTY_NAME_MAX_LENGTH = 64


def _safe_property_names(names: List[str]) -> dict[str, str]:
    """Mapa nome original -> nome aceito, sem colisão dentro do mesmo objeto."""

    safe = {
        name: _PROPERTY_NAME_REJECTED_RE.sub("_", name)[:_PROPERTY_NAME_MAX_LENGTH] or "_"
        for name in names
    }
    taken = {name for name, renamed in safe.items() if name == renamed}
    for name, renamed in safe.items():
        if name == renamed:
            continue
        candidate, position = renamed, 1
        while candidate in taken:
            position += 1
            suffix = f"_{position}"
            candidate = renamed[: _PROPERTY_NAME_MAX_LENGTH - len(suffix)] + suffix
        safe[name] = candidate
        taken.add(candidate)
    return safe


def to_provider_safe_schema(schema: Any) -> Any:
    """Cópia do esquema com nomes de propriedade aceitos pelos provedores."""

    if isinstance(schema, list):
        return [to_provider_safe_schema(item) for item in schema]
    if not isinstance(schema, dict):
        return schema

    result = {key: to_provider_safe_schema(value) for key, value in schema.items() if key != "properties"}
    properties = schema.get("properties")
    if isinstance(properties, dict):
        names = _safe_property_names(list(properties))
        result["properties"] = {
            names[name]: to_provider_safe_schema(value) for name, value in properties.items()
        }
        if isinstance(schema.get("required"), list):
            result["required"] = [names.get(name, name) for name in schema["required"]]
    return result


def restore_property_names(content: Any, schema: Any, root: Any = None) -> Any:
    """Desfaz no conteúdo gerado a troca feita por to_provider_safe_schema."""

    if not isinstance(schema, dict):
        return content
    root = schema if root is None else root

    ref = schema.get("$ref")
    if isinstance(ref, str) and ref.startswith("#/$defs/"):
        content = restore_property_names(content, root.get("$defs", {}).get(ref[8:]), root)
    for keyword in ("anyOf", "oneOf", "allOf"):
        for option in schema.get(keyword) or []:
            content = restore_property_names(content, option, root)

    if isinstance(content, list):
        return [restore_property_names(item, schema.get("items"), root) for item in content]

    properties = schema.get("properties")
    if not isinstance(content, dict) or not isinstance(properties, dict):
        return content

    names = _safe_property_names(list(properties))
    originals = {renamed: name for name, renamed in names.items()}
    restored = {}
    for key, value in content.items():
        name = originals.get(key, key)
        restored[name] = restore_property_names(value, properties.get(name), root)
    return restored


def remove_fields_from_schema(schema: dict, fields_to_remove: List[str]):
    schema = deepcopy(schema)
    properties_paths = get_dict_paths_with_key(schema, "properties")
    for path in properties_paths:
        parent_obj = get_dict_at_path(schema, path)
        if "properties" in parent_obj and isinstance(parent_obj["properties"], dict):
            for field in fields_to_remove:
                if field in parent_obj["properties"]:
                    del parent_obj["properties"][field]

    required_paths = get_dict_paths_with_key(schema, "required")
    for path in required_paths:
        parent_obj = get_dict_at_path(schema, path)
        if "required" in parent_obj and isinstance(parent_obj["required"], list):
            parent_obj["required"] = [
                field
                for field in parent_obj["required"]
                if field not in fields_to_remove
            ]

    return schema


def add_field_in_schema(schema: dict, field: dict, required: bool = False) -> dict:

    if not isinstance(field, dict) or len(field) != 1:
        raise ValueError(
            "`field` must be a dict with exactly one entry: {name: schema_dict}"
        )

    field_name, field_schema = next(iter(field.items()))
    if not isinstance(field_name, str):
        raise TypeError("Field name must be a string")
    if not isinstance(field_schema, dict):
        raise TypeError("Field schema must be a dictionary")

    updated_schema: dict = deepcopy(schema)

    root_properties = updated_schema.get("properties")
    if not isinstance(root_properties, dict):
        updated_schema["properties"] = {}
        root_properties = updated_schema["properties"]

    root_properties[field_name] = field_schema

    # Update root-level required based on the flag
    existing_required = updated_schema.get("required")
    if not isinstance(existing_required, list):
        existing_required = []

    if required:
        if field_name not in existing_required:
            existing_required.append(field_name)
    else:
        if field_name in existing_required:
            existing_required = [name for name in existing_required if name != field_name]

    if existing_required:
        updated_schema["required"] = existing_required
    else:
        updated_schema.pop("required", None)

    return updated_schema


# From OpenAI
def ensure_strict_json_schema(
    json_schema: object,
    *,
    path: tuple[str, ...],
    root: dict[str, object],
) -> dict[str, Any]:
    """Mutates the given JSON schema to ensure it conforms to the `strict` standard
    that the API expects.
    """
    if not isinstance(json_schema, dict):
        raise TypeError(f"Expected {json_schema} to be a dictionary; path={path}")

    defs = json_schema.get("$defs")
    if isinstance(defs, dict):
        for def_name, def_schema in defs.items():
            ensure_strict_json_schema(
                def_schema, path=(*path, "$defs", def_name), root=root
            )

    definitions = json_schema.get("definitions")
    if isinstance(definitions, dict):
        for definition_name, definition_schema in definitions.items():
            ensure_strict_json_schema(
                definition_schema,
                path=(*path, "definitions", definition_name),
                root=root,
            )

    typ = json_schema.get("type")
    if typ == "object" and "additionalProperties" not in json_schema:
        json_schema["additionalProperties"] = False

    # object types
    # { 'type': 'object', 'properties': { 'a':  {...} } }
    properties = json_schema.get("properties")
    if isinstance(properties, dict):
        json_schema["required"] = [prop for prop in properties.keys()]
        json_schema["properties"] = {
            key: ensure_strict_json_schema(
                prop_schema, path=(*path, "properties", key), root=root
            )
            for key, prop_schema in properties.items()
        }

    # arrays
    # { 'type': 'array', 'items': {...} }
    # OpenAI requires array schemas to have "items". Zod tuples may emit prefixItems only.
    items = json_schema.get("items")
    if isinstance(items, dict):
        json_schema["items"] = ensure_strict_json_schema(
            items, path=(*path, "items"), root=root
        )
    elif typ == "array":
        prefix_items = json_schema.get("prefixItems")
        if (
            isinstance(prefix_items, list)
            and len(prefix_items) > 0
            and isinstance(prefix_items[0], dict)
        ):
            json_schema["items"] = ensure_strict_json_schema(
                prefix_items[0], path=(*path, "items"), root=root
            )
            json_schema.pop("prefixItems", None)
        else:
            json_schema["items"] = {"type": "string"}

    # unions
    any_of = json_schema.get("anyOf")
    if isinstance(any_of, list):
        json_schema["anyOf"] = [
            ensure_strict_json_schema(variant, path=(*path, "anyOf", str(i)), root=root)
            for i, variant in enumerate(any_of)
        ]

    # intersections
    all_of = json_schema.get("allOf")
    if isinstance(all_of, list):
        if len(all_of) == 1:
            json_schema.update(
                ensure_strict_json_schema(
                    all_of[0], path=(*path, "allOf", "0"), root=root
                )
            )
            json_schema.pop("allOf")
        else:
            json_schema["allOf"] = [
                ensure_strict_json_schema(
                    entry, path=(*path, "allOf", str(i)), root=root
                )
                for i, entry in enumerate(all_of)
            ]

    # string
    if typ == "string":
        if "format" in json_schema:
            if json_schema["format"] not in supported_string_formats:
                del json_schema["format"]

    # strip `None` defaults as there's no meaningful distinction here
    # the schema will still be `nullable` and the model will default
    # to using `None` anyway
    if json_schema.get("default", NOT_GIVEN) is None:
        json_schema.pop("default")

    # we can't use `$ref`s if there are also other properties defined, e.g.
    # `{"$ref": "...", "description": "my description"}`
    #
    # so we unravel the ref
    # `{"type": "string", "description": "my description"}`
    ref = json_schema.get("$ref")
    if ref and has_more_than_n_keys(json_schema, 1):
        assert isinstance(ref, str), f"Received non-string $ref - {ref}"

        resolved = resolve_ref(root=root, ref=ref)
        if not isinstance(resolved, dict):
            raise ValueError(
                f"Expected `$ref: {ref}` to resolved to a dictionary but got {resolved}"
            )

        # properties from the json schema take priority over the ones on the `$ref`
        json_schema.update({**resolved, **json_schema})
        json_schema.pop("$ref")
        # Since the schema expanded from `$ref` might not have `additionalProperties: false` applied,
        # we call `_ensure_strict_json_schema` again to fix the inlined schema and ensure it's valid.
        return ensure_strict_json_schema(json_schema, path=path, root=root)

    return json_schema


def resolve_ref(*, root: dict[str, object], ref: str) -> object:
    if not ref.startswith("#/"):
        raise ValueError(f"Unexpected $ref format {ref!r}; Does not start with #/")

    path = ref[2:].split("/")
    resolved = root
    for key in path:
        value = resolved[key]
        assert isinstance(
            value, dict
        ), f"encountered non-dictionary entry while resolving {ref} - {resolved}"
        resolved = value

    return resolved


def ensure_array_schemas_have_items(schema: dict) -> dict[str, Any]:
    """
    Recursively ensure every JSON schema node with type="array" has an "items" key.
    Codex Responses API requires array schemas to specify items. Mutates a deep copy.
    """
    result = deepcopy(schema)

    def _is_array_schema_type(type_value: Any) -> bool:
        if type_value == "array":
            return True
        if isinstance(type_value, list):
            return "array" in type_value
        return False

    def _ensure(node: Any) -> Any:
        if isinstance(node, dict):
            if _is_array_schema_type(node.get("type")) and "items" not in node:
                node["items"] = {"type": "string"}
            for key, value in list(node.items()):
                node[key] = _ensure(value)
        elif isinstance(node, list):
            for idx, value in enumerate(node):
                node[idx] = _ensure(value)
        return node

    return _ensure(result)


def prepare_schema_for_validation(
    schema: dict,
    strict: bool = False,
) -> dict[str, Any]:
    prepared_schema = deepcopy(schema)
    if strict:
        prepared_schema = ensure_strict_json_schema(
            prepared_schema,
            path=(),
            root=prepared_schema,
        )
    return ensure_array_schemas_have_items(prepared_schema)


def format_json_path(path: List[Any]) -> str:
    if not path:
        return "$"

    formatted = "$"
    for part in path:
        if isinstance(part, int):
            formatted += f"[{part}]"
        else:
            formatted += f".{part}"
    return formatted


_ALLOWED_CONTROL_CHARACTERS = frozenset("\t\n\r")


def _is_forbidden_control_character(char: str) -> bool:
    code = ord(char)
    if char in _ALLOWED_CONTROL_CHARACTERS:
        return False
    return code < 0x20 or 0x7F <= code <= 0x9F


def get_control_character_errors(instance: Any) -> List[str]:
    """Aponta texto gerado com caractere de controle (C0, DEL ou C1).

    O decodificador restrito de alguns provedores (visto com o Codex) troca
    letras acentuadas por U+0003 depois de cortar um campo no ``maxLength``.
    O texto é JSON válido e passa no esquema, então precisa de verificação
    própria para entrar no laço de correção. Tab e quebras de linha valem.
    """

    errors: List[str] = []

    def visit(value: Any, path: List[Any]) -> None:
        if isinstance(value, str):
            found = sorted({c for c in value if _is_forbidden_control_character(c)})
            if found:
                codes = ", ".join(f"U+{ord(c):04X}" for c in found)
                errors.append(
                    f"{format_json_path(path)}: text contains control characters "
                    f"({codes}); write every letter normally, including accented "
                    "letters, with no control characters"
                )
        elif isinstance(value, dict):
            for key, item in value.items():
                visit(item, [*path, key])
        elif isinstance(value, list):
            for index, item in enumerate(value):
                visit(item, [*path, index])

    visit(instance, [])
    return errors


# Marcadores de "sem dado" que o modelo escreve quando o roteiro não traz o
# valor que o layout pede (visto como "N/D" na capa do Status Report).
_PLACEHOLDER_TOKEN_RE = re.compile(
    r"(?<![\w/.])(n/d|n/a|n\.d\.|s/d|tbd|tba)(?![\w/])", re.IGNORECASE
)
_PLACEHOLDER_WHOLE_TEXTS = {"a definir", "a confirmar", "a preencher", "sem dados"}


def get_placeholder_text_errors(instance: Any) -> List[str]:
    """Aponta texto que é só marcador de ausência de dado ("N/D", "TBD"...).

    O esquema não vê isso: "N/D" é texto válido. O erro volta ao modelo para
    ele usar outro fato do conteúdo do slide em vez de deixar o buraco na tela.
    """

    errors: List[str] = []

    def visit(value: Any, path: List[Any]) -> None:
        if isinstance(value, str):
            match = _PLACEHOLDER_TOKEN_RE.search(value)
            found = match.group(1) if match else None
            if found is None and value.strip().lower().strip(".") in _PLACEHOLDER_WHOLE_TEXTS:
                found = value.strip()
            if found:
                errors.append(
                    f'{format_json_path(path)}: "{found}" is a placeholder, not '
                    "content; use another concrete fact from the slide content "
                    "(a number, date, name or short statement), or rephrase so "
                    "the field does not need data that is missing"
                )
        elif isinstance(value, dict):
            for key, item in value.items():
                visit(item, [*path, key])
        elif isinstance(value, list):
            for index, item in enumerate(value):
                visit(item, [*path, index])

    visit(instance, [])
    return errors


def get_schema_validation_errors(
    schema: dict,
    instance: Any,
    strict: bool = False,
) -> List[str]:
    prepared_schema = prepare_schema_for_validation(schema, strict=strict)
    validator_cls = validator_for(prepared_schema)
    validator_cls.check_schema(prepared_schema)
    validator = validator_cls(prepared_schema)

    errors = sorted(
        validator.iter_errors(instance),
        key=lambda error: (format_json_path(list(error.path)), error.message),
    )

    return [
        f"{format_json_path(list(error.path))}: {error.message}" for error in errors
    ]


# Campos curtos (rótulos, números, porcentagens) costumam encher o limite sem
# estarem cortados; só texto a partir deste tamanho é conferido.
TRUNCATION_MIN_MAX_LENGTH = 20
# Ao pedir a reescrita, mira abaixo do limite para a frase caber inteira.
TRUNCATION_TARGET_RATIO = 0.85
_CLEAN_TEXT_ENDINGS = frozenset(".!?…:;)]}\"'»”’%")
_TRUNCATION_MARKER = "\x00truncated\x00"


def is_truncated_at_limit(value: str, max_length: Any) -> bool:
    """Diz se o texto parece cortado no ``maxLength`` no meio da frase.

    Com o esquema em modo estrito, alguns provedores (visto com o Codex) param
    o campo exatamente no limite, mesmo no meio de uma palavra. O texto passa
    no esquema, então a verificação é própria: o campo encheu o limite e não
    termina em pontuação de fim de frase.
    """

    if not isinstance(max_length, int) or isinstance(max_length, bool):
        return False
    if max_length < TRUNCATION_MIN_MAX_LENGTH or len(value) < max_length:
        return False
    stripped = value.rstrip()
    return bool(stripped) and stripped[-1] not in _CLEAN_TEXT_ENDINGS


def _truncation_target(max_length: int) -> int:
    return max(1, int(max_length * TRUNCATION_TARGET_RATIO))


def get_truncated_text_errors(
    schema: dict,
    instance: Any,
    strict: bool = False,
) -> List[str]:
    """Aponta campos de texto cortados no ``maxLength`` no meio da frase.

    Usa o próprio validador do esquema, com o ``maxLength`` estendido, para
    acompanhar ``$ref``, ``anyOf`` e listas sem reimplementar a resolução.
    """

    prepared_schema = prepare_schema_for_validation(schema, strict=strict)
    validator_cls = validator_for(prepared_schema)
    original_max_length = validator_cls.VALIDATORS.get("maxLength")

    def max_length_with_truncation(validator, max_length, value, subschema):
        if original_max_length is not None:
            yield from original_max_length(validator, max_length, value, subschema)
        if validator.is_type(value, "string") and is_truncated_at_limit(
            value, max_length
        ):
            yield ValidationError(f"{_TRUNCATION_MARKER}{max_length}")

    extended_cls = extend(validator_cls, {"maxLength": max_length_with_truncation})
    validator = extended_cls(prepared_schema)

    found: dict[str, int] = {}

    def collect(error) -> None:
        if error.validator == "maxLength" and str(error.message).startswith(
            _TRUNCATION_MARKER
        ):
            limit = int(error.message[len(_TRUNCATION_MARKER) :])
            found.setdefault(format_json_path(list(error.absolute_path)), limit)
        for child in error.context or ():
            collect(child)

    for error in validator.iter_errors(instance):
        collect(error)

    return [
        f"{path}: text was cut off at the {limit}-character limit in the middle "
        f"of a sentence; rewrite it as complete text of at most "
        f"{_truncation_target(limit)} characters that ends naturally"
        for path, limit in sorted(found.items())
    ]


def remove_titles_from_schema(schema: dict) -> dict[str, Any]:

    def _strip_titles(node: Any) -> Any:
        if isinstance(node, dict):
            rebuilt: dict[str, Any] = {}
            for key, value in node.items():
                # Preserve properties named "title" under the JSON Schema "properties" mapping
                if key == "properties" and isinstance(value, dict):
                    rebuilt[key] = {
                        prop_name: _strip_titles(prop_schema)
                        for prop_name, prop_schema in value.items()
                    }
                    continue

                # Remove schema metadata field "title" elsewhere
                if key == "title":
                    continue

                rebuilt[key] = _strip_titles(value)
            return rebuilt
        if isinstance(node, list):
            return [_strip_titles(item) for item in node]
        return node

    return _strip_titles(deepcopy(schema))


# ? Not used
def generate_constraint_sentences(schema: dict) -> str:
    """
    Generate human-readable constraint sentences from a JSON schema.

    Args:
        schema: JSON schema dictionary

    Returns:
        String containing constraint sentences separated by newlines
    """
    constraints = []

    def extract_constraints_recursive(obj, prefix=""):
        if isinstance(obj, dict):
            if "properties" in obj:
                properties = obj["properties"]
                for prop_name, prop_def in properties.items():
                    current_path = f"{prefix}.{prop_name}" if prefix else prop_name

                    if isinstance(prop_def, dict):
                        prop_type = prop_def.get("type")

                        # Handle string constraints
                        if prop_type == "string":
                            min_length = prop_def.get("minLength")
                            max_length = prop_def.get("maxLength")

                            if min_length is not None and max_length is not None:
                                constraints.append(
                                    f"    - {current_path} should be less than {max_length} characters and greater than {min_length} characters"
                                )
                            elif max_length is not None:
                                constraints.append(
                                    f"    - {current_path} should be less than {max_length} characters"
                                )
                            elif min_length is not None:
                                constraints.append(
                                    f"    - {current_path} should be greater than {min_length} characters"
                                )

                        # Handle array constraints
                        elif prop_type == "array":
                            min_items = prop_def.get("minItems")
                            max_items = prop_def.get("maxItems")

                            if min_items is not None and max_items is not None:
                                constraints.append(
                                    f"    - {current_path} should have more than {min_items} items and less than {max_items} items"
                                )
                            elif max_items is not None:
                                constraints.append(
                                    f"    - {current_path} should have less than {max_items} items"
                                )
                            elif min_items is not None:
                                constraints.append(
                                    f"    - {current_path} should have more than {min_items} items"
                                )

                        # Recurse into nested objects
                        if prop_type == "object" or "properties" in prop_def:
                            extract_constraints_recursive(prop_def, current_path)

                        # Handle array items if they have properties
                        if prop_type == "array" and "items" in prop_def:
                            items_def = prop_def["items"]
                            if isinstance(items_def, dict) and (
                                "properties" in items_def
                                or items_def.get("type") == "object"
                            ):
                                extract_constraints_recursive(
                                    items_def, f"{current_path}[*]"
                                )

            # Also recurse into other nested structures
            for key, value in obj.items():
                if key not in [
                    "properties",
                    "type",
                    "minLength",
                    "maxLength",
                    "minItems",
                    "maxItems",
                ] and isinstance(value, dict):
                    extract_constraints_recursive(value, prefix)

    # Start extraction from the root schema
    extract_constraints_recursive(schema)

    return "\n".join(constraints)


# Campos de número em destaque (cartões de métrica). Visto com o template
# Executive: sem dados no roteiro e com 3 caracteres de limite, o modelo
# abreviou palavras ("RÁP", "TOP", "++") no lugar do número.
_METRIC_VALUE_KEY_RE = re.compile(r"(^|_)(metric_value|large_value|gauge_value)(_\d+)?$")
# Dígito, porcentagem ou moeda: cobre também os rótulos de unidade ("%", "R$ mi").
_METRIC_VALUE_OK_RE = re.compile(r"[\d%$€£¥]")


def _walk_metric_values(node: Any, path: List[Any]):
    """Percorre o conteúdo e devolve (dono, chave, caminho) de cada métrica."""

    if isinstance(node, dict):
        for key, item in node.items():
            if isinstance(item, str) and _METRIC_VALUE_KEY_RE.search(str(key)):
                yield node, key, [*path, key]
            else:
                yield from _walk_metric_values(item, [*path, key])
    elif isinstance(node, list):
        for index, item in enumerate(node):
            yield from _walk_metric_values(item, [*path, index])


def _is_meaningless_metric(value: str) -> bool:
    return bool(value.strip()) and _METRIC_VALUE_OK_RE.search(value) is None


def get_non_numeric_metric_errors(instance: Any) -> List[str]:
    """Aponta métrica sem número, para o modelo reescrever no laço de correção."""

    return [
        f'{format_json_path(path)}: "{owner[key]}" is not a figure; write a number '
        "taken from the slide content, never an abbreviated word or bare symbol. "
        "If the content has no figure, use the item's sequence number (01, 02, 03)"
        for owner, key, path in _walk_metric_values(instance, [])
        if _is_meaningless_metric(owner[key])
    ]


def number_non_numeric_metrics(instance: Any) -> Any:
    """Último recurso: troca métrica sem número pela posição (01, 02...).

    O laço de correção devolve a última resposta mesmo inválida; isto garante
    que o slide nunca saia com "RÁP" ou "++" no lugar do número.
    """

    for position, (owner, key, _) in enumerate(_walk_metric_values(instance, []), 1):
        if _is_meaningless_metric(owner[key]):
            owner[key] = f"{position:02d}"
    return instance
