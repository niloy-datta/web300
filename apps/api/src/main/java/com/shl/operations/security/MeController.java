package com.shl.operations.security;

import java.util.Map;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController @RequestMapping("/api/me")
public class MeController
{
    /**
     * role is the access role the workspace gates on (ADMIN for CEO, MD and IT);
     * designation is the stored staff role, shown to the user.
     */
    @GetMapping
    public Map<String,String> me(Authentication auth)
    {
        String designation=auth.getAuthorities().stream().map(a->a.getAuthority())
            .filter(r->r.startsWith("ROLE_")).findFirst().orElse("ROLE_UNKNOWN").substring(5);
        return Map.of("username",auth.getName(),"role",StaffRoles.accessRole(designation),
            "designation",designation);
    }
}
