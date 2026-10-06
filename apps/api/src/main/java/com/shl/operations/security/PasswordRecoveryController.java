package com.shl.operations.security;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/** Anonymous forgotten-password endpoints. Responses never reveal whether an account exists. */
@RestController
@RequestMapping("/api/auth/password-recovery")
class PasswordRecoveryController
{
    private final PasswordRecovery recovery;

    PasswordRecoveryController(PasswordRecovery recovery)
    {
        this.recovery = recovery;
    }

    record Request(@Size(max = 254) String username)
    {}

    record Redeem(@NotBlank @Size(max = 64) String token)
    {}

    @PostMapping
    ResponseEntity<Map<String, Boolean>> request(@Valid @RequestBody Request input)
    {
        if (!recovery.enabled())
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Password recovery is not configured");
        recovery.request(input.username());
        return ResponseEntity.status(HttpStatus.ACCEPTED).body(Map.of("accepted", true));
    }

    @PostMapping("/redeem")
    Map<String, String> redeem(@Valid @RequestBody Redeem input)
    {
        return recovery.redeem(input.token());
    }
}
