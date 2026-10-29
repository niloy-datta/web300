import {redirect} from "next/navigation";
import {sessionAuthorization} from "@/lib/session";
import {MailIntelligenceDesk} from "./mail-intelligence-desk";
import "../enterprise/enterprise.css";
import "./mail-intelligence.css";

export default async function MailIntelligencePage()
{
  if(!await sessionAuthorization())redirect("/login");
  return <MailIntelligenceDesk/>;
}
