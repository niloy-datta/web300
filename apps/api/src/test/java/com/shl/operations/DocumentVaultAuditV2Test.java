package com.shl.operations;

import com.shl.operations.documents.vault.DocumentAccessPolicy;
import com.shl.operations.documents.vault.DocumentVaultController;
import com.shl.operations.documents.vault.DocumentVaultService;
import com.shl.operations.documents.vault.SecurityAuditException;
import com.shl.operations.enterprise.ConfidentialCommissionController;
import com.shl.operations.enterprise.StaffController;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.security.MessageDigest;
import java.sql.Timestamp;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.stream.Stream;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.postgresql.PostgreSQLContainer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Reproduction + regression tests for audit v2 leads A-E. Each test fails on the implementation
 * at 22c1d7e and passes after the fix. Authentication mirrors BearerSessionFilter (role only).
 */
@SpringBootTest(properties = {
    "BOOTSTRAP_ADMIN_USERNAME=admin-v2",
    "BOOTSTRAP_ADMIN_PASSWORD=unique-test-password-123456",
    "COMMISSION_AUTHORIZED_USERS=v2-commission,v2-ceo",
    "shl.storage.root=target/vault-v2-storage",
    "shl.vault.purge-recovery.enabled=false"
})
class DocumentVaultAuditV2Test
{

    static final PostgreSQLContainer postgres = new PostgreSQLContainer("postgres:17.6");
    static
    {
        postgres.start();
    }

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry)
    {
        registry.add("DB_URL", postgres::getJdbcUrl);
        registry.add("DB_USERNAME", postgres::getUsername);
        registry.add("DB_PASSWORD", postgres::getPassword);
    }

    static final UUID GLOBAL_FOLDER = UUID.fromString("10000000-0000-4000-8000-000000000010");
    static final UUID SOURCING_FOLDER = UUID.fromString("10000000-0000-4000-8000-000000000020");
    static final UUID LOGISTICS_FOLDER = UUID.fromString("10000000-0000-4000-8000-000000000030");
    static final UUID FINANCE_FOLDER = UUID.fromString("10000000-0000-4000-8000-000000000040");

    static final List<String> USERS = List.of(
        "v2-admin:ADMIN", "v2-mgmt:MANAGEMENT", "v2-bd:BD", "v2-sourcing:SOURCING",
        "v2-logistics:LOGISTICS", "v2-finance:FINANCE", "v2-commission:FINANCE", "v2-ceo:MANAGEMENT");

    @Autowired DocumentVaultController controller;
    @Autowired DocumentVaultService service;
    @Autowired DocumentAccessPolicy accessPolicy;
    @Autowired StaffController staff;
    @Autowired ConfidentialCommissionController commissions;
    @Autowired JdbcTemplate db;

    @Value("${shl.storage.root}")
    String storageRoot;

    @BeforeEach
    void seed()
    {
        for (String entry : USERS)
        {
            String[] parts = entry.split(":");
            db.update("""
                INSERT INTO staff_users (id, username, password_hash, role, enabled)
                VALUES (gen_random_uuid(), ?, 'hash', ?, true)
                ON CONFLICT (username) DO UPDATE SET role = EXCLUDED.role, enabled = true
                """, parts[0], parts[1]);
        }
        db.update("DELETE FROM user_permission_overrides WHERE staff_id IN (SELECT id FROM staff_users WHERE username LIKE 'v2-%')");
    }

    @AfterEach
    void cleanup()
    {
        db.execute("DROP TRIGGER IF EXISTS test_fail_audit ON document_audit_logs");
        SecurityContextHolder.clearContext();
    }





    @Test
    void departmentStaffCanUploadIntoTheirOwnFolderWithoutFolderAdmin()
    {
        as("v2-sourcing", "SOURCING");

        var sourcing = controller.uploadJson(upload("Placement_Sourcing.pdf", SOURCING_FOLDER, "SOURCING"), () -> "v2-sourcing");
        assertThat(sourcing.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(sourcing.getBody().folderId()).isEqualTo(SOURCING_FOLDER);

        as("v2-bd", "BD");
        assertThat(controller.uploadJson(upload("Placement_Global.pdf", GLOBAL_FOLDER, "GLOBAL"), () -> "v2-bd").getStatusCode())
            .isEqualTo(HttpStatus.CREATED);

        as("v2-finance", "FINANCE");
        assertThat(controller.uploadJson(upload("Placement_Finance.pdf", FINANCE_FOLDER, "FINANCE"), () -> "v2-finance").getStatusCode())
            .isEqualTo(HttpStatus.CREATED);


        as("v2-sourcing", "SOURCING");
        assertThat(controller.moveDocument(sourcing.getBody().id(),
            new DocumentVaultController.DocumentMoveRequest(GLOBAL_FOLDER), () -> "v2-sourcing").getStatusCode())
            .isEqualTo(HttpStatus.NO_CONTENT);
    }

    @Test
    void folderPlacementKeepsDepartmentFinanceAndCommissionIsolation()
    {
        as("v2-logistics", "LOGISTICS");
        assertForbidden(() -> controller.uploadJson(upload("Wrong_Department.pdf", SOURCING_FOLDER, "SOURCING"), () -> "v2-logistics"));


        as("v2-admin", "ADMIN");
        assertForbidden(() -> controller.uploadJson(upload("Admin_Into_Finance.pdf", FINANCE_FOLDER, "FINANCE"), () -> "v2-admin"));


        as("v2-sourcing", "SOURCING");
        var doc = controller.uploadJson(upload("Move_Denied.pdf", null, "SOURCING"), () -> "v2-sourcing").getBody();
        assertForbidden(() -> controller.moveDocument(doc.id(), new DocumentVaultController.DocumentMoveRequest(LOGISTICS_FOLDER), () -> "v2-sourcing"));


        allow("v2-ceo", "document.file.admin");
        as("v2-ceo", "MANAGEMENT");
        UUID commissionFolder = controller.createFolder(
            new DocumentVaultController.FolderRequest("Commission_" + UUID.randomUUID(), null, "COMMISSION"), () -> "v2-ceo").getBody().id();
        as("v2-mgmt", "MANAGEMENT");
        assertForbidden(() -> controller.uploadJson(upload("Mgmt_Into_Commission.pdf", commissionFolder, "GLOBAL"), () -> "v2-mgmt"));


        deny("v2-sourcing", "document.file.upload");
        as("v2-sourcing", "SOURCING");
        assertThatThrownBy(() -> controller.uploadJson(upload("No_Upload.pdf", SOURCING_FOLDER, "SOURCING"), () -> "v2-sourcing"))
            .isInstanceOf(AccessDeniedException.class);
        assertThat(accessPolicy.checkFolderAccess(accessPolicy.resolvePersistedUser("v2-sourcing"), "SOURCING",
            DocumentAccessPolicy.FolderAction.PLACE_DOCUMENT).allowed()).isFalse();
    }


    // Lead B - database-backed authorized listing


    @Test
    void sqlListingSelectsExactlyWhatThePolicyAllowsForEveryRole()
    {
        String prefix = "eqv-" + UUID.randomUUID().toString().substring(0, 8) + "-";
        List<Map<String, Object>> fixture = new ArrayList<>();
        int n = 0;
        for (String dept : List.of("GLOBAL", "SOURCING", "FINANCE", "BD"))
        {
            for (String cls : List.of("PUBLIC", "INTERNAL", "RESTRICTED", "CONFIDENTIAL"))
            {
                for (String entity : List.of("GENERAL", "COMMISSION"))
                {
                    for (boolean quarantined : List.of(false, true))
                    {
                        for (boolean deleted : List.of(false, true))
                        {
                            UUID id = UUID.randomUUID();
                            db.update("""
                                INSERT INTO document_records (id, department, entity_type, file_name, storage_path, content_type,
                                    size_bytes, checksum_sha256, classification, uploaded_by, is_quarantined, deleted_at, status, created_at)
                                VALUES (?, ?, ?, ?, ?, 'application/pdf', 1, ?, ?, 'fixture', ?, ?, ?, now() - (? * interval '1 second'))
                                """, id, dept, entity, prefix + (n++) + ".pdf", "fixture/" + id, "0".repeat(64), cls,
                                quarantined, deleted ? Timestamp.from(java.time.Instant.now()) : null,
                                quarantined ? "QUARANTINED" : (deleted ? "DELETED" : "ACTIVE"), n % 5);
                            fixture.add(Map.of("id", id, "dept", dept, "cls", cls, "entity", entity,
                                "quarantined", quarantined, "deleted", deleted));
                        }
                    }
                }
            }
        }

        share(fixture.get(10), "USER", "v2-logistics", "VIEW", false, false);
        share(fixture.get(26), "DEPARTMENT", "BD", "DOWNLOAD", false, false);
        share(fixture.get(42), "ROLE", "FINANCE", "ADMIN", false, false);
        share(fixture.get(43), "ROLE", "SOURCING", "ADMIN", false, false);
        share(fixture.get(58), "USER", "v2-bd", "EDIT", true, false);
        share(fixture.get(74), "USER", "v2-bd", "ADMIN", false, true);
        deny("v2-finance", "document.file.read");

        for (String entry : USERS)
        {
            String[] parts = entry.split(":");
            for (boolean trash : List.of(false, true))
            {
                DocumentAccessPolicy.UserContext user = accessPolicy.resolvePersistedUser(parts[0]);
                Set<UUID> expected = new HashSet<>();
                for (Map<String, Object> d : fixture)
                {
                    if ((boolean) d.get("deleted") != trash)
                    {
                        continue;
                    }
                    if (accessPolicy.checkDocumentAccess(user, null, (String) d.get("dept"), (String) d.get("cls"),
                        (String) d.get("entity"), trash, (boolean) d.get("quarantined"), (UUID) d.get("id"),
                        trash ? DocumentAccessPolicy.DocumentAction.RESTORE : DocumentAccessPolicy.DocumentAction.READ).allowed())
                    {
                        expected.add((UUID) d.get("id"));
                    }
                }

                as(parts[0], parts[1]);
                List<UUID> seen = new ArrayList<>();
                long total = -1;
                for (int page = 1; page <= 30; page++)
                {
                    DocumentVaultService.DocumentPage result =
                        service.listDocuments(null, null, null, null, null, prefix, trash, page, 7, parts[0]);
                    total = result.total();
                    result.items().forEach(i -> seen.add(i.id()));
                    if (result.items().size() < 7)
                    {
                        break;
                    }
                }
                String label = parts[0] + (trash ? " trash" : " active");
                assertThat(seen).as(label + ": stable pagination without duplicates").doesNotHaveDuplicates();
                assertThat(new HashSet<>(seen)).as(label + ": rows").isEqualTo(expected);
                assertThat(total).as(label + ": authorized total").isEqualTo(expected.size());
            }
        }
    }

    @Test
    void searchTreatsLikeMetacharactersLiterally()
    {
        String run = UUID.randomUUID().toString().substring(0, 8);
        insertDocument("lit-" + run + "-a%b.pdf");
        insertDocument("lit-" + run + "-axxb.pdf");
        insertDocument("lit-" + run + "-c_d.pdf");
        insertDocument("lit-" + run + "-cxd.pdf");
        as("v2-mgmt", "MANAGEMENT");
        assertThat(service.listDocuments(null, null, null, null, null, run + "-a%b", false, 1, 50, "v2-mgmt").items())
            .extracting(DocumentVaultService.DocumentDto::fileName).containsExactly("lit-" + run + "-a%b.pdf");
        assertThat(service.listDocuments(null, null, null, null, null, run + "-c_d", false, 1, 50, "v2-mgmt").items())
            .extracting(DocumentVaultService.DocumentDto::fileName).containsExactly("lit-" + run + "-c_d.pdf");
    }





    @Test
    void concurrentVersionUploadsNeverLoseOrOverwriteBinaries() throws Exception
    {
        as("v2-sourcing", "SOURCING");
        var doc = controller.uploadJson(upload("Concurrent.pdf", null, "SOURCING"), () -> "v2-sourcing").getBody();
        SecurityContextHolder.clearContext();

        int writers = 6;
        List<byte[]> payloads = new ArrayList<>();
        for (int i = 0; i < writers; i++)
        {
            payloads.add(pdf("concurrent writer " + i));
        }
        ExecutorService pool = Executors.newFixedThreadPool(writers);
        List<Throwable> failures = new ArrayList<>();
        try
        {
            List<Callable<Void>> calls = new ArrayList<>();
            for (byte[] payload : payloads)
            {

                calls.add(() ->
                {
                    service.uploadNewVersion(doc.id(), "Concurrent.pdf", "application/pdf", payload, "race", "v2-sourcing");
                    return null;
                });
            }
            for (Future<Void> f : pool.invokeAll(calls, 120, TimeUnit.SECONDS))
            {
                try
                {
                    f.get();
                } catch (Exception e)
                {
                    failures.add(e);
                }
            }
        }
        finally
        {
            pool.shutdownNow();
        }

        assertThat(failures).as("every writer succeeds; writes are serialized, not rejected").isEmpty();
        assertThat(db.queryForObject("SELECT version_count FROM document_records WHERE id = ?", Integer.class, doc.id()))
            .isEqualTo(1 + writers);
        List<Map<String, Object>> versions = db.queryForList(
            "SELECT version_number, storage_path, checksum_sha256 FROM document_versions WHERE document_id = ? ORDER BY version_number", doc.id());
        assertThat(versions).extracting(v -> v.get("version_number")).containsExactly(1, 2, 3, 4, 5, 6, 7);
        assertThat(versions).extracting(v -> v.get("storage_path")).doesNotHaveDuplicates();

        Set<String> storedPayloads = new HashSet<>();
        for (Map<String, Object> v : versions)
        {
            byte[] bytes = Files.readAllBytes(root().resolve((String) v.get("storage_path")));
            assertThat(sha256(bytes)).as("binary matches its recorded checksum").isEqualTo(v.get("checksum_sha256"));
            storedPayloads.add(new String(bytes, StandardCharsets.US_ASCII));
        }
        for (byte[] payload : payloads)
        {
            assertThat(storedPayloads).contains(new String(payload, StandardCharsets.US_ASCII));
        }

        assertThat(filesFor(doc.id())).hasSize(versions.size());
    }

    @Test
    void rolledBackVersionUploadLeavesNoBinaryBehind() throws IOException
    {
        as("v2-sourcing", "SOURCING");
        var doc = controller.uploadJson(upload("Rollback.pdf", null, "SOURCING"), () -> "v2-sourcing").getBody();
        long before = filesFor(doc.id()).size();
        failAuditInsertsFor("VERSION_UPLOAD");

        assertThatThrownBy(() -> service.uploadNewVersion(doc.id(), "Rollback.pdf", "application/pdf", pdf("rolled back"), "x", "v2-sourcing"))
            .isInstanceOf(SecurityAuditException.class);

        assertThat(filesFor(doc.id())).hasSize((int) before);
        assertThat(db.queryForObject("SELECT version_count FROM document_records WHERE id = ?", Integer.class, doc.id())).isEqualTo(1);
    }





    @Test
    void caseVariantOfAnAuthorizedCommissionMemberCannotBeCreated()
    {
        as("admin-v2", "ADMIN");
        assertThatThrownBy(() -> staff.create(new StaffController.NewStaff("V2-COMMISSION", "a-long-synthetic-password-01", "FINANCE")))
            .isInstanceOf(ResponseStatusException.class)
            .satisfies(e -> assertThat(((ResponseStatusException) e).getStatusCode()).isEqualTo(HttpStatus.CONFLICT));

        assertThatThrownBy(() -> db.update(
            "INSERT INTO staff_users (id, username, password_hash, role, enabled) VALUES (gen_random_uuid(), 'V2-Commission', 'hash', 'ADMIN', true)"))
            .isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    void commissionMembershipIsExactAndConsistentAcrossVaultAndCostsModules()
    {
        as("v2-commission", "FINANCE");
        assertThat(commissions.access()).containsEntry("allowed", true);
        assertThat(accessPolicy.isCommissionAuthorized("v2-commission")).isTrue();



        as("V2-COMMISSION", "FINANCE");
        assertThat(commissions.access()).containsEntry("allowed", false);
        assertThat(accessPolicy.isCommissionAuthorized("V2-COMMISSION")).isFalse();
        assertThat(accessPolicy.resolveUser("V2-COMMISSION").enabled()).isFalse();

        as("v2-finance", "FINANCE");
        assertThat(commissions.access()).containsEntry("allowed", false);
    }

    @Test
    void auditRowsOfUncertainProvenanceAndCommissionFoldersStayHidden()
    {
        UUID legacy = UUID.randomUUID();
        db.update("""
            INSERT INTO document_audit_logs (id, document_id, actor, action, detail, provenance_unverified)
            VALUES (?, NULL, 'legacy', 'PERMANENT_DELETE', 'Permanently purged document ''Legacy_Commission_Plan.pdf''', true)
            """, legacy);
        allow("v2-ceo", "document.file.admin");
        as("v2-ceo", "MANAGEMENT");
        controller.createFolder(new DocumentVaultController.FolderRequest("Hidden_" + UUID.randomUUID(), null, "COMMISSION"), () -> "v2-ceo");
        long allFolders = db.queryForObject("SELECT count(*) FROM document_folders", Long.class);

        as("v2-admin", "ADMIN");
        assertThat(controller.getGlobalAuditLogs(() -> "v2-admin")).noneMatch(a -> legacy.equals(a.id()));
        assertThat(controller.getMetrics(() -> "v2-admin").totalFolders()).isLessThan(allFolders);
        as("v2-mgmt", "MANAGEMENT");
        assertThat(controller.getGlobalAuditLogs(() -> "v2-mgmt")).noneMatch(a -> legacy.equals(a.id()));

        as("v2-ceo", "MANAGEMENT");
        assertThat(controller.getGlobalAuditLogs(() -> "v2-ceo")).anyMatch(a -> legacy.equals(a.id()));
        assertThat(controller.getMetrics(() -> "v2-ceo").totalFolders()).isEqualTo(allFolders);
    }





    @Test
    void unsupportedOrInvalidEntityReferencesAreRejected()
    {
        as("v2-sourcing", "SOURCING");
        assertBadRequest(() -> controller.uploadJson(new DocumentVaultController.JsonUploadRequest(
            "Payroll.pdf", "application/pdf", b64(pdf("p")), null, "SOURCING", "PAYROLL", null, "INTERNAL"), () -> "v2-sourcing"));
        assertBadRequest(() -> controller.uploadJson(new DocumentVaultController.JsonUploadRequest(
            "General_With_Id.pdf", "application/pdf", b64(pdf("g")), null, "SOURCING", "GENERAL", UUID.randomUUID(), "INTERNAL"), () -> "v2-sourcing"));
        assertBadRequest(() -> controller.uploadJson(new DocumentVaultController.JsonUploadRequest(
            "Ghost_Supplier.pdf", "application/pdf", b64(pdf("s")), null, "SOURCING", "SUPPLIER", UUID.randomUUID(), "INTERNAL"), () -> "v2-sourcing"));
    }

    @Test
    void databaseFailureDuringEntityValidationDoesNotCreateTheLink()
    {
        as("v2-sourcing", "SOURCING");
        long before = db.queryForObject("SELECT count(*) FROM document_records WHERE file_name = 'Rfq_Lookup_Down.pdf'", Long.class);
        db.execute("ALTER TABLE rfqs RENAME TO rfqs_unavailable");
        try
        {


            assertThatThrownBy(() -> controller.uploadJson(new DocumentVaultController.JsonUploadRequest(
                "Rfq_Lookup_Down.pdf", "application/pdf", b64(pdf("r")), null, "SOURCING", "RFQ", UUID.randomUUID(), "INTERNAL"),
                () -> "v2-sourcing")).isInstanceOf(Exception.class);
        }
        finally
        {
            db.execute("ALTER TABLE rfqs_unavailable RENAME TO rfqs");
        }
        assertThat(db.queryForObject("SELECT count(*) FROM document_records WHERE file_name = 'Rfq_Lookup_Down.pdf'", Long.class))
            .isEqualTo(before);
    }



    private void as(String username, String role)
    {
        SecurityContextHolder.getContext().setAuthentication(
            new UsernamePasswordAuthenticationToken(username, null,
                com.shl.operations.security.StaffRoles.authorities(role)));
    }

    private static byte[] pdf(String title)
    {
        return ("%PDF-1.7\n1 0 obj\n<< /Title (" + title + ") >>\nendobj\ntrailer\n<<>>\n%%EOF").getBytes(StandardCharsets.US_ASCII);
    }

    private static String b64(byte[] bytes)
    {
        return Base64.getEncoder().encodeToString(bytes);
    }

    private static DocumentVaultController.JsonUploadRequest upload(String name, UUID folder, String dept)
    {
        return new DocumentVaultController.JsonUploadRequest(name, "application/pdf", b64(pdf(name)), folder, dept, "GENERAL", null, "INTERNAL");
    }

    private void insertDocument(String fileName)
    {
        UUID id = UUID.randomUUID();
        db.update("""
            INSERT INTO document_records (id, department, entity_type, file_name, storage_path, content_type, size_bytes,
                checksum_sha256, classification, uploaded_by)
            VALUES (?, 'GLOBAL', 'GENERAL', ?, ?, 'application/pdf', 1, ?, 'INTERNAL', 'fixture')
            """, id, fileName, "fixture/" + id, "0".repeat(64));
    }

    private void share(Map<String, Object> doc, String type, String grantee, String level, boolean expired, boolean revoked)
    {
        db.update("""
            INSERT INTO document_shares (id, document_id, grantee_type, grantee_id, permission_level, granted_by, expires_at, revoked)
            VALUES (gen_random_uuid(), ?, ?, ?, ?, 'fixture', ?, ?)
            """, doc.get("id"), type, grantee, level,
            expired ? Timestamp.from(java.time.Instant.now().minusSeconds(3600)) : null, revoked);
    }

    private void allow(String username, String permission)
    {
        db.update("""
            INSERT INTO user_permission_overrides (id, staff_id, permission_id, grant_type, granted_by, reason)
            SELECT gen_random_uuid(), id, ?, 'ALLOW', 'test', 'audit v2 test' FROM staff_users WHERE username = ?
            ON CONFLICT (staff_id, permission_id) DO UPDATE SET grant_type = 'ALLOW'
            """, permission, username);
    }

    private void deny(String username, String permission)
    {
        db.update("""
            INSERT INTO user_permission_overrides (id, staff_id, permission_id, grant_type, granted_by, reason)
            SELECT gen_random_uuid(), id, ?, 'DENY', 'test', 'audit v2 test' FROM staff_users WHERE username = ?
            ON CONFLICT (staff_id, permission_id) DO UPDATE SET grant_type = 'DENY'
            """, permission, username);
    }

    private void failAuditInsertsFor(String action)
    {
        db.execute("""
            CREATE OR REPLACE FUNCTION test_fail_audit() RETURNS trigger AS $$
            BEGIN
              IF NEW.action = TG_ARGV[0] THEN
                RAISE EXCEPTION 'injected audit failure for %', NEW.action;
              END IF;
              RETURN NEW;
            END $$ LANGUAGE plpgsql
            """);
        db.execute("DROP TRIGGER IF EXISTS test_fail_audit ON document_audit_logs");
        db.execute("CREATE TRIGGER test_fail_audit BEFORE INSERT ON document_audit_logs FOR EACH ROW EXECUTE FUNCTION test_fail_audit('" + action + "')");
    }

    private Path root()
    {
        return Paths.get(storageRoot).toAbsolutePath().normalize();
    }

    private List<Path> filesFor(UUID documentId) throws IOException
    {
        Path vault = root().resolve("vault");
        if (!Files.exists(vault))
        {
            return List.of();
        }
        try (Stream<Path> walk = Files.walk(vault))
        {
            return walk.filter(Files::isRegularFile).filter(p -> p.toString().contains(documentId.toString())).toList();
        }
    }

    private static String sha256(byte[] bytes) throws Exception
    {
        return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
    }

    private static void assertForbidden(org.assertj.core.api.ThrowableAssert.ThrowingCallable call)
    {
        assertThatThrownBy(call).isInstanceOf(ResponseStatusException.class)
            .satisfies(e -> assertThat(((ResponseStatusException) e).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN));
    }

    private static void assertBadRequest(org.assertj.core.api.ThrowableAssert.ThrowingCallable call)
    {
        assertThatThrownBy(call).isInstanceOf(ResponseStatusException.class)
            .satisfies(e -> assertThat(((ResponseStatusException) e).getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST));
    }
}
