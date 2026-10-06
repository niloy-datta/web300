package com.shl.operations.security;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.security.Principal;
import java.util.List;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/auth/sessions")
public class SessionController
{
    private final SessionService sessions;
    public SessionController(SessionService sessions)
    {
        this.sessions=sessions;
    }

    public record Login(@NotBlank @Size(max=254) String username,
        @NotBlank @Size(max=256) String password,
        @Size(max=40) String code, @Size(max=6) String emailCode,
        UUID passkeyId, @Size(max=24000) String passkeyResponse, @Valid DeviceProof device)
        {
        }

    /** Silent device proof: public key and signature from the browser's non-extractable key. */
    public record DeviceProof(@NotBlank @Size(max=400) String publicKey, @NotNull UUID challengeId,
        @NotBlank @Size(max=100) String signature, @Size(max=80) String name,
        @Size(max=40) String browser, @Size(max=40) String os, boolean mobile)
        {
            DeviceService.Proof toProof()
            {
                return new DeviceService.Proof(publicKey, challengeId, signature, name, browser, os, mobile);
            }
        }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public SessionService.Granted login(@Valid @RequestBody Login input)
    {
        return sessions.login(input.username(),input.password(),input.code(),input.emailCode(),
            input.passkeyId(),input.passkeyResponse(),input.device()==null ? null : input.device().toProof());
    }

    @ExceptionHandler(DeviceService.Blocked.class)
    public ResponseEntity<Map<String,Object>> deviceBlocked(DeviceService.Blocked blocked)
    {
        // Reached only after the password and the device signature were both valid.
        Map<String,Object> body=new HashMap<>();
        body.put("deviceState",blocked.state);
        if (blocked.deviceId!=null) body.put("deviceId",blocked.deviceId);
        return ResponseEntity.status(HttpStatus.FORBIDDEN).header("X-SHL-Device-State",blocked.state)
            .header("Cache-Control","no-store").body(body);
    }

    @ExceptionHandler(PasskeyService.Required.class)
    public ResponseEntity<PasskeyService.Options> passkeyChallenge(PasskeyService.Required challenge)
    {
        return ResponseEntity.status(HttpStatus.PRECONDITION_REQUIRED)
            .header("X-SHL-Login-Challenge", "passkey")
            .header("Cache-Control", "no-store").body(challenge.options);
    }

    @ExceptionHandler(DeviceSetupCodes.Required.class)
    public ResponseEntity<Void> setupCodeChallenge(DeviceSetupCodes.Required challenge)
    {
        return ResponseEntity.status(HttpStatus.PRECONDITION_REQUIRED)
            .header("X-SHL-Login-Challenge", "setup-code")
            .header("Cache-Control", "no-store").build();
    }

    @ExceptionHandler(EmailLoginOtp.Required.class)
    public ResponseEntity<Void> emailChallenge(EmailLoginOtp.Required challenge)
    {
        return ResponseEntity.status(HttpStatus.PRECONDITION_REQUIRED)
            .header("X-SHL-Login-Challenge", challenge.challengeType())
            .header("Cache-Control", "no-store").build();
    }

    @GetMapping
    public List<Map<String,Object>> list(Principal principal,
        @RequestHeader("Authorization") String authorization)
    {
        String token=authorization.startsWith("Bearer ") ? authorization.substring(7) : "";
        var current=sessions.validate(token);
        return sessions.list(principal.getName()).stream().map(row ->
        {
            Map<String,Object> result=new HashMap<>(row);
            result.put("current",current!=null && current.sessionId().equals(row.get("id")));
            return result;
        }).toList();
    }

    @DeleteMapping("/current")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void logout(@RequestHeader("Authorization") String authorization)
    {
        String token=authorization.startsWith("Bearer ") ? authorization.substring(7) : "";
        if (!sessions.revokeCurrent(token))
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED,"Session invalid");
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void revoke(@PathVariable UUID id,Principal principal)
    {
        sessions.revokeOwned(principal.getName(),id);
    }
}
