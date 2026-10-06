package com.shl.operations.security;

import java.util.List;
import java.util.Locale;

/**
 * Named SHL staff logins, one per person, each with the staff role that sets their access.
 * The username is the work email. A password comes from STAFF_PASSWORD_<KEY>, where KEY is
 * the email upper-cased with every character other than A-Z and 0-9 turned into "_"
 * (demo-ceo-1@example.invalid -> STAFF_PASSWORD_DEMO_CEO_1_EXAMPLE_INVALID). The web demo keeps the same people in
 * apps/web/src/lib/staff-directory.ts.
 */
public final class StaffRoster
{
    public record Member(String username, String role)
    {
        public String passwordVariable()
        {
            return "STAFF_PASSWORD_" + username.toUpperCase(Locale.ROOT).replaceAll("[^A-Z0-9]", "_");
        }
    }

    public static final List<Member> MEMBERS = List.of(
        new Member("demo-ceo-1@example.invalid", "CEO"),
        new Member("demo-md-2@example.invalid", "MD"),
        new Member("demo-management-3@example.invalid", "MANAGEMENT"),
        new Member("demo-management-4@example.invalid", "MANAGEMENT"),
        new Member("demo-logistics-5@example.invalid", "LOGISTICS"),
        new Member("demo-logistics-6@example.invalid", "LOGISTICS"),
        new Member("demo-management-7@example.invalid", "MANAGEMENT"),
        new Member("demo-bd-8@example.invalid", "BD"),
        new Member("demo-logistics-9@example.invalid", "LOGISTICS"),
        new Member("demo-finance-10@example.invalid", "FINANCE"),
        new Member("demo-sourcing-11@example.invalid", "SOURCING"),
        new Member("demo-bd-12@example.invalid", "BD"),
        new Member("demo-it-13@example.invalid", "IT"));

    private StaffRoster()
    {
    }
}
