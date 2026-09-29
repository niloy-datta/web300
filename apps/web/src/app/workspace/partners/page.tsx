import { redirect } from "next/navigation";
import { sessionAuthorization } from "@/lib/session";
import { PartnerIntelligenceDesk } from "@/components/partner-intelligence/partner-intelligence-desk";

export default async function PartnersPage()
{
  if (!await sessionAuthorization()) redirect("/login");
  return <PartnerIntelligenceDesk />;
}

