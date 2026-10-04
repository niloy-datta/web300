package com.shl.operations.mailintelligence;

import org.eclipse.angus.mail.imap.IMAPFolder;
import jakarta.mail.Address;
import jakarta.mail.FetchProfile;
import jakarta.mail.Folder;
import jakarta.mail.Message;
import jakarta.mail.MessagingException;
import jakarta.mail.Session;
import jakarta.mail.Store;
import jakarta.mail.UIDFolder;
import jakarta.mail.AuthenticationFailedException;
import jakarta.mail.Multipart;
import java.net.ConnectException;
import java.net.SocketTimeoutException;
import java.net.UnknownHostException;
import java.security.cert.CertificateException;
import javax.net.ssl.SSLException;
import jakarta.mail.Part;
import java.io.IOException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Properties;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Read-only IMAP metadata reader.
 *
 * Safety rules (required so employees' Foxmail / Tencent read state is never changed):
 * - Folders are opened with Folder.READ_ONLY, which issues EXAMINE, never SELECT.
 * - Headers are fetched with BODY.PEEK (mail.imap.peek=true), which does not set \Seen.
 * - No STORE, COPY, EXPUNGE or APPEND command is issued anywhere in this class.
 * - Message bodies and attachments are not fetched in this phase.
 */
@Component
public class ImapMetadataReader
{
    /** Connection details. The password is excluded from toString so it cannot leak into logs. */
    record Endpoint(String host, int port, boolean ssl, String username, String password)
    {
        @Override
        public String toString()
        {
            return "Endpoint[" + host + ":" + port + ", ssl=" + ssl + "]";
        }
    }

    /**
     * Header metadata for one message. deliveryNotice is true for bounce notices: the sender is a mailer daemon,
     * or the Content-Type is multipart/report with report-type=delivery-status (RFC 3464). It is a notice that
     * a message bounced, not a per-message delivery status.
     */
    record Header(long uid, String messageId, String sender, String recipients, String cc,
                  String subject, Instant sentAt, boolean deliveryNotice)
    {
    }

    static boolean isDeliveryNotice(String sender, String contentType)
    {
        String from = sender == null ? "" : sender.toLowerCase(java.util.Locale.ROOT);
        String type = contentType == null ? "" : contentType.toLowerCase(java.util.Locale.ROOT);
        return from.contains("mailer-daemon") || type.contains("multipart/report") && type.contains("delivery-status");
    }

    record Batch(long uidValidity, boolean uidValidityChanged, List<Header> headers)
    {
    }

    /** Attachment metadata only. Attachment bytes are never fetched or stored in this phase. */
    public record Attachment(String filename, String contentType, long sizeBytes)
    {
    }

    /** Plain-text preview. htmlOnly means the message has no text/plain part, so nothing is rendered. */
    record Content(String text, boolean htmlOnly, boolean truncated, List<Attachment> attachments)
    {
    }

    static final int MAX_PART_BYTES = 1_000_000;

    private static Content readContent(Message message, int maxTextChars) throws MessagingException, IOException
    {
        Scan scan = new Scan();
        walk(message, scan, maxTextChars);
        boolean htmlOnly = scan.text == null && scan.htmlSeen;
        return new Content(scan.text, htmlOnly, scan.truncated, List.copyOf(scan.attachments));
    }

    private static final class Scan
    {
        String text;
        boolean htmlSeen;
        boolean truncated;
        final List<Attachment> attachments = new ArrayList<>();
    }

    private static void walk(Part part, Scan scan, int maxTextChars) throws MessagingException, IOException
    {
        if (part.isMimeType("multipart/*"))
        {
            Multipart multipart = (Multipart) part.getContent();
            for (int i = 0; i < multipart.getCount(); i++)
            {
                walk(multipart.getBodyPart(i), scan, maxTextChars);
            }
            return;
        }

        String filename = part.getFileName();
        boolean attachment = Part.ATTACHMENT.equalsIgnoreCase(part.getDisposition()) || filename != null;
        if (attachment)
        {
            scan.attachments.add(new Attachment(filename, baseType(part), Math.max(part.getSize(), -1)));
            return;
        }
        if (part.isMimeType("text/plain") && scan.text == null)
        {
            if (part.getSize() > MAX_PART_BYTES)
            {
                scan.text = "";
                scan.truncated = true;
                return;
            }
            Object content = part.getContent();
            if (content instanceof String value)
            {
                scan.truncated = value.length() > maxTextChars;
                scan.text = scan.truncated ? value.substring(0, maxTextChars) : value;
            }
        }
        else if (part.isMimeType("text/html"))
        {
            scan.htmlSeen = true;
        }
    }

    private static String baseType(Part part) throws MessagingException
    {
        String type = part.getContentType();
        if (type == null)
        {
            return "application/octet-stream";
        }
        int semicolon = type.indexOf(';');
        return (semicolon >= 0 ? type.substring(0, semicolon) : type).trim().toLowerCase(java.util.Locale.ROOT);
    }

    private final boolean allowPlaintext;

    ImapMetadataReader(@Value("${mail.imap.allow-plaintext:false}") boolean allowPlaintext)
    {
        this.allowPlaintext = allowPlaintext;
    }

    /**
     * Returns headers for messages with UID greater than lastUid, in ascending UID order, at most limit.
     * If the server UIDVALIDITY differs from knownUidValidity, the cursor restarts from the beginning.
     */
    Batch fetch(Endpoint endpoint, String folderName, long knownUidValidity, long lastUid, int limit)
        throws MessagingException
    {
        try
        {
            return withReadOnlyFolder(endpoint, folderName,
                folder -> readBatch(folder, knownUidValidity, lastUid, limit));
        }
        catch (IOException e)
        {
            throw new MessagingException("Mail read failed", e);
        }
    }

    /**
     * Fetches one message's text and attachment metadata by its stored provider identity.
     * Fails closed with StaleMailboxException when UIDVALIDITY no longer matches the stored identity.
     * All reads use BODY.PEEK (folder property mail.imap.peek=true); attachments are listed, never downloaded.
     */
    Content fetchContent(Endpoint endpoint, String folderName, long expectedUidValidity, long uid, int maxTextChars)
        throws MessagingException, IOException
    {
        return withReadOnlyFolder(endpoint, folderName, folder ->
        {
            if (folder.getUIDValidity() != expectedUidValidity)
            {
                throw new StaleMailboxException();
            }
            Message message = folder.getMessageByUID(uid);
            if (message == null)
            {
                throw new IllegalStateException("Message is no longer on the mail server");
            }
            return readContent(message, maxTextChars);
        });
    }

    /** Thrown when the stored provider identity no longer matches the mailbox (UIDVALIDITY changed). */
    static final class StaleMailboxException extends RuntimeException
    {
        StaleMailboxException()
        {
            super("Mailbox changed on the server; a re-sync is required");
        }
    }

    @FunctionalInterface
    private interface FolderAction<T>
    {
        T apply(IMAPFolder folder) throws MessagingException, IOException;
    }

    /** Opens the folder with EXAMINE (READ_ONLY) over a PEEK-only session, runs the action, and closes. */
    private <T> T withReadOnlyFolder(Endpoint endpoint, String folderName, FolderAction<T> action)
        throws MessagingException, IOException
    {
        Store store = openStore(endpoint);
        try
        {
            Folder folder = store.getFolder(folderName);
            if (!folder.exists())
            {
                throw new IllegalStateException("Mail folder not found: " + folderName);
            }
            folder.open(Folder.READ_ONLY);
            try
            {
                return action.apply((IMAPFolder) folder);
            }
            finally
            {
                folder.close(false);
            }
        }
        finally
        {
            store.close();
        }
    }

    /**
     * Connects and authenticates with TLS and server-identity checks, and PEEK-only fetching configured.
     * The caller must close the returned store.
     */
    private Store openStore(Endpoint endpoint) throws MessagingException
    {
        if (!endpoint.ssl() && !allowPlaintext)
        {
            throw new IllegalStateException("Plaintext IMAP is disabled for this environment");
        }

        String protocol = endpoint.ssl() ? "imaps" : "imap";
        Properties props = new Properties();
        props.setProperty("mail.store.protocol", protocol);
        props.setProperty("mail." + protocol + ".peek", "true");
        props.setProperty("mail." + protocol + ".ssl.enable", String.valueOf(endpoint.ssl()));
        props.setProperty("mail." + protocol + ".ssl.checkserveridentity", String.valueOf(endpoint.ssl()));
        props.setProperty("mail." + protocol + ".connectiontimeout", "15000");
        props.setProperty("mail." + protocol + ".timeout", "30000");

        Store store = Session.getInstance(props).getStore(protocol);
        try
        {
            store.connect(endpoint.host(), endpoint.port(), endpoint.username(), endpoint.password());
            return store;
        }
        catch (MessagingException | RuntimeException e)
        {
            closeQuietly(store);
            throw e;
        }
    }

    /**
     * Read-only connection check for mailbox onboarding: authenticates and lists folders with LIST.
     * Never selects a folder for writing and never fetches message content. Returns a result instead of throwing.
     */
    public ConnectionCheck checkConnection(Endpoint endpoint)
    {
        Store store = null;
        try
        {
            store = openStore(endpoint);
            List<String> folders = new ArrayList<>();
            for (Folder folder : store.getDefaultFolder().list("*"))
            {
                folders.add(folder.getFullName());
            }
            return new ConnectionCheck(true, "OK", null, List.copyOf(folders));
        }
        catch (Exception e)
        {
            return new ConnectionCheck(false, classify(e),
                describe(e, endpoint.password()), List.of());
        }
        finally
        {
            closeQuietly(store);
        }
    }

    /** Stable failure code for the UI and for sync error records. */
    public static String classify(Throwable error)
    {
        for (Throwable t = error; t != null; t = t.getCause())
        {
            if (t instanceof AuthenticationFailedException)
            {
                return "AUTH_FAILED";
            }
            if (t instanceof SSLException || t instanceof CertificateException)
            {
                return "TLS_FAILED";
            }
            if (t instanceof ConnectException || t instanceof SocketTimeoutException || t instanceof UnknownHostException)
            {
                return "UNREACHABLE";
            }
            if (t instanceof MessagingException messaging && messaging.getNextException() != null
                && messaging.getNextException() != t)
            {
                return classify(messaging.getNextException());
            }
        }
        return error instanceof IllegalStateException ? "CONFIG_ERROR" : "PROVIDER_ERROR";
    }

    /** "CODE: ExceptionType: message", with the password removed and the text length-limited. */
    public static String describe(Throwable error, String secret)
    {
        String message = error.getMessage() == null ? "" : error.getMessage();
        if (secret != null && !secret.isEmpty())
        {
            message = message.replace(secret, "[redacted]");
        }
        String text = classify(error) + ": " + error.getClass().getSimpleName() + (message.isBlank() ? "" : ": " + message);
        return text.length() > 300 ? text.substring(0, 300) : text;
    }

    private static void closeQuietly(Store store)
    {
        if (store == null)
        {
            return;
        }
        try
        {
            store.close();
        }
        catch (MessagingException ignored)
        {

        }
    }

    public record ConnectionCheck(boolean ok, String code, String message, List<String> folders)
    {
    }

    private Batch readBatch(IMAPFolder folder, long knownUidValidity, long lastUid, int limit)
        throws MessagingException
    {
        long uidValidity = folder.getUIDValidity();
        boolean changed = uidValidity != knownUidValidity;
        long fromUid = changed ? 1 : lastUid + 1;

        record Pending(Message message, long uid)
        {
        }
        List<Pending> pending = new ArrayList<>();
        for (Message message : folder.getMessagesByUID(fromUid, UIDFolder.LASTUID))
        {
            long uid = folder.getUID(message);

            if (uid >= fromUid)
            {
                pending.add(new Pending(message, uid));
            }
        }
        pending.sort(Comparator.comparingLong(Pending::uid));
        if (pending.size() > limit)
        {
            pending = new ArrayList<>(pending.subList(0, limit));
        }

        if (!pending.isEmpty())
        {
            Message[] messages = pending.stream().map(Pending::message).toArray(Message[]::new);
            FetchProfile profile = new FetchProfile();
            profile.add(IMAPFolder.FetchProfileItem.HEADERS);
            folder.fetch(messages, profile);
        }

        List<Header> headers = new ArrayList<>(pending.size());
        for (Pending item : pending)
        {
            headers.add(toHeader(item.message(), item.uid()));
        }
        return new Batch(uidValidity, changed, headers);
    }

    private static Header toHeader(Message message, long uid) throws MessagingException
    {
        String[] messageIds = message.getHeader("Message-ID");
        Instant sentAt = message.getSentDate() != null
            ? message.getSentDate().toInstant()
            : message.getReceivedDate() != null ? message.getReceivedDate().toInstant() : null;
        String sender = join(message.getFrom());
        return new Header(
            uid,
            messageIds == null || messageIds.length == 0 ? null : messageIds[0],
            sender,
            join(message.getRecipients(Message.RecipientType.TO)),
            join(message.getRecipients(Message.RecipientType.CC)),
            message.getSubject(),
            sentAt,
            isDeliveryNotice(sender, message.getContentType()));
    }

    private static String join(Address[] addresses)
    {
        if (addresses == null)
        {
            return null;
        }
        return String.join(", ", Arrays.stream(addresses).map(Address::toString).toList());
    }
}
