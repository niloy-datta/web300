package com.shl.operations.mailintelligence;

import java.nio.BufferUnderflowException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.HexFormat;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/** AES-256-GCM for mailbox authorization codes. Plaintext is never stored, logged or returned. */
@Component
class MailCredentialCipher
{
    private static final int IV_BYTES = 12;
    private static final int TAG_BITS = 128;

    private final SecretKeySpec key;
    private final SecureRandom random = new SecureRandom();

    MailCredentialCipher(@Value("${MAIL_ENCRYPTION_KEY:}") String hexKey)
    {
        if (hexKey == null || hexKey.isBlank())
        {
            this.key = null;
        }
        else if (hexKey.matches("[0-9a-fA-F]{64}"))
        {
            this.key = new SecretKeySpec(HexFormat.of().parseHex(hexKey), "AES");
        }
        else
        {
            throw new IllegalStateException("MAIL_ENCRYPTION_KEY must be 64 hexadecimal characters");
        }
    }

    boolean configured()
    {
        return key != null;
    }

    String encrypt(String plaintext)
    {
        requireKey();
        try
        {
            byte[] iv = new byte[IV_BYTES];
            random.nextBytes(iv);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(TAG_BITS, iv));
            byte[] sealed = cipher.doFinal(plaintext.getBytes(StandardCharsets.UTF_8));
            return Base64.getEncoder().encodeToString(
                ByteBuffer.allocate(iv.length + sealed.length).put(iv).put(sealed).array());
        }
        catch (GeneralSecurityException e)
        {
            throw new IllegalStateException("Mailbox credential could not be encrypted", e);
        }
    }

    String decrypt(String stored)
    {
        requireKey();
        try
        {
            ByteBuffer buffer = ByteBuffer.wrap(Base64.getDecoder().decode(stored));
            byte[] iv = new byte[IV_BYTES];
            buffer.get(iv);
            byte[] sealed = new byte[buffer.remaining()];
            buffer.get(sealed);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(TAG_BITS, iv));
            return new String(cipher.doFinal(sealed), StandardCharsets.UTF_8);
        }
        catch (GeneralSecurityException | IllegalArgumentException | BufferUnderflowException e)
        {
            throw new IllegalStateException("Mailbox credential could not be decrypted", e);
        }
    }

    private void requireKey()
    {
        if (key == null)
        {
            throw new IllegalStateException("MAIL_ENCRYPTION_KEY is not configured");
        }
    }
}
