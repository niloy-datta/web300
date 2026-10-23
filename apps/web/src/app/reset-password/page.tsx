import type { Metadata } from "next";
import Image from "next/image";
import { ResetPasswordPanel } from "./reset-password-panel";
export const dynamic = "force-dynamic";
// The token is in the URL: never leak it to other sites through the Referer header.
export const metadata: Metadata = { referrer: "no-referrer", robots: { index: false, follow: false } };

export default async function ResetPassword({ searchParams }:
{ searchParams: Promise<
{ token?: string | string[] }> })
{
  const { token } = await searchParams;
  return <main className="login-screen"><div className="login-card">
    <div className="brand-mark">
      <Image src="/shl-logo.png" alt="SHL International" width={64} height={64} unoptimized style={{ display: "block" }} />
    </div>
    <p className="eyebrow">PASSWORD RECOVERY</p><h1>Reset password.</h1>
    <ResetPasswordPanel token={typeof token === "string" ? token : ""} />
  </div></main>;
}
