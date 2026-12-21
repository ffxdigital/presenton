import type { Metadata } from "next";

import LegalPage from "@/components/Legal/LegalPage";
import { TERMS } from "@/lib/legal";

export const metadata: Metadata = { title: "Termos de Uso | Presentor" };

export default function TermosPage() {
  return <LegalPage document={TERMS} other={{ href: "/privacidade", label: "Política de Privacidade" }} />;
}
