import {redirect} from "next/navigation";
import {sessionAuthorization} from "@/lib/session";
import {MyMailDesk} from "./my-mail-desk";
import "../enterprise/enterprise.css";
import "../mail-intelligence/mail-intelligence.css";

export default async function MyMailPage()
{
  if(!await sessionAuthorization())redirect("/login");
  return <MyMailDesk/>;
}
