import { getApiUrl } from "@/utils/api";
import { ApiResponseHandler, apiFetch } from "./api-error-handler";
import { getHeader } from "./header";
import type { BrandGuidelines, BrandSlideOptions } from "@/lib/brand-kit";

export type BrandKitRecord = {
  id: string;
  name: string;
  enabled: boolean;
  colors: Record<string, unknown>;
  heading_font: { name: string; url: string } | null;
  body_font: { name: string; url: string } | null;
  voice: string | null;
  guidelines: BrandGuidelines | null;
  slide_options: BrandSlideOptions;
  /** Logo para fundo claro (variant=light). */
  logo_light_url: string | null;
  /** Logo para fundo escuro (variant=dark). */
  logo_dark_url: string | null;
  theme: Record<string, unknown>;
  warnings: string[];
};

export type LogoVariant = "light" | "dark";

export type UploadedFont = { id: string; font_name: string; font_url: string };

const BASE = "/api/v1/ppt/brand-kit";
const credentials: RequestCredentials = "include";

export class BrandKitApi {
  static async get(): Promise<BrandKitRecord | null> {
    const response = await apiFetch(getApiUrl(BASE), {
      method: "GET",
      headers: getHeader(),
      credentials,
      cache: "no-store",
    });
    return (await ApiResponseHandler.handleResponse(
      response,
      "Não foi possível carregar o kit de marca",
    )) as BrandKitRecord | null;
  }

  static async status(): Promise<{ generation_enabled: boolean; plan_allowed?: boolean }> {
    const response = await apiFetch(getApiUrl(`${BASE}/status`), {
      method: "GET",
      headers: getHeader(),
      credentials,
      cache: "no-store",
    });
    return ApiResponseHandler.handleResponse(response, "Não foi possível consultar o kit de marca");
  }

  static async save(payload: unknown): Promise<BrandKitRecord> {
    const response = await apiFetch(getApiUrl(BASE), {
      method: "PUT",
      headers: getHeader(),
      credentials,
      body: JSON.stringify(payload),
    });
    return ApiResponseHandler.handleResponse(response, "Não foi possível salvar o kit de marca");
  }

  static async remove(): Promise<void> {
    const response = await apiFetch(getApiUrl(BASE), {
      method: "DELETE",
      headers: getHeader(),
      credentials,
    });
    await ApiResponseHandler.handleResponse(response, "Não foi possível apagar o kit de marca");
  }

  static async uploadLogo(variant: LogoVariant, file: File): Promise<BrandKitRecord> {
    const formData = new FormData();
    formData.append("file", file);
    const response = await apiFetch(getApiUrl(`${BASE}/logo?variant=${variant}`), {
      method: "POST",
      credentials,
      body: formData,
    });
    return ApiResponseHandler.handleResponse(response, "Não foi possível enviar o logo");
  }

  static async removeLogo(variant: LogoVariant): Promise<BrandKitRecord> {
    const response = await apiFetch(getApiUrl(`${BASE}/logo?variant=${variant}`), {
      method: "DELETE",
      headers: getHeader(),
      credentials,
    });
    return ApiResponseHandler.handleResponse(response, "Não foi possível remover o logo");
  }

  static async listFonts(): Promise<UploadedFont[]> {
    const response = await apiFetch(getApiUrl("/api/v1/ppt/fonts/list"), {
      method: "GET",
      headers: getHeader(),
      credentials,
      cache: "no-store",
    });
    const data = await ApiResponseHandler.handleResponse(response, "Não foi possível listar as fontes");
    return Array.isArray(data?.fonts) ? data.fonts : [];
  }

  static async uploadFont(file: File): Promise<{ font_name: string; font_url: string }> {
    const formData = new FormData();
    formData.append("font_file", file);
    const response = await apiFetch(getApiUrl("/api/v1/ppt/fonts/upload"), {
      method: "POST",
      credentials,
      body: formData,
    });
    return ApiResponseHandler.handleResponse(response, "Não foi possível enviar a fonte");
  }
}
