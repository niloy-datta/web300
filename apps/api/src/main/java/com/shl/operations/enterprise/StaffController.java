package com.shl.operations.enterprise;

import com.shl.operations.security.StaffRoles;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/staff")
public class StaffController
{
    private final JdbcTemplate db;
    private final PasswordEncoder passwords;
    private final AuditService audit;
    private static final Set<String> ROLES=StaffRoles.ALL;
    public StaffController(JdbcTemplate db,PasswordEncoder passwords,AuditService audit)
    {
        this.db=db;this.passwords=passwords;this.audit=audit;
    }
    public record NewStaff(@NotBlank @Pattern(regexp="[A-Za-z0-9._-]{3,80}") String username,
        @NotBlank @Size(min=16,max=128) String password,@NotBlank String role,
        @Size(max=120) String fullName,@Email @Size(max=254) String email,
        @Size(max=400000) @Pattern(regexp=PHOTO) String photo)
        {
            public NewStaff(String username,String password,String role)
            {
                this(username,password,role,null,null,null);
            }
        }
    public record Profile(@Size(max=120) String fullName,@Email @Size(max=254) String email,
        @Size(max=400000) @Pattern(regexp=PHOTO) String photo)
    {
    }
    /** A small inline picture: JPEG, PNG or WebP as a base64 data URL. */
    static final String PHOTO="data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+";
    public record ChangeAccess(@NotBlank String role,boolean enabled)
    {
    }
    public record ChangePassword(@NotBlank String currentPassword,
        @NotBlank @Size(min=16,max=128) String newPassword)
        {
        }
    private void role(String name)
    {
        if (!ROLES.contains(name)) throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Invalid staff role");
    }
    @GetMapping("/options")
    @PreAuthorize("isAuthenticated()")
    public List<Map<String,Object>> options()
    {
        return db.queryForList("""
            SELECT id,username,role FROM staff_users WHERE enabled=true ORDER BY username LIMIT 200
            """);
    }
    @GetMapping
    @PreAuthorize("hasRole('ADMIN')")
    public Pages.Result list(@RequestParam(defaultValue="0") int page,
        @RequestParam(defaultValue="20") int size)
    {
        return Pages.of(db,"id,username,role,enabled,created_at,password_changed_at,full_name,email,photo",
            "FROM staff_users","",new Object[]{},
            "ORDER BY created_at DESC,id DESC",page,size);
    }
    @PostMapping
    @PreAuthorize("hasAuthority('ACCOUNT_ADMIN')")
    @Transactional
    @ResponseStatus(HttpStatus.CREATED)
    public Map<String,Object> create(@Valid @RequestBody NewStaff input)
    {
        role(input.role());
        UUID id=UUID.randomUUID();
        // Case-insensitive: authorization lists (e.g. COMMISSION_AUTHORIZED_USERS) and the vault

        Long existing=db.queryForObject("SELECT count(*) FROM staff_users WHERE lower(username)=lower(?)",
            Long.class,input.username().trim());
        if (existing!=null && existing>0)
            throw new ResponseStatusException(HttpStatus.CONFLICT,"Username already exists");
        String email=blank(input.email());
        uniqueEmail(email,id);
        db.update("""
            INSERT INTO staff_users(id,username,password_hash,role,enabled,password_changed_at,full_name,email,photo)
            VALUES(?,?,?,?,true,now(),?,?,?)
            """,id,input.username().trim(),passwords.encode(input.password()),input.role(),
            blank(input.fullName()),email,blank(input.photo()));
        audit.log("CREATED","STAFF",id,"Role "+input.role());
        return db.queryForMap("SELECT id,username,role,enabled,created_at,full_name,email FROM staff_users WHERE id=?",id);
    }
    @PatchMapping("/{id}/profile")
    @PreAuthorize("hasAuthority('ACCOUNT_ADMIN')")
    @Transactional
    public Map<String,Object> changeProfile(@PathVariable UUID id,@Valid @RequestBody Profile input)
    {
        String email=blank(input.email());
        uniqueEmail(email,id);
        int updated=db.update("UPDATE staff_users SET full_name=?,email=?,photo=? WHERE id=?",
            blank(input.fullName()),email,blank(input.photo()),id);
        if (updated==0) throw new ResponseStatusException(HttpStatus.NOT_FOUND,"Staff account not found");
        audit.log("PROFILE_CHANGED","STAFF",id,"Name, email or photo updated");
        return db.queryForMap("SELECT id,username,role,enabled,created_at,full_name,email FROM staff_users WHERE id=?",id);
    }
    private static String blank(String value)
    {
        return value==null || value.isBlank() ? null : value.trim();
    }
    private void uniqueEmail(String email,UUID self)
    {
        if (email==null) return;
        Long taken=db.queryForObject("SELECT count(*) FROM staff_users WHERE lower(email)=lower(?) AND id<>?",
            Long.class,email,self);
        if (taken!=null && taken>0)
            throw new ResponseStatusException(HttpStatus.CONFLICT,"Email already belongs to another account");
    }
    @PatchMapping("/{id}/access")
    @PreAuthorize("hasAuthority('ACCOUNT_ADMIN')")
    @Transactional
    public Map<String,Object> changeAccess(@PathVariable UUID id,@Valid @RequestBody ChangeAccess input)
    {
        role(input.role());
        var staff=db.queryForList("SELECT * FROM staff_users WHERE id=? FOR UPDATE",id)
            .stream().findFirst().orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        String username=(String)staff.get("username");
        if (username.equals(audit.actor()) && (!input.enabled() || !StaffRoles.isFullAccess(input.role())))
            throw new ResponseStatusException(HttpStatus.CONFLICT,"Cannot remove your own admin access");
        if (StaffRoles.isFullAccess((String)staff.get("role")) && (!input.enabled() || !StaffRoles.isFullAccess(input.role())))
        {
            Long admins=db.queryForObject("""
                SELECT count(*) FROM staff_users WHERE role IN ('ADMIN','CEO','MD','IT') AND enabled=true
                """,Long.class);
            if (admins!=null && admins<=1)
                throw new ResponseStatusException(HttpStatus.CONFLICT,"At least one active admin required");
        }
        db.update("UPDATE staff_users SET role=?,enabled=? WHERE id=?",input.role(),input.enabled(),id);
        // Permissions change must not leave old role-bearing sessions active.
        db.update("UPDATE auth_sessions SET revoked_at=now() WHERE staff_id=? AND revoked_at IS NULL",id);
        audit.log("ACCESS_CHANGED","STAFF",id,"Role "+input.role()+", enabled "+input.enabled());
        return db.queryForMap("SELECT id,username,role,enabled,created_at FROM staff_users WHERE id=?",id);
    }
    @PostMapping("/password")
    @PreAuthorize("isAuthenticated()")
    @Transactional
    public Map<String,Boolean> changePassword(@Valid @RequestBody ChangePassword input)
    {
        var me=db.queryForMap("SELECT id,password_hash FROM staff_users WHERE username=? FOR UPDATE",audit.actor());
        if (!passwords.matches(input.currentPassword(),(String)me.get("password_hash")))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Current password is incorrect");
        if (input.newPassword().equals(input.currentPassword()))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Choose a different password");
        UUID id=(UUID)me.get("id");
        db.update("UPDATE staff_users SET password_hash=?,password_changed_at=now() WHERE id=?",
            passwords.encode(input.newPassword()),id);
        db.update("UPDATE auth_sessions SET revoked_at=now() WHERE staff_id=? AND revoked_at IS NULL",id);
        audit.log("PASSWORD_CHANGED","STAFF",id,"Self-service password change");
        return Map.of("ok",true);
    }

    public record ResetStaffPassword(@NotBlank @Size(max=256) String adminPassword,
        @NotBlank @Size(min=16,max=128) String newPassword)
        {
        }

    @PostMapping("/{id}/password-reset")
    @PreAuthorize("hasAuthority('ACCOUNT_ADMIN')")
    @Transactional
    public Map<String,Boolean> resetStaffPassword(@PathVariable UUID id,
        @Valid @RequestBody ResetStaffPassword input)
    {
        String adminName=audit.actor();
        Map<String,Object> admin=db.queryForMap(
            "SELECT id,password_hash FROM staff_users WHERE username=?",adminName);
        if (id.equals(admin.get("id")))
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "Use account security to change your own password");
        if (!passwords.matches(input.adminPassword(),(String)admin.get("password_hash")))
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED,
                "Administrator verification failed");
        List<Map<String,Object>> rows=db.queryForList(
            "SELECT id,password_hash FROM staff_users WHERE id=? FOR UPDATE",id);
        if (rows.isEmpty())
            throw new ResponseStatusException(HttpStatus.NOT_FOUND,"Staff account not found");
        if (passwords.matches(input.newPassword(),(String)rows.getFirst().get("password_hash")))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "Choose a different password");
        db.update("UPDATE staff_users SET password_hash=?,password_changed_at=now() WHERE id=?",
            passwords.encode(input.newPassword()),id);
        db.update("UPDATE auth_sessions SET revoked_at=now() WHERE staff_id=? AND revoked_at IS NULL",id);
        audit.log("PASSWORD_RESET","STAFF",id,"Verified administrator recovery");
        return Map.of("ok",true);
    }
}
