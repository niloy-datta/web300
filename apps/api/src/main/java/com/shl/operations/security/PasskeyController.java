package com.shl.operations.security;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.security.Principal;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/auth/mfa/passkeys")
class PasskeyController
{
    private final PasskeyService passkeys;

    PasskeyController(PasskeyService passkeys)
    {
        this.passkeys = passkeys;
    }

    record Reauth(@NotBlank @Size(max=256) String password, @NotBlank @Size(max=40) String code)
    {}
    record Finish(@NotNull UUID id, @NotBlank @Size(max=24000) String response, @NotBlank @Size(max=80) String label)
    {}
    record Remove(@NotBlank @Size(max=1400) String id, @NotBlank @Size(max=256) String password,
        @NotBlank @Size(max=40) String code)
        {}

    @GetMapping
    PasskeyService.Status status(Principal principal)
    {
        return passkeys.status(principal.getName());
    }

    @PostMapping("/begin")
    PasskeyService.Options begin(Principal principal, @Valid @RequestBody Reauth input)
    {
        return passkeys.beginRegistration(principal.getName(), input.password(), input.code());
    }

    @PostMapping("/finish")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void finish(Principal principal, @Valid @RequestBody Finish input)
    {
        passkeys.finishRegistration(principal.getName(), input.id(), input.response(), input.label());
    }

    @PostMapping("/remove")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void remove(Principal principal, @Valid @RequestBody Remove input)
    {
        passkeys.remove(principal.getName(), input.id(), input.password(), input.code());
    }
}
