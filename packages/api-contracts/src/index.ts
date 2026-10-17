/** Liveness reports only the sidecar process; it does not assert dependencies. */
export interface ProcessHealth
{ status: 'ok'; scope: 'process'; }
/** Readiness reports the Java dependency probe; it does not assert database availability. */
export interface DependencyHealth
{ status: 'ok'; scope: 'dependencies'; }
