package com.shl.operations.security;

import com.shl.operations.enterprise.AuditService;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * IT Device Command Center operations. Every change locks the device row, checks the expected current state
 * (so a concurrent approve and revoke cannot both win), records a reason, and writes an audit event.
 * Actions that grant access need step-up MFA and may never target the actor's own devices; actions that only
 * remove access (suspend, revoke, end sessions) need neither, so a lost laptop can be cut off at once.
 */
@Service
public class DeviceAdminService
{
    private static final Set<String> LIVE = Set.of("PENDING_APPROVAL", "APPROVED", "SUSPENDED");
    private final JdbcTemplate db;
    private final AuditService audit;
    private final MfaService mfa;

    public DeviceAdminService(JdbcTemplate db, AuditService audit, MfaService mfa)
    {
        this.db = db;
        this.audit = audit;
        this.mfa = mfa;
    }

    private record Actor(UUID id, String username)
    {}
    private record Target(UUID id, UUID staffId, String status)
    {}

    public List<Map<String, Object>> list(String status)
    {
        return db.queryForList("""
            SELECT d.id,d.staff_id,u.username,u.role,d.name,d.browser,d.os,d.mobile,d.status,d.enrolled_at,
              d.decided_at,a.username AS decided_by,d.decision_reason,d.activated_at,d.last_used_at,
              d.last_strong_auth_at,d.expires_at,d.policy_version,
              (SELECT count(*) FROM auth_sessions s WHERE s.device_id=d.id AND s.revoked_at IS NULL
                 AND s.expires_at>now()) AS active_sessions
            FROM auth_devices d JOIN staff_users u ON u.id=d.staff_id
            LEFT JOIN staff_users a ON a.id=d.decided_by
            WHERE (?::text IS NULL OR d.status=?)
            ORDER BY (d.status='PENDING_APPROVAL') DESC, d.enrolled_at DESC LIMIT 500
            """, status, status);
    }

    public List<Map<String, Object>> mine(String username)
    {
        return db.queryForList("""
            SELECT d.id,d.name,d.browser,d.os,d.mobile,d.status,d.enrolled_at,d.decided_at,
              d.activated_at,d.last_used_at,d.expires_at
            FROM auth_devices d JOIN staff_users u ON u.id=d.staff_id
            WHERE u.username=? ORDER BY d.enrolled_at DESC LIMIT 50
            """, username);
    }

    public List<Map<String, Object>> history(UUID deviceId)
    {
        return db.queryForList("""
            SELECT created_at,actor,action,detail FROM audit_events
            WHERE (entity_type='DEVICE' AND entity_id=?)
               OR (action='LOGIN' AND detail LIKE ?)
            ORDER BY created_at DESC LIMIT 200
            """, deviceId, "%device " + deviceId + "%");
    }

    @Transactional(noRollbackFor = ResponseStatusException.class)
    public void approve(String actorName, UUID deviceId, String reason, String code, Integer validDays)
    {
        reason(reason);
        Actor actor = stepUp(actorName, code);
        Target device = lock(deviceId);
        notSelf(actor, device);
        expect(device, "PENDING_APPROVAL");
        if (validDays != null && (validDays < 1 || validDays > 365))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Validity must be 1-365 days");
        db.queryForList("SELECT id FROM staff_users WHERE id=? FOR UPDATE", device.staffId());
        Integer approved = db.queryForObject(
            "SELECT count(*) FROM auth_devices WHERE staff_id=? AND status IN ('APPROVED','SUSPENDED')",
            Integer.class, device.staffId());
        Integer limit = db.queryForObject("""
            SELECT COALESCE(l.max_devices,p.max_devices) FROM auth_device_policy p
            LEFT JOIN auth_device_limits l ON l.staff_id=?
            """, Integer.class, device.staffId());
        if (approved != null && limit != null && approved >= limit)
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Employee device limit reached");
        db.update("""
            UPDATE auth_devices SET status='APPROVED',decided_at=now(),decided_by=?,decision_reason=?,
              expires_at=CASE WHEN ?::int IS NULL THEN NULL ELSE now()+make_interval(days => ?::int) END,
              policy_version=(SELECT version FROM auth_device_policy)
            WHERE id=? AND status='PENDING_APPROVAL'
            """, actor.id(), reason(reason), validDays, validDays, deviceId);
        audit.record(actor.username(), "DEVICE_APPROVED", "DEVICE", deviceId.toString(),
            reason(reason) + (validDays == null ? "" : " (" + validDays + " days)"));
    }

    @Transactional
    public void reject(String actorName, UUID deviceId, String reason)
    {
        Actor actor = actor(actorName);
        Target device = lock(deviceId);
        expect(device, "PENDING_APPROVAL");
        decide(actor, device, "REJECTED", reason);
    }

    @Transactional
    public void suspend(String actorName, UUID deviceId, String reason)
    {
        Actor actor = actor(actorName);
        Target device = lock(deviceId);
        expect(device, "APPROVED");
        decide(actor, device, "SUSPENDED", reason);
    }

    @Transactional(noRollbackFor = ResponseStatusException.class)
    public void resume(String actorName, UUID deviceId, String reason, String code)
    {
        reason(reason);
        Actor actor = stepUp(actorName, code);
        Target device = lock(deviceId);
        notSelf(actor, device);
        expect(device, "SUSPENDED");
        decide(actor, device, "APPROVED", reason);
    }

    @Transactional
    public void revoke(String actorName, UUID deviceId, String reason)
    {
        Actor actor = actor(actorName);
        Target device = lock(deviceId);
        if (!LIVE.contains(device.status()))
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Device is already " + device.status());
        decide(actor, device, "REVOKED", reason);
    }

    /** Incident response: the device is treated as stolen, so every session of its owner ends. */
    @Transactional
    public void markCompromised(String actorName, UUID deviceId, String reason)
    {
        Actor actor = actor(actorName);
        Target device = lock(deviceId);
        if ("COMPROMISED".equals(device.status()))
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Device is already COMPROMISED");
        decide(actor, device, "COMPROMISED", reason);
        int ended = db.update("UPDATE auth_sessions SET revoked_at=now() WHERE staff_id=? AND revoked_at IS NULL",
            device.staffId());
        audit.record(actor.username(), "SESSIONS_REVOKED_ALL", "STAFF", device.staffId().toString(),
            ended + " sessions ended after compromise of device " + deviceId);
    }

    /** Employee self-service: report a lost device. Only removes access, so no step-up is required. */
    @Transactional
    public void revokeOwn(String username, UUID deviceId, String reason)
    {
        Actor actor = actor(username);
        Target device = lock(deviceId);
        if (!device.staffId().equals(actor.id()))
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Device not found");
        if (!LIVE.contains(device.status()))
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Device is already " + device.status());
        decide(actor, device, "REVOKED", reason == null || reason.isBlank() ? "Reported lost by owner" : reason);
    }

    @Transactional
    public int revokeAllSessions(String actorName, UUID staffId, String reason)
    {
        Actor actor = actor(actorName);
        int ended = db.update("UPDATE auth_sessions SET revoked_at=now() WHERE staff_id=? AND revoked_at IS NULL",
            staffId);
        audit.record(actor.username(), "SESSIONS_REVOKED_ALL", "STAFF", staffId.toString(),
            ended + " sessions ended: " + reason(reason));
        return ended;
    }

    public List<Map<String, Object>> sessions(UUID staffId)
    {
        return db.queryForList("""
            SELECT s.id,s.created_at,s.expires_at,s.last_seen_at,s.device_id,d.name AS device_name
            FROM auth_sessions s LEFT JOIN auth_devices d ON d.id=s.device_id
            WHERE s.staff_id=? AND s.revoked_at IS NULL AND s.expires_at>now()
            ORDER BY s.created_at DESC LIMIT 50
            """, staffId);
    }

    @Transactional
    public void revokeSession(String actorName, UUID sessionId, String reason)
    {
        Actor actor = actor(actorName);
        List<UUID> owner = db.queryForList(
            "UPDATE auth_sessions SET revoked_at=now() WHERE id=? AND revoked_at IS NULL RETURNING staff_id",
            UUID.class, sessionId);
        if (owner.isEmpty())
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Session not found");
        audit.record(actor.username(), "SESSION_REVOKED", "STAFF", owner.getFirst().toString(),
            "Session " + sessionId + ": " + reason(reason));
    }

    public Map<String, Object> policy()
    {
        return db.queryForMap("""
            SELECT max_devices,trust_days,idle_minutes,allow_mobile,version,updated_at FROM auth_device_policy
            """);
    }

    @Transactional(noRollbackFor = ResponseStatusException.class)
    public void updatePolicy(String actorName, int maxDevices, int trustDays, int idleMinutes, boolean allowMobile,
        String reason, String code)
    {
        reason(reason);
        Actor actor = stepUp(actorName, code);
        if (maxDevices < 1 || maxDevices > 10 || trustDays < 1 || trustDays > 90 || idleMinutes < 5 || idleMinutes > 240)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "Limits: devices 1-10, trust 1-90 days, idle 5-240 minutes");
        db.update("""
            UPDATE auth_device_policy SET max_devices=?,trust_days=?,idle_minutes=?,allow_mobile=?,
              version=version+1,updated_by=?,updated_at=now() WHERE id=1
            """, maxDevices, trustDays, idleMinutes, allowMobile, actor.id());
        audit.record(actor.username(), "DEVICE_POLICY_UPDATED", "DEVICE_POLICY", null,
            "devices=" + maxDevices + " trustDays=" + trustDays + " idle=" + idleMinutes + " mobile=" + allowMobile
                + ": " + reason(reason));
    }

    @Transactional(noRollbackFor = ResponseStatusException.class)
    public void setLimit(String actorName, UUID staffId, Integer maxDevices, Boolean allowMobile, String reason,
        String code)
    {
        reason(reason);
        Actor actor = stepUp(actorName, code);
        if (staffId.equals(actor.id()))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You cannot change your own device limit");
        if (maxDevices == null)
        {
            db.update("DELETE FROM auth_device_limits WHERE staff_id=?", staffId);
        }
        else
        {
            if (maxDevices < 0 || maxDevices > 10)
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Device limit must be 0-10");
            db.update("""
                INSERT INTO auth_device_limits(staff_id,max_devices,allow_mobile,updated_by) VALUES (?,?,?,?)
                ON CONFLICT (staff_id) DO UPDATE SET max_devices=EXCLUDED.max_devices,
                  allow_mobile=EXCLUDED.allow_mobile,updated_by=EXCLUDED.updated_by,updated_at=now()
                """, staffId, maxDevices, allowMobile, actor.id());
        }
        audit.record(actor.username(), "DEVICE_LIMIT_SET", "STAFF", staffId.toString(),
            "max=" + maxDevices + " mobile=" + allowMobile + ": " + reason(reason));
    }

    private void decide(Actor actor, Target device, String status, String reason)
    {
        db.update("UPDATE auth_devices SET status=?,decided_at=now(),decided_by=?,decision_reason=? WHERE id=?",
            status, actor.id(), reason(reason), device.id());
        int ended = "APPROVED".equals(status) ? 0 : db.update(
            "UPDATE auth_sessions SET revoked_at=now() WHERE device_id=? AND revoked_at IS NULL", device.id());
        audit.record(actor.username(), "DEVICE_" + status, "DEVICE", device.id().toString(),
            reason(reason) + (ended > 0 ? " (" + ended + " sessions ended)" : ""));
    }

    private Actor actor(String username)
    {
        return db.query("SELECT id,username FROM staff_users WHERE username=? AND enabled",
            (rs, i) -> new Actor(rs.getObject(1, UUID.class), rs.getString(2)), username)
            .stream().findFirst()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Account unavailable"));
    }

    /** Privileged actions that grant access re-verify the administrator's authenticator. */
    private Actor stepUp(String username, String code)
    {
        Actor actor = actor(username);
        if (code == null || code.isBlank() || !mfa.verify(actor.id(), code))
        {
            audit.record(actor.username(), "STEP_UP_FAILED", "STAFF", actor.id().toString(),
                "Privileged device action refused");
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Authenticator code required for this action");
        }
        return actor;
    }

    private Target lock(UUID deviceId)
    {
        return db.query("SELECT id,staff_id,status FROM auth_devices WHERE id=? FOR UPDATE",
            (rs, i) -> new Target(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3)), deviceId)
            .stream().findFirst()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Device not found"));
    }

    private void notSelf(Actor actor, Target device)
    {
        if (device.staffId().equals(actor.id()))
        {
            audit.record(actor.username(), "DEVICE_SELF_APPROVAL_DENIED", "DEVICE", device.id().toString(),
                "Separation of duties");
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You cannot approve your own device");
        }
    }

    private static void expect(Target device, String status)
    {
        if (!status.equals(device.status()))
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Device is " + device.status());
    }

    private static String reason(String reason)
    {
        if (reason == null || reason.isBlank())
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "A reason is required");
        String clean = reason.replaceAll("\\p{Cntrl}", " ").trim();
        return clean.substring(0, Math.min(200, clean.length()));
    }
}
