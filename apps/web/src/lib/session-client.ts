"use client";

export const SESSION_EXPIRED_EVENT = "shl:session-expired";



export function expireWorkspaceSession(): void
{
  window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
}
