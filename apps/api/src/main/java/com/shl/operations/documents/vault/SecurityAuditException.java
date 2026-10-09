package com.shl.operations.documents.vault;

/**
 * Raised when a Document Vault security audit record (or the containment it accompanies)
 * cannot be persisted. Deliberately unchecked and never caught silently: callers either fail
 * the operation or attach it as a suppressed exception to the security error they surface.
 */
public class SecurityAuditException extends RuntimeException
{

    public SecurityAuditException(String message, Throwable cause)
    {
        super(message, cause);
    }
}
