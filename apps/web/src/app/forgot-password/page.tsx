import Image from "next/image";
import { ForgotPasswordForm } from "./forgot-password-form";
export const dynamic = "force-dynamic";
export default function ForgotPassword()
{
  return <main className="login-screen"><div className="login-card">
    <div className="brand-mark">
      <Image src="/shl-logo.png" alt="SHL International" width={64} height={64} unoptimized style={{ display: "block" }} />
    </div>
    <p className="eyebrow">PASSWORD RECOVERY</p><h1>Forgot password?</h1>
    <p className="muted">Enter your username. A one-time reset link is emailed to the IT recovery inbox.</p>
    <ForgotPasswordForm />
  </div></main>;
}
