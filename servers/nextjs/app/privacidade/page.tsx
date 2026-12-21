import type { Metadata } from "next";

import LegalPage from "@/components/Legal/LegalPage";
import { PRIVACY } from "@/lib/legal";

export const metadata: Metadata = { title: "Política de Privacidade | Presentor" };

export default function PrivacidadePage() {
  return <LegalPage document={PRIVACY} other={{ href: "/termos", label: "Termos de Uso" }} />;
}
