package com.shl.operations;

import org.springframework.jdbc.core.JdbcTemplate;

import java.util.UUID;

final class TestStaffAccounts
{
    private TestStaffAccounts()
    {
    }

    static void ensure(JdbcTemplate db, String username, String role)
    {
        int updated = db.update("UPDATE staff_users SET role = ?, enabled = true WHERE lower(username) = lower(?)", role, username);
        if (updated == 0)
        {
            db.update("""
                INSERT INTO staff_users (id, username, password_hash, role, enabled)
                VALUES (?, ?, '$2a$10$abcdefghijklmnopqrstuvwxyz01234567890123456789012345', ?, true)
                """, UUID.randomUUID(), username, role);
        }
    }
}
