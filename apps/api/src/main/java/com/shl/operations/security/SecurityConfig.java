package com.shl.operations.security;

import java.util.UUID;
import jakarta.servlet.DispatcherType;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.security.config.http.SessionCreationPolicy;

@Configuration
@EnableMethodSecurity
public class SecurityConfig
{
    @Bean PasswordEncoder passwordEncoder()
    {
        return new BCryptPasswordEncoder();
    }

    @Bean UserDetailsService users(JdbcTemplate db)
    {
        return username -> db.query("SELECT username, password_hash, role, enabled FROM staff_users WHERE username = ?",
            (rs, row) -> User.withUsername(rs.getString("username"))
                .password(rs.getString("password_hash"))
                .authorities(StaffRoles.authorityNames(rs.getString("role")))
                .disabled(!rs.getBoolean("enabled")).build(), username)
            .stream().findFirst().orElseThrow(() -> new UsernameNotFoundException("Invalid credentials"));
    }

    @Bean ApplicationRunner bootstrapAdmin(JdbcTemplate db, PasswordEncoder encoder,
        @Value("${BOOTSTRAP_ADMIN_USERNAME}") String username,
        @Value("${BOOTSTRAP_ADMIN_PASSWORD}") String password,
        @Value("${SHL_DEPLOYMENT_MODE:development}") String deploymentMode,
        @Value("${spring.profiles.active:}") String profiles,
        @Value("${MFA_ENFORCEMENT_ENABLED:false}") boolean mfaRequired,
        @Value("${MFA_ENCRYPTION_KEY:}") String mfaKey,
        @Value("${SHL_ALLOW_PASSWORD_ONLY_LOGIN:false}") boolean allowPasswordOnly)
    {
        return args ->
        {
            ReleaseSafety.verify(deploymentMode, profiles, mfaRequired, mfaKey, allowPasswordOnly);
            Integer count = db.queryForObject("SELECT count(*) FROM staff_users", Integer.class);
            if (ReleaseSafety.isProduction(deploymentMode, profiles))
            {
                if (count == null || count == 0)
                    throw new IllegalStateException("Production bootstrap forbidden: provision staff via approved secure migration");
                return;
            }
            if (username.isBlank() || password.length() < 16 || password.startsWith("replace-"))
                throw new IllegalStateException("Set a unique admin password of at least 16 characters");
            if (count != null && count == 0) db.update(
                "INSERT INTO staff_users (id, username, password_hash, role, enabled) VALUES (?, ?, ?, 'ADMIN', true)",
                UUID.randomUUID(), username, encoder.encode(password));
        };
    }

    @Bean
    public org.springframework.security.access.expression.method.MethodSecurityExpressionHandler methodSecurityExpressionHandler(
        com.shl.operations.accesscontrol.ShlPermissionEvaluator permissionEvaluator)
    {
        var handler = new org.springframework.security.access.expression.method.DefaultMethodSecurityExpressionHandler();
        handler.setPermissionEvaluator(permissionEvaluator);
        return handler;
    }

    @Bean SecurityFilterChain filterChain(HttpSecurity http, BearerSessionFilter sessionFilter) throws Exception
    {
        return http.csrf(csrf -> csrf.disable())
            .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .authorizeHttpRequests(a -> a


                .dispatcherTypeMatchers(DispatcherType.ERROR).permitAll()
                .requestMatchers("/actuator/health").permitAll()
                .requestMatchers(HttpMethod.POST, "/api/auth/sessions").permitAll()

                .requestMatchers(HttpMethod.POST, "/api/auth/device-challenge").permitAll()
                // Anonymous forgotten-password flow: mail goes only to the configured recovery address.
                .requestMatchers(HttpMethod.POST, "/api/auth/password-recovery", "/api/auth/password-recovery/redeem").permitAll()
                // Fine-grained security.* permissions are enforced per method with @PreAuthorize.
                .requestMatchers("/api/auth/devices/**", "/api/auth/devices", "/api/security/**").authenticated()

                .requestMatchers(HttpMethod.POST, "/api/integrations/website/leads").permitAll()
                .requestMatchers("/api/auth/sessions/**", "/api/auth/sessions", "/api/auth/mfa/**").authenticated()
                .requestMatchers(HttpMethod.GET, "/api/me", "/api/me/effective-permissions").authenticated()
                .requestMatchers("/api/enterprise/access-control/**", "/api/access-control/**").authenticated()
                .requestMatchers("/api/documents/download/**", "/api/enterprise/documents/download/**").permitAll()
                .requestMatchers("/api/documents/**", "/api/enterprise/documents/**").authenticated()

                .requestMatchers("/api/staff/password", "/api/staff/options").authenticated()
                .requestMatchers("/api/staff/**", "/api/staff").hasRole("ADMIN")
                .requestMatchers("/api/audit/**", "/api/audit").hasAnyRole("ADMIN","MANAGEMENT")
                .requestMatchers(HttpMethod.GET, "/api/dedup/candidates")
                    .hasAnyRole("ADMIN","MANAGEMENT")
                .requestMatchers(HttpMethod.GET,"/api/workspace/overview").hasAnyRole("ADMIN","MANAGEMENT","BD","SOURCING","LOGISTICS","FINANCE")
                .requestMatchers("/api/command-center/**").hasAnyRole("ADMIN","MANAGEMENT")
                .requestMatchers("/api/supplier-compliance/**")
                    .hasAnyRole("ADMIN","MANAGEMENT","SOURCING","BD")
                .requestMatchers("/api/entities/**", "/api/entities")
                    .hasAnyRole("ADMIN","MANAGEMENT","BD","SOURCING")
                .requestMatchers(HttpMethod.GET, "/api/alerts")
                    .hasAnyRole("ADMIN","MANAGEMENT","BD","SOURCING","LOGISTICS","FINANCE")
                .requestMatchers("/api/growth/leads/**", "/api/growth/leads")
                    .hasAnyRole("ADMIN","MANAGEMENT","BD")
                .requestMatchers("/api/growth/projects/**", "/api/growth/projects")
                    .hasAnyRole("ADMIN","MANAGEMENT","BD","SOURCING","LOGISTICS","FINANCE")
                .requestMatchers(HttpMethod.GET, "/api/costs/profitability")
                    .hasAnyRole("ADMIN","MANAGEMENT","FINANCE")
                .requestMatchers("/api/costs/commissions/**", "/api/costs/commissions")
                    .authenticated()
                .requestMatchers("/api/costs/expenses/**", "/api/costs/expenses")
                    .hasAnyRole("ADMIN","MANAGEMENT","FINANCE")
                .requestMatchers("/api/finance/**").hasAnyRole("ADMIN","MANAGEMENT","FINANCE")
                .requestMatchers("/api/commerce/**").hasAnyRole("ADMIN","MANAGEMENT","BD","SOURCING","LOGISTICS","FINANCE")
                .requestMatchers("/api/logistics/**").hasAnyRole("ADMIN","MANAGEMENT","LOGISTICS","SOURCING")
                .requestMatchers("/api/tasks/**", "/api/tasks").hasAnyRole("ADMIN","MANAGEMENT","BD","SOURCING","LOGISTICS","FINANCE")
                .requestMatchers("/api/rfqs/**", "/api/rfqs").hasAnyRole("ADMIN","MANAGEMENT","BD","SOURCING")
                .requestMatchers("/api/products/**", "/api/products").hasAnyRole("ADMIN","MANAGEMENT","BD","SOURCING")
                // Widest role set used by the partner controllers; their @PreAuthorize narrows

                .requestMatchers("/api/partner-intelligence/**")
                    .hasAnyRole("ADMIN","MANAGEMENT","BD","SOURCING","LOGISTICS")
                .requestMatchers(HttpMethod.GET,"/api/customers","/api/suppliers","/api/suppliers/*","/api/dashboard")
                    .hasAnyRole("ADMIN","MANAGEMENT","BD","SOURCING","LOGISTICS","FINANCE")
                .requestMatchers(HttpMethod.POST,"/api/customers","/api/suppliers")
                    .hasAnyRole("ADMIN","MANAGEMENT","BD","SOURCING")
                .requestMatchers(HttpMethod.PUT,"/api/customers/*","/api/suppliers/*")
                    .hasAnyRole("ADMIN","MANAGEMENT","BD","SOURCING")
                // IT-only Mail Intelligence: authenticated here; each endpoint enforces an explicit

                .requestMatchers("/api/mail/**").authenticated()
                .requestMatchers("/api/**").denyAll()
                .anyRequest().denyAll())
            .httpBasic(b -> b.disable())
            .formLogin(f -> f.disable())
            .exceptionHandling(e -> e.authenticationEntryPoint(
                (req, res, ex) -> res.sendError(401, "Authentication required")))
            .addFilterBefore(sessionFilter, UsernamePasswordAuthenticationFilter.class)
            .build();
    }
}
