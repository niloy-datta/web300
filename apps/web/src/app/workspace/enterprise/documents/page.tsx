import { redirect } from "next/navigation";
import { sessionAuthorization } from "@/lib/session";
import { DocumentVaultDesk } from "./document-vault-desk";
import "../enterprise.css";
import "./document-vault.css";

export default async function DocumentVaultPage()
{
  if (!(await sessionAuthorization()))
  {
    redirect("/login");
  }
  return <DocumentVaultDesk />;
}
