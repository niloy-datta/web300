package com.shl.operations.mailintelligence;

import static com.shl.operations.mailintelligence.MailAccess.CONFIGURE;
import static com.shl.operations.mailintelligence.MailAccess.READ;

import com.shl.operations.mailintelligence.MailIntelligenceService.CreateMailbox;
import com.shl.operations.mailintelligence.MailIntelligenceService.MessageFilter;
import com.shl.operations.mailintelligence.MailIntelligenceService.OwnerFilter;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * Mail Intelligence API. Monitoring endpoints need IT access (explicit permission, IT team membership or
 * the ADMIN role); the service enforces mailbox scope in SQL. The /my endpoints are the read-only owner
 * self view: any signed-in staff member sees only mailboxes linked to their own account. The owner view is
 * off unless {@code mail.owner-view.enabled=true} (env {@code MAIL_OWNER_VIEW_ENABLED}); while off, the /my
 * endpoints return 404 and only the IT team sees mail.
 */
@RestController
@RequestMapping("/api/mail")
public class MailIntelligenceController
{
    public record CreateMailboxRequest(
        @NotBlank @Email @Size(max = 254) String address,
        @NotBlank @Size(max = 120) String displayName,
        @NotBlank @Size(max = 128) String authorizationCode,
        @Size(max = 120) String inboundFolder,
        @Size(max = 120) String sentFolder,
        @Size(max = 80) String ownerUsername)
    {
    }

    public record TeamMemberRequest(@NotBlank @Size(max = 80) String username)
    {
    }

    public record OwnerRequest(@Size(max = 80) String username)
    {
    }

    private final MailAccess access;
    private final MailIntelligenceService service;
    private final boolean ownerViewEnabled;

    public MailIntelligenceController(MailAccess access, MailIntelligenceService service,
        @Value("${mail.owner-view.enabled:${MAIL_OWNER_VIEW_ENABLED:false}}") boolean ownerViewEnabled)
    {
        this.access = access;
        this.service = service;
        this.ownerViewEnabled = ownerViewEnabled;
    }

    @GetMapping("/overview")
    public Map<String, Object> overview()
    {
        access.requirePermission(READ);
        return service.overview(access.currentStaffId());
    }

    @GetMapping("/messages/{id}/content")
    public Map<String, Object> content(@PathVariable UUID id)
    {
        access.requirePermission(READ);
        return service.content(access.currentStaffId(), id);
    }

    @GetMapping("/mailboxes")
    public List<Map<String, Object>> mailboxes()
    {
        access.requirePermission(READ);
        return service.mailboxes(access.currentStaffId());
    }

    @GetMapping("/messages")
    public Map<String, Object> messages(
        @RequestParam(required = false) UUID mailboxId,
        @RequestParam(required = false) String direction,
        @RequestParam(required = false) String viewed,
        @RequestParam(required = false) String q,
        @RequestParam(required = false) LocalDate from,
        @RequestParam(required = false) LocalDate to,
        @RequestParam(defaultValue = "0") int page,
        @RequestParam(defaultValue = "25") int size)
    {
        access.requirePermission(READ);
        return service.messages(access.currentStaffId(),
            new MessageFilter(mailboxId, direction, viewed, q, from, to, page, size));
    }

    @GetMapping("/messages/{id}")
    public Map<String, Object> message(@PathVariable UUID id)
    {
        access.requirePermission(READ);
        return service.message(access.currentStaffId(), id);
    }

    @PostMapping("/messages/{id}/views")
    public Map<String, Object> recordView(@PathVariable UUID id)
    {
        access.requirePermission(READ);
        return service.recordView(access.currentStaffId(), currentActor(), id);
    }

    @GetMapping("/audit")
    public List<Map<String, Object>> audit(@RequestParam(defaultValue = "100") int limit)
    {
        access.requirePermission(READ);
        return service.viewAudit(access.currentStaffId(), limit);
    }

    @PostMapping("/mailboxes")
    @ResponseStatus(HttpStatus.CREATED)
    public Map<String, Object> createMailbox(@Valid @RequestBody CreateMailboxRequest request)
    {
        access.requirePermission(CONFIGURE);
        return service.createMailbox(access.currentStaffId(), currentActor(), new CreateMailbox(
            request.address(), request.displayName(), request.authorizationCode(),
            request.inboundFolder(), request.sentFolder(), request.ownerUsername()));
    }

    @PostMapping("/mailboxes/{id}/test-connection")
    public Map<String, Object> testConnection(@PathVariable UUID id)
    {
        access.requirePermission(CONFIGURE);
        return service.testConnection(access.currentStaffId(), currentActor(), id);
    }

    @PostMapping("/mailboxes/{id}/sync")
    public Map<String, Object> sync(@PathVariable UUID id)
    {
        access.requirePermission(CONFIGURE);
        return service.syncMailbox(access.currentStaffId(), id);
    }

    /** What the caller can do here. Never 403: the UI uses it to pick the owner view or the IT desk. */
    @GetMapping("/access")
    public Map<String, Object> accessSummary()
    {
        Map<String, Object> summary = service.accessSummary(access.currentStaffId());
        summary.put("ownerViewEnabled", ownerViewEnabled);
        return summary;
    }

    @PutMapping("/mailboxes/{id}/owner")
    public Map<String, Object> setOwner(@PathVariable UUID id, @Valid @RequestBody OwnerRequest request)
    {
        access.requireTeamManagement();
        return service.setOwner(access.currentStaffId(), id, request.username());
    }

    @GetMapping("/team")
    public List<Map<String, Object>> team()
    {
        access.requirePermission(READ);
        access.currentStaffId();
        return service.team();
    }

    @PostMapping("/team")
    public List<Map<String, Object>> addTeamMember(@Valid @RequestBody TeamMemberRequest request)
    {
        access.requireTeamManagement();
        return service.addTeamMember(currentActor(), request.username());
    }

    @DeleteMapping("/team/{staffId}")
    public List<Map<String, Object>> removeTeamMember(@PathVariable UUID staffId)
    {
        access.requireTeamManagement();
        return service.removeTeamMember(currentActor(), staffId);
    }



    @GetMapping("/my/mailboxes")
    public List<Map<String, Object>> myMailboxes()
    {
        requireOwnerView();
        return service.ownedMailboxes(access.currentStaffId());
    }

    @GetMapping("/my/messages")
    public Map<String, Object> myMessages(
        @RequestParam(required = false) UUID mailboxId,
        @RequestParam(required = false) String direction,
        @RequestParam(required = false) String viewed,
        @RequestParam(required = false) String q,
        @RequestParam(defaultValue = "0") int page,
        @RequestParam(defaultValue = "25") int size)
    {
        requireOwnerView();
        return service.ownedMessages(access.currentStaffId(),
            new OwnerFilter(mailboxId, direction, viewed, q, page, size));
    }

    /** Staff self access to mail is switched off until the company enables it. */
    private void requireOwnerView()
    {
        if (!ownerViewEnabled)
        {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Personal mail view is not enabled");
        }
    }

    private static String currentActor()
    {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        return auth == null ? "unknown" : auth.getName();
    }
}
