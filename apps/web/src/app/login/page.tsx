import Image from "next/image";
import Link from "next/link";
import { LoginForm } from "./login-form";
export const dynamic = "force-dynamic";
export default function Login()
{
  return <main className="login-screen"><div className="login-card">
    <div className="brand-mark">
      <Image src="/shl-logo.png" alt="SHL International" width={64} height={64} unoptimized style={{ display: "block" }} />
    </div>
    <p className="eyebrow">PRIVATE WORKSPACE</p><h1>Welcome back.</h1>
    <p className="muted">Sign in to manage your operations.</p><LoginForm />
    <p style={{ marginTop: 14, fontSize: 13 }}><Link href="/forgot-password">Forgot password?</Link></p>
    {process.env.SHL_DEMO_MODE === "1" && <p className="muted" style={{ marginTop: 16, fontSize: 13 }}>
      SHL staff: sign in with your work email and the password you were given. CEO, MD and IT see
      everything; other roles see only their area.</p>}
  </div></main>;
}
