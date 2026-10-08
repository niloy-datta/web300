package com.shl.operations.documents.vault;

import java.io.IOException;
import java.security.Principal;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping({"/api/documents", "/api/enterprise/documents"})
public class DocumentVaultController
{

    private final DocumentVaultService vaultService;
    private final DocumentAccessPolicy accessPolicy;

    public DocumentVaultController(DocumentVaultService vaultService, DocumentAccessPolicy accessPolicy)
    {
        this.vaultService = vaultService;
        this.accessPolicy = accessPolicy;
    }

    private String resolveAndValidateActor(Principal principal)
    {
        String actor = principal != null ? principal.getName() : "system";
        var auth = org.springframework.security.core.context.SecurityContextHolder.getContext().getAuthentication();
        if (auth != null && auth.isAuthenticated() && auth.getName() != null && !"anonymousUser".equalsIgnoreCase(auth.getName()))
        {
            if (!auth.getName().trim().equalsIgnoreCase(actor.trim()))
            {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Security context authentication does not match principal: " + actor);
            }
        }
        var user = accessPolicy.resolveUser(actor);
        if (!user.enabled())
        {
            if ("STALE_SESSION".equals(user.role()))
            {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Stale session detected: authority role does not match database record: " + actor);
            }
            if ("MISMATCHED".equals(user.role()))
            {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Security context authentication does not match principal: " + actor);
            }
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "User account is disabled or unauthenticated: " + actor);
        }
        return actor;
    }

    public record FolderRequest(String name, UUID parentId, String departmentScope)
    {
    }
    public record FolderRenameRequest(String name)
    {
    }
    public record FolderMoveRequest(UUID newParentId)
    {
    }
    public record DocumentMoveRequest(UUID newFolderId)
    {
    }
    public record ShareRequest(String granteeType, String granteeId, String permissionLevel, Integer expiryDays)
    {
    }
    public record TokenRequest(Integer expiryMinutes, Integer versionNumber, Boolean singleUse)
    {
    }
    public record JsonUploadRequest(
        String fileName,
        String contentType,
        String contentBase64,
        UUID folderId,
        String department,
        String entityType,
        UUID entityId,
        String classification
    )
    {
    }
    public record JsonVersionRequest(
        String fileName,
        String contentType,
        String contentBase64,
        String comment
    )
    {
    }





    @GetMapping("/folders")
    @PreAuthorize("hasPermission(null, 'document.file.read')")
    public List<DocumentVaultService.FolderRecord> listFolders(
        @RequestParam(value = "departmentScope", required = false) String departmentScope,
        Principal principal
    )
    {
        String actor = resolveAndValidateActor(principal);
        return vaultService.listFolders(actor, departmentScope);
    }

    @PostMapping("/folders")
    @PreAuthorize("hasPermission(null, 'document.file.admin')")
    public ResponseEntity<DocumentVaultService.FolderRecord> createFolder(
        @RequestBody FolderRequest request,
        Principal principal
    )
    {
        String actor = resolveAndValidateActor(principal);
        try
        {
            DocumentVaultService.FolderRecord folder = vaultService.createFolder(
                request.name(),
                request.parentId(),
                request.departmentScope(),
                actor
            );
            return ResponseEntity.status(HttpStatus.CREATED).body(folder);
        } catch (SecurityException e)
        {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, e.getMessage());
        } catch (IllegalArgumentException e)
        {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage());
        } catch (IllegalStateException e)
        {
            throw new ResponseStatusException(HttpStatus.CONFLICT, e.getMessage());
        }
    }

    @PutMapping("/folders/{id}")
    @PreAuthorize("hasPermission(null, 'document.file.admin')")
    public ResponseEntity<DocumentVaultService.FolderRecord> renameFolder(
        @PathVariable UUID id,
        @RequestBody FolderRenameRequest request,
        Principal principal
    )
    {
        String actor = resolveAndValidateActor(principal);
        try
        {
            DocumentVaultService.FolderRecord folder = vaultService.renameFolder(id, request.name(), actor);
            return ResponseEntity.ok(folder);
        } catch (SecurityException e)
        {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, e.getMessage());
        } catch (IllegalArgumentException e)
        {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage());
        } catch (IllegalStateException e)
        {
            throw new ResponseStatusException(HttpStatus.CONFLICT, e.getMessage());
        }
    }

    @PutMapping("/folders/{id}/move")
    @PreAuthorize("hasPermission(null, 'document.file.admin')")
    public ResponseEntity<Void> moveFolder(
        @PathVariable UUID id,
        @RequestBody FolderMoveRequest request,
        Principal principal
    )
    {
        String actor = resolveAndValidateActor(principal);
        try
        {
            vaultService.moveFolder(id, request.newParentId(), actor);
            return ResponseEntity.noContent().build();
        } catch (SecurityException e)
        {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, e.getMessage());
        } catch (IllegalArgumentException e)
        {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage());
        } catch (IllegalStateException e)
        {
            throw new ResponseStatusException(HttpStatus.CONFLICT, e.getMessage());
        }
    }

    @GetMapping("/folders/{id}/breadcrumbs")
    @PreAuthorize("hasPermission(null, 'document.file.read')")
    public List<DocumentVaultService.FolderRecord> getFolderBreadcrumbs(@PathVariable UUID id, Principal principal)
    {
        String actor = resolveAndValidateActor(principal);
        try
        {
            return vaultService.getFolderBreadcrumbs(id, actor);
        } catch (SecurityException e)
        {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, e.getMessage());
        }
    }

    @DeleteMapping("/folders/{id}")
    @PreAuthorize("hasPermission(null, 'document.file.admin')")
    public ResponseEntity<Void> deleteFolder(@PathVariable UUID id, Principal principal)
    {
        String actor = resolveAndValidateActor(principal);
        try
        {
            vaultService.deleteFolder(id, actor);
            return ResponseEntity.noContent().build();
        } catch (SecurityException e)
        {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, e.getMessage());
        } catch (IllegalArgumentException e)
        {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage());
        } catch (IllegalStateException e)
        {
            throw new ResponseStatusException(HttpStatus.CONFLICT, e.getMessage());
        }
    }





    @GetMapping
    @PreAuthorize("hasPermission(null, 'document.file.read')")
    public DocumentVaultService.DocumentPage listDocuments(
        @RequestParam(value = "folderId", required = false) UUID folderId,
        @RequestParam(value = "department", required = false) String department,
        @RequestParam(value = "entityType", required = false) String entityType,
        @RequestParam(value = "entityId", required = false) UUID entityId,
        @RequestParam(value = "classification", required = false) String classification,
        @RequestParam(value = "q", required = false) String query,
        @RequestParam(value = "includeDeleted", defaultValue = "false") boolean includeDeleted,
        @RequestParam(value = "page", defaultValue = "1") int page,
        @RequestParam(value = "size", defaultValue = "20") int size,
        Principal principal
    )
    {
        String actor = resolveAndValidateActor(principal);
        try
        {
            return vaultService.listDocuments(folderId, department, entityType, entityId, classification, query, includeDeleted, page, size, actor);
        } catch (SecurityException e)
        {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, e.getMessage());
        }
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasPermission(null, 'document.file.read')")
    public ResponseEntity<DocumentVaultService.DocumentDto> getDocument(
        @PathVariable UUID id,
        Principal principal
    )
    {
        String actor = resolveAndValidateActor(principal);
        try
        {
            return vaultService.getDocument(id, actor)
                .map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.notFound().build());
        } catch (SecurityException e)
        {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, e.getMessage());
        }
    }

    @PostMapping(value = "/upload", consumes = MediaType.APPLICATION_JSON_VALUE)
    @PreAuthorize("hasPermission(null, 'document.file.upload')")
    public ResponseEntity<DocumentVaultService.DocumentDto> uploadJson(
        @RequestBody JsonUploadRequest request,
        Principal principal
    )
    {
        String actor = resolveAndValidateActor(principal);
        if (request.contentBase64() == null || request.contentBase64().isBlank())
        {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Document content is required");
        }
        byte[] content;
        try
        {
            content = Base64.getDecoder().decode(request.contentBase64());
        } catch (IllegalArgumentException e)
        {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid base64 payload");
        }

        try
        {
            DocumentVaultService.DocumentDto doc = vaultService.uploadDocument(
                request.fileName(),
                request.contentType(),
                content,
                request.folderId(),
                request.department(),
                request.entityType(),
                request.entityId(),
                request.classification(),
                actor
            );
            return ResponseEntity.status(HttpStatus.CREATED).body(doc);
        } catch (SecurityException e)
        {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, e.getMessage());
        } catch (IllegalArgumentException e)
        {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage());
        } catch (IOException e)
        {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Storage failure: " + e.getMessage());
        }
    }

    @PostMapping(value = "/upload", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @PreAuthorize("hasPermission(null, 'document.file.upload')")
    public ResponseEntity<DocumentVaultService.DocumentDto> uploadMultipart(
        @RequestParam("file") MultipartFile file,
        @RequestParam(value = "folderId", required = false) UUID folderId,
        @RequestParam(value = "department", required = false) String department,
        @RequestParam(value = "entityType", required = false) String entityType,
        @RequestParam(value = "entityId", required = false) UUID entityId,
        @RequestParam(value = "classification", required = false) String classification,
        Principal principal
    )
    {
        String actor = resolveAndValidateActor(principal);
        if (file.isEmpty())
        {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Uploaded file cannot be empty");
        }
        try
        {
            byte[] content = file.getBytes();
            DocumentVaultService.DocumentDto doc = vaultService.uploadDocument(
                file.getOriginalFilename(),
                file.getContentType(),
                content,
                folderId,
                department,
                entityType,
                entityId,
                classification,
                actor
            );
            return ResponseEntity.status(HttpStatus.CREATED).body(doc);
        } catch (SecurityException e)
        {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, e.getMessage());
        } catch (IllegalArgumentException e)
        {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage());
        } catch (IOException e)
        {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Storage failure: " + e.getMessage());
        }
    }

    @PutMapping("/{id}/move")
    @PreAuthorize("hasPermission(null, 'document.file.upload')")
    public ResponseEntity<Void> moveDocument(
        @PathVariable UUID id,
        @RequestBody DocumentMoveRequest request,
        Principal principal
    )
    {
        String actor = resolveAndValidateActor(principal);
        try
        {
            vaultService.moveDocument(id, request.newFolderId(), actor);
            return ResponseEntity.noContent().build();
        } catch (SecurityException e)
        {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, e.getMessage());
        } catch (IllegalArgumentException e)
        {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage());
        } catch (IllegalStateException e)
        {
            throw new ResponseStatusException(HttpStatus.CONFLICT, e.getMessage());
        }
    }





    @GetMapping("/{id}/versions")
    @PreAuthorize("hasPermission(null, 'document.file.read')")
    public List<DocumentVaultService.VersionRecord> listVersions(
        @PathVariable UUID id,
        Principal principal
    )
    {
        String actor = resolveAndValidateActor(principal);
        try
        {
            return vaultService.listVersions(id, actor);
        } catch (SecurityException e)
        {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, e.getMessage());
        } catch (IllegalArgumentException e)
        {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, e.getMessage());
        }
    }

    @PostMapping(value = "/{id}/versions", consumes = MediaType.APPLICATION_JSON_VALUE)
    @PreAuthorize("hasPermission(null, 'document.file.upload')")
    public ResponseEntity<DocumentVaultService.DocumentDto> uploadVersionJson(
        @PathVariable UUID id,
        @RequestBody JsonVersionRequest request,
        Principal principal
    )
    {
        String actor = resolveAndValidateActor(principal);
        if (request.contentBase64() == null || request.contentBase64().isBlank())
        {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Version file content is required");
        }
        byte[] content;
        try
        {
            content = Base64.getDecoder().decode(request.contentBase64());
        } catch (IllegalArgumentException e)
        {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid base64 payload");
        }

        try
        {
            DocumentVaultService.DocumentDto updated = vaultService.uploadNewVersion(
                id, request.fileName(), request.contentType(), content, request.comment(), actor
            );
            return ResponseEntity.status(HttpStatus.CREATED).body(updated);
        } catch (SecurityException e)
        {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, e.getMessage());
        } catch (IllegalArgumentException e)
        {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage());
        } catch (IllegalStateException e)
        {
            throw new ResponseStatusException(HttpStatus.CONFLICT, e.getMessage());
        } catch (IOException e)
        {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Storage failure: " + e.getMessage());
        }
    }


    // Download Tokens & Sharing


    @PostMapping("/{id}/token")
    @PreAuthorize("hasPermission(null, 'document.file.read')")
    public Map<String, Object> createDownloadToken(
        @PathVariable UUID id,
        @RequestBody(required = false) TokenRequest request,
        Principal principal
    )
    {
        String actor = resolveAndValidateActor(principal);
        int minutes = (request != null && request.expiryMinutes() != null) ? request.expiryMinutes() : 15;
        Integer versionNumber = (request != null) ? request.versionNumber() : null;
        boolean singleUse = (request == null || request.singleUse() == null) || request.singleUse();

        try
        {
            String token = vaultService.generateDownloadToken(id, versionNumber, minutes, singleUse, actor);
            return Map.of(
                "token", token,
                "downloadUrl", "/api/documents/download/" + token,
                "expiresInMinutes", minutes,
                "singleUse", singleUse
            );
        } catch (SecurityException e)
        {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, e.getMessage());
        } catch (IllegalArgumentException e)
        {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, e.getMessage());
        }
    }

    @PostMapping("/{id}/share")
    @PreAuthorize("hasPermission(null, 'document.file.share')")
    public ResponseEntity<Void> shareDocument(
        @PathVariable UUID id,
        @RequestBody ShareRequest request,
        Principal principal
    )
    {
        String actor = resolveAndValidateActor(principal);
        try
        {
            vaultService.shareDocument(
                id, request.granteeType(), request.granteeId(),
                request.permissionLevel(), request.expiryDays(), actor
            );
            return ResponseEntity.noContent().build();
        } catch (SecurityException e)
        {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, e.getMessage());
        } catch (IllegalArgumentException e)
        {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage());
        } catch (IllegalStateException e)
        {
            throw new ResponseStatusException(HttpStatus.CONFLICT, e.getMessage());
        }
    }

    @GetMapping("/{id}/shares")
    @PreAuthorize("hasPermission(null, 'document.file.read')")
    public List<DocumentVaultService.ShareRecord> listShares(@PathVariable UUID id, Principal principal)
    {
        String actor = resolveAndValidateActor(principal);
        try
        {
            return vaultService.listShares(id, actor);
        } catch (SecurityException e)
        {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, e.getMessage());
        } catch (IllegalArgumentException e)
        {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, e.getMessage());
        }
    }

    @DeleteMapping("/{id}/shares/{shareId}")
    @PreAuthorize("hasPermission(null, 'document.file.share')")
    public ResponseEntity<Void> revokeShare(
        @PathVariable UUID id,
        @PathVariable UUID shareId,
        Principal principal
    )
    {
        String actor = resolveAndValidateActor(principal);
        try
        {
            vaultService.revokeShare(id, shareId, actor);
            return ResponseEntity.noContent().build();
        } catch (SecurityException e)
        {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, e.getMessage());
        } catch (IllegalArgumentException e)
        {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, e.getMessage());
        }
    }

    // Public / Token-authenticated download (Atomic single-use consumption)
    @GetMapping("/download/{token}")
    public ResponseEntity<byte[]> downloadFile(@PathVariable String token)
    {
        try
        {
            DocumentVaultService.DocumentDownload dl = vaultService.retrieveByToken(token);
            MediaType mediaType = MediaType.APPLICATION_OCTET_STREAM;
            if (dl.contentType() != null && !dl.contentType().isBlank())
            {
                try
                {
                    mediaType = MediaType.parseMediaType(dl.contentType());
                } catch (Exception ignored)
                {
                }
            }
            return ResponseEntity.ok()
                .contentType(mediaType)
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + dl.fileName() + "\"")
                .header(HttpHeaders.CACHE_CONTROL, "private, no-cache, no-store, max-age=0, must-revalidate")
                .header(HttpHeaders.PRAGMA, "no-cache")
                .header("X-Content-Type-Options", "nosniff")
                .header("Referrer-Policy", "no-referrer")
                .body(dl.content());
        } catch (IllegalArgumentException e)
        {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, e.getMessage());
        } catch (IllegalStateException e)
        {
            throw new ResponseStatusException(HttpStatus.GONE, e.getMessage());
        } catch (SecurityException e)
        {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, e.getMessage());
        } catch (IOException e)
        {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Failed to retrieve document binary");
        }
    }





    @DeleteMapping("/{id}")
    @PreAuthorize("hasPermission(null, 'document.file.delete')")
    public ResponseEntity<Void> deleteDocument(@PathVariable UUID id, Principal principal)
    {
        String actor = resolveAndValidateActor(principal);
        try
        {
            vaultService.deleteDocument(id, actor);
            return ResponseEntity.noContent().build();
        } catch (SecurityException e)
        {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, e.getMessage());
        } catch (IllegalArgumentException e)
        {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, e.getMessage());
        } catch (IllegalStateException e)
        {
            throw new ResponseStatusException(HttpStatus.CONFLICT, e.getMessage());
        }
    }

    @PostMapping("/{id}/restore")
    @PreAuthorize("hasPermission(null, 'document.file.restore')")
    public ResponseEntity<DocumentVaultService.DocumentDto> restoreDocument(
        @PathVariable UUID id,
        Principal principal
    )
    {
        String actor = resolveAndValidateActor(principal);
        try
        {
            DocumentVaultService.DocumentDto doc = vaultService.restoreDocument(id, actor);
            return ResponseEntity.ok(doc);
        } catch (SecurityException e)
        {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, e.getMessage());
        } catch (IllegalArgumentException e)
        {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, e.getMessage());
        } catch (IllegalStateException e)
        {
            throw new ResponseStatusException(HttpStatus.CONFLICT, e.getMessage());
        }
    }

    @DeleteMapping("/{id}/permanent")
    @PreAuthorize("hasPermission(null, 'document.file.permanent_delete')")
    public ResponseEntity<Void> permanentlyDeleteDocument(
        @PathVariable UUID id,
        Principal principal
    )
    {
        String actor = resolveAndValidateActor(principal);
        try
        {
            vaultService.permanentlyDeleteDocument(id, actor);
            return ResponseEntity.noContent().build();
        } catch (SecurityException e)
        {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, e.getMessage());
        } catch (IllegalArgumentException e)
        {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, e.getMessage());
        } catch (IllegalStateException e)
        {
            throw new ResponseStatusException(HttpStatus.CONFLICT, e.getMessage());
        } catch (IOException e)
        {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Storage purge failure: " + e.getMessage());
        }
    }





    @GetMapping("/{id}/audit")
    @PreAuthorize("hasPermission(null, 'document.file.read')")
    public List<DocumentVaultService.DocumentAuditEntry> getAuditLogs(
        @PathVariable UUID id,
        Principal principal
    )
    {
        String actor = resolveAndValidateActor(principal);
        try
        {
            return vaultService.getAuditLogs(id, actor);
        } catch (SecurityException e)
        {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, e.getMessage());
        }
    }

    @GetMapping("/audit")
    @PreAuthorize("hasAnyRole('ADMIN','MANAGEMENT')")
    public List<DocumentVaultService.DocumentAuditEntry> getGlobalAuditLogs(Principal principal)
    {
        String actor = resolveAndValidateActor(principal);
        return vaultService.getAuditLogs(null, actor);
    }

    @GetMapping("/metrics")
    @PreAuthorize("hasAnyRole('ADMIN','MANAGEMENT')")
    public DocumentVaultService.DocumentMetrics getMetrics(Principal principal)
    {
        String actor = resolveAndValidateActor(principal);
        return vaultService.getMetrics(actor);
    }





    @GetMapping("/entities/{entityType}/{entityId}")
    @PreAuthorize("hasPermission(null, 'document.file.read')")
    public DocumentVaultService.DocumentPage getEntityDocuments(
        @PathVariable String entityType,
        @PathVariable UUID entityId,
        @RequestParam(value = "page", defaultValue = "1") int page,
        @RequestParam(value = "size", defaultValue = "50") int size,
        Principal principal
    )
    {
        String actor = resolveAndValidateActor(principal);
        return vaultService.listDocuments(null, null, entityType, entityId, null, null, false, page, size, actor);
    }
}
