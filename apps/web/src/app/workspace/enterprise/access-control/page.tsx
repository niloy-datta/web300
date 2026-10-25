import { redirect } from "next/navigation";
import { sessionAuthorization } from "@/lib/session";
import { AccessControlDesk } from "./access-control-desk";
import "../enterprise.css";
import "./access-control.css";

export default async function AccessControlPage()
{
  if (!(await sessionAuthorization()))
  {
    redirect("/login");
  }
  return <AccessControlDesk />;
}
