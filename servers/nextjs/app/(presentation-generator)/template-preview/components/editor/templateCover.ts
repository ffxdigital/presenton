// Fluxo de "usar este slide como capa" do editor de template.
//
// Mantido sem dependência de DOM para rodar no `node --test`: a captura do
// slide é injetada (ver `captureSlideCover.ts`), assim como o upload e o PATCH.

export const TEMPLATE_COVER_MIME_TYPE = "image/jpeg";

export type UploadedCoverAsset = {
  file_url?: string | null;
  path?: string | null;
};

export type TemplateCoverPayload = {
  id: string;
  thumbnail: string;
};

export type ApplyTemplateCoverOptions = {
  templateId: string;
  capture: () => Promise<Blob>;
  upload: (file: File) => Promise<UploadedCoverAsset>;
  update: (templateId: string, payload: TemplateCoverPayload) => Promise<unknown>;
  now?: () => number;
};

export function coverFileFromBlob(blob: Blob, timestamp: number = Date.now()): File {
  if (!blob || blob.size === 0) {
    throw new Error("A captura do slide veio vazia.");
  }
  const type = blob.type || TEMPLATE_COVER_MIME_TYPE;
  const extension = type === "image/png" ? "png" : "jpg";
  return new File([blob], `capa-template-${timestamp}.${extension}`, { type });
}

export function readUploadedCoverUrl(asset: UploadedCoverAsset | null | undefined): string {
  const url = (asset?.file_url ?? "").trim();
  if (!url) {
    throw new Error("O envio da capa não retornou o endereço da imagem.");
  }
  return url;
}

export function buildTemplateCoverPayload(
  templateId: string,
  thumbnail: string,
): TemplateCoverPayload {
  // Só `id` e `thumbnail`: o PATCH de metadados altera apenas os campos
  // enviados, então a capa não sobrescreve layouts, tema nem nome.
  return { id: templateId, thumbnail };
}

export async function applyTemplateCover({
  templateId,
  capture,
  upload,
  update,
  now = Date.now,
}: ApplyTemplateCoverOptions): Promise<string> {
  if (!templateId) {
    throw new Error("Template sem identificador.");
  }
  const blob = await capture();
  const file = coverFileFromBlob(blob, now());
  const thumbnail = readUploadedCoverUrl(await upload(file));
  await update(templateId, buildTemplateCoverPayload(templateId, thumbnail));
  return thumbnail;
}
