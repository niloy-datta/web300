import Link from "next/link";
import { redirect } from "next/navigation";
import { sessionAuthorization } from "@/lib/session";
import { DeviceCommandCenter } from "./device-command-center";
import "../../enterprise/enterprise.css";

/** IT Device Command Center. Every action is authorized by security.* permissions in the API. */
export default async function DevicesPage()
{
  if (!await sessionAuthorization()) redirect("/login");
  return <div className="en-app"><div className="en-main">
    <header className="en-topbar"><div>SHL Operations <span>/</span> IT <span>/</span> <strong>Device Command Center</strong></div>
      <Link href="/workspace">← Back to workspace</Link></header>
    <main className="en-content" style={{ maxWidth: 1180 }}>
      <div className="en-heading"><div><p className="en-eyebrow">SENTINEL · IT SECURITY</p>
        <h1>Device Command Center<span>.</span></h1>
        <p>Approve new devices, cut off lost ones, and set the device policy. No IT approval, no access.</p></div></div>
      <DeviceCommandCenter />
    </main>
  </div></div>;
}
