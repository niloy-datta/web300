"use client";

import { useCallback, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info } from "lucide-react";
import { WorkspaceDialog } from "./workspace-dialog";

type Tone = "default" | "danger" | "success";
type Request =
{
  title: string;
  message?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: Tone;
  /** Notice mode shows a single acknowledgement button instead of confirm/cancel. */
  notice?: boolean;
};

/**
 * In-app replacement for window.confirm / window.alert.
 * Usage: const [dialog, ask] = useConfirmDialog(); ... if (!(await ask({ title: "Delete?" }))) return; ... render {dialog}.
 */
export function useConfirmDialog(): [ReactNode, (request: Request) => Promise<boolean>]
{
  const [request, setRequest] = useState<Request | null>(null);
  const resolver = useRef<((value: boolean) => void) | null>(null);

  const ask = useCallback((next: Request) => new Promise<boolean>(resolve =>
  {
    resolver.current?.(false);
    resolver.current = resolve;
    setRequest(next);
  }), []);

  const close = useCallback((value: boolean) =>
  {
    resolver.current?.(value);
    resolver.current = null;
    setRequest(null);
  }, []);

  const tone = request?.tone ?? "default";
  const Icon = tone === "danger" ? AlertTriangle : tone === "success" ? CheckCircle2 : Info;
  const dialog = request ? (
    <div className="nx-confirm-backdrop" onMouseDown={event =>
    { if (event.target === event.currentTarget) close(false); }}>
      <WorkspaceDialog
        className={"nx-confirm nx-confirm-" + tone}
        aria-labelledby="nx-confirm-title"
        aria-describedby={request.message ? "nx-confirm-message" : undefined}
        onClose={() => close(false)}
        initialFocus="field"
      >
        <span className="nx-confirm-icon" aria-hidden="true"><Icon size={22} /></span>
        <h2 id="nx-confirm-title">{request.title}</h2>
        {request.message && <div id="nx-confirm-message" className="nx-confirm-message">{request.message}</div>}
        <div className="nx-confirm-actions">
          {!request.notice && <button type="button" className="nx-confirm-cancel" onClick={() => close(false)}>{request.cancelLabel ?? "Cancel"}</button>}
          <button type="button" className="nx-confirm-ok" onClick={() => close(true)}>{request.confirmLabel ?? (request.notice ? "OK" : "Confirm")}</button>
        </div>
      </WorkspaceDialog>
    </div>
  ) : null;

  return [dialog, ask];
}
