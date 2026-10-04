package com.shl.operations.security;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.security.Principal;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

/** SENTINEL device endpoints: the anonymous proof challenge, employee self-service and the IT command center. */
@RestController
public class DeviceController
{
    private final DeviceService devices;
    private final DeviceAdminService admin;
    private final DeviceSetupCodes setupCodes;

    public DeviceController(DeviceService devices, DeviceAdminService admin, DeviceSetupCodes setupCodes)
    {
        this.devices = devices;
        this.admin = admin;
        this.setupCodes = setupCodes;
    }

    public record Reason(@NotBlank @Size(max = 200) String reason)
    {}
    public record Approval(@NotBlank @Size(max = 200) String reason, @NotBlank @Size(max = 40) String code,
        @Min(1) @Max(365) Integer validDays)
        {}
    public record StepUpReason(@NotBlank @Size(max = 200) String reason, @NotBlank @Size(max = 40) String code)
    {}
    public record Policy(@Min(1) @Max(10) int maxDevices, @Min(1) @Max(90) int trustDays,
        @Min(5) @Max(240) int idleMinutes, boolean allowMobile,
        @NotBlank @Size(max = 200) String reason, @NotBlank @Size(max = 40) String code)
        {}
    public record Limit(@Min(0) @Max(10) Integer maxDevices, Boolean allowMobile,
        @NotBlank @Size(max = 200) String reason, @NotBlank @Size(max = 40) String code)
        {}

    @PostMapping("/api/auth/device-challenge")
    public ResponseEntity<Map<String, Object>> challenge()
    {
        DeviceService.Challenge c = devices.issueChallenge();
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
            .body(Map.of("id", c.id(), "nonce", c.nonce(), "mode", devices.mode().name()));
    }



    @GetMapping("/api/auth/devices")
    public List<Map<String, Object>> mine(Principal principal)
    {
        return admin.mine(principal.getName());
    }

    @PostMapping("/api/auth/devices/{id}/revoke")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void reportLost(@PathVariable UUID id, @RequestBody(required = false) Map<String, String> body,
        Principal principal)
    {
        String reason = body == null ? null : body.get("reason");
        admin.revokeOwn(principal.getName(), id, reason == null ? null : reason.substring(0, Math.min(200, reason.length())));
    }



    @GetMapping("/api/security/devices")
    @PreAuthorize("hasPermission(null, 'security.device.read')")
    public Map<String, Object> list(@RequestParam(required = false) String status)
    {
        if (status != null && !status.matches("[A-Z_]{4,20}")) status = null;
        return Map.of("mode", devices.mode().name(), "devices", admin.list(status));
    }

    /** IT hands the employee this one-time code; typed once on a new device, it trusts that device. */
    @PostMapping("/api/security/staff/{staffId}/device-setup-code")
    @PreAuthorize("hasAuthority('ACCOUNT_ADMIN')")
    public DeviceSetupCodes.Issued setupCode(@PathVariable UUID staffId, Principal principal)
    {
        return setupCodes.issue(principal.getName(), staffId);
    }

    @GetMapping("/api/security/devices/{id}/history")
    @PreAuthorize("hasPermission(null, 'security.device.audit.read')")
    public List<Map<String, Object>> history(@PathVariable UUID id)
    {
        return admin.history(id);
    }

    @PostMapping("/api/security/devices/{id}/approve")
    @PreAuthorize("hasPermission(null, 'security.device.approve')")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void approve(@PathVariable UUID id, @Valid @RequestBody Approval input, Principal principal)
    {
        admin.approve(principal.getName(), id, input.reason(), input.code(), input.validDays());
    }

    @PostMapping("/api/security/devices/{id}/reject")
    @PreAuthorize("hasPermission(null, 'security.device.reject')")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void reject(@PathVariable UUID id, @Valid @RequestBody Reason input, Principal principal)
    {
        admin.reject(principal.getName(), id, input.reason());
    }

    @PostMapping("/api/security/devices/{id}/suspend")
    @PreAuthorize("hasPermission(null, 'security.device.suspend')")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void suspend(@PathVariable UUID id, @Valid @RequestBody Reason input, Principal principal)
    {
        admin.suspend(principal.getName(), id, input.reason());
    }

    @PostMapping("/api/security/devices/{id}/resume")
    @PreAuthorize("hasPermission(null, 'security.device.approve')")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void resume(@PathVariable UUID id, @Valid @RequestBody StepUpReason input, Principal principal)
    {
        admin.resume(principal.getName(), id, input.reason(), input.code());
    }

    @PostMapping("/api/security/devices/{id}/revoke")
    @PreAuthorize("hasPermission(null, 'security.device.revoke')")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void revoke(@PathVariable UUID id, @Valid @RequestBody Reason input, Principal principal)
    {
        admin.revoke(principal.getName(), id, input.reason());
    }

    @PostMapping("/api/security/devices/{id}/compromised")
    @PreAuthorize("hasPermission(null, 'security.incident.manage')")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void compromised(@PathVariable UUID id, @Valid @RequestBody Reason input, Principal principal)
    {
        admin.markCompromised(principal.getName(), id, input.reason());
    }

    @GetMapping("/api/security/device-policy")
    @PreAuthorize("hasPermission(null, 'security.device.read')")
    public Map<String, Object> policy()
    {
        return admin.policy();
    }

    @PutMapping("/api/security/device-policy")
    @PreAuthorize("hasPermission(null, 'security.device.policy.update')")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void updatePolicy(@Valid @RequestBody Policy input, Principal principal)
    {
        admin.updatePolicy(principal.getName(), input.maxDevices(), input.trustDays(), input.idleMinutes(),
            input.allowMobile(), input.reason(), input.code());
    }

    @PutMapping("/api/security/staff/{staffId}/device-limit")
    @PreAuthorize("hasPermission(null, 'security.device.policy.update')")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void setLimit(@PathVariable UUID staffId, @Valid @RequestBody Limit input, Principal principal)
    {
        admin.setLimit(principal.getName(), staffId, input.maxDevices(), input.allowMobile(), input.reason(),
            input.code());
    }

    @GetMapping("/api/security/staff/{staffId}/sessions")
    @PreAuthorize("hasPermission(null, 'security.session.read')")
    public List<Map<String, Object>> sessions(@PathVariable UUID staffId)
    {
        return admin.sessions(staffId);
    }

    @PostMapping("/api/security/sessions/{sessionId}/revoke")
    @PreAuthorize("hasPermission(null, 'security.session.revoke')")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void revokeSession(@PathVariable UUID sessionId, @Valid @RequestBody Reason input, Principal principal)
    {
        admin.revokeSession(principal.getName(), sessionId, input.reason());
    }

    @PostMapping("/api/security/staff/{staffId}/sessions/revoke-all")
    @PreAuthorize("hasPermission(null, 'security.session.revoke_all')")
    public Map<String, Object> revokeAll(@PathVariable UUID staffId, @Valid @RequestBody Reason input,
        Principal principal)
    {
        return Map.of("ended", admin.revokeAllSessions(principal.getName(), staffId, input.reason()));
    }
}
