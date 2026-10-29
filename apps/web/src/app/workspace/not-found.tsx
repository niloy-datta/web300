import Link from "next/link";
import { SearchX } from "lucide-react";

export default function WorkspaceNotFound()
{
  return <div className="nx-segment-error" data-kind="info">
    <SearchX size={28} aria-hidden="true" />
    <h1>Record not found</h1>
    <p>It may have been removed, or the link is incomplete.</p>
    <div className="nx-segment-actions">
      <Link href="/workspace" className="nx-button nx-button-primary">Back to My Day</Link>
    </div>
  </div>;
}
