import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { isCommunityEnabled } from "@/utils/community";
import CommunityPage from "./components/CommunityPage";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Comunidade | Rainha do PPT",
  description: "Explore designs de apresentações e prompts da comunidade.",
};

export default function Page() {
  if (!isCommunityEnabled(process.env.PRESENTON_COMMUNITY_ENABLED)) {
    notFound();
  }

  return <CommunityPage />;
}
