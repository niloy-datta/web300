package com.shl.operations.documents.vault;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Locale;
import java.util.Set;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import org.springframework.stereotype.Component;

@Component
public class FileSecurityValidator
{

    public static final long MAX_FILE_SIZE = 25 * 1024 * 1024;
    public static final long MAX_UNCOMPRESSED_ZIP_SIZE = 100 * 1024 * 1024;
    public static final int MAX_ZIP_ENTRIES = 5000;

    private static final Set<String> BLOCKED_EXTENSIONS = Set.of(
        "exe", "bat", "cmd", "sh", "ps1", "jsp", "jar", "war", "php", "vbs",
        "js", "mjs", "py", "dll", "so", "com", "scr", "msi", "pif", "hta",
        "cpl", "class", "bin", "elf", "app", "dylib", "deb", "rpm"
    );

    private static final byte[] PDF_MAGIC = new byte[]{0x25, 0x50, 0x44, 0x46, 0x2D};
    private static final byte[] PNG_MAGIC = new byte[]{(byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A};
    private static final byte[] JPEG_MAGIC = new byte[]{(byte) 0xFF, (byte) 0xD8, (byte) 0xFF};
    private static final byte[] ZIP_MAGIC = new byte[]{0x50, 0x4B, 0x03, 0x04};

    public void validateFile(String fileName, String declaredContentType, byte[] content)
    {
        if (content == null || content.length == 0)
        {
            throw new IllegalArgumentException("File content cannot be empty");
        }
        if (content.length > MAX_FILE_SIZE)
        {
            throw new IllegalArgumentException("File size exceeds maximum allowed size of 25 MB");
        }
        if (fileName == null || fileName.isBlank())
        {
            throw new IllegalArgumentException("File name cannot be empty");
        }

        String extension = getFileExtension(fileName).toLowerCase(Locale.ROOT);
        if (BLOCKED_EXTENSIONS.contains(extension))
        {
            throw new SecurityException("Upload of executable or potentially malicious file type '." + extension + "' is strictly forbidden");
        }


        boolean isDeclaredPdf = "application/pdf".equalsIgnoreCase(declaredContentType) || "pdf".equals(extension);
        boolean isDeclaredImage = (declaredContentType != null && declaredContentType.startsWith("image/"))
            || Set.of("png", "jpg", "jpeg").contains(extension);
        boolean isDeclaredSpreadsheetOrZip = "xlsx".equals(extension) || "xls".equals(extension)
            || "docx".equals(extension) || "zip".equals(extension)
            || (declaredContentType != null && (declaredContentType.contains("spreadsheet") || declaredContentType.contains("zip")));
        boolean isDeclaredCsv = "csv".equals(extension) || "text/csv".equalsIgnoreCase(declaredContentType)
            || "txt".equals(extension) || "text/plain".equalsIgnoreCase(declaredContentType);

        if (isDeclaredPdf)
        {
            if (!matchesMagic(content, PDF_MAGIC))
            {
                throw new SecurityException("Declared PDF file failed magic byte verification");
            }
        } else if (isDeclaredImage)
        {
            boolean matchesPng = matchesMagic(content, PNG_MAGIC);
            boolean matchesJpeg = matchesMagic(content, JPEG_MAGIC);
            if (!matchesPng && !matchesJpeg)
            {
                throw new SecurityException("Declared image file failed PNG/JPEG signature verification");
            }
        } else if (isDeclaredSpreadsheetOrZip)
        {
            if (!matchesMagic(content, ZIP_MAGIC))
            {
                throw new SecurityException("Declared spreadsheet/archive file failed ZIP/OOXML signature verification");
            }
            validateZipStructure(content);
        } else if (isDeclaredCsv)
        {

            int checkLen = Math.min(content.length, 2048);
            for (int i = 0; i < checkLen; i++)
            {
                if (content[i] == 0)
                {
                    throw new SecurityException("CSV/text file contains invalid binary content");
                }
            }
        }
    }

    private void validateZipStructure(byte[] content)
    {
        try (ZipInputStream zis = new ZipInputStream(new ByteArrayInputStream(content)))
        {
            ZipEntry entry;
            long totalUncompressed = 0;
            int entriesCount = 0;
            byte[] buffer = new byte[8192];

            while ((entry = zis.getNextEntry()) != null)
            {
                entriesCount++;
                if (entriesCount > MAX_ZIP_ENTRIES)
                {
                    throw new SecurityException("Archive contains too many entries (zip bomb defense)");
                }

                String name = entry.getName();
                if (name.contains("../") || name.contains("..\\"))
                {
                    throw new SecurityException("Archive entry contains illegal path traversal sequence: " + name);
                }

                int read;
                while ((read = zis.read(buffer)) != -1)
                {
                    totalUncompressed += read;
                    if (totalUncompressed > MAX_UNCOMPRESSED_ZIP_SIZE)
                    {
                        throw new SecurityException("Uncompressed archive size exceeds maximum safe limit of 100 MB");
                    }
                }
                zis.closeEntry();
            }
        } catch (IOException e)
        {
            throw new SecurityException("Corrupted or malicious archive structure: " + e.getMessage());
        }
    }

    public String sanitizeFileName(String fileName)
    {
        if (fileName == null || fileName.isBlank())
        {
            return "unnamed_document";
        }
        String baseName = fileName.replace('\\', '/');
        int lastSlash = baseName.lastIndexOf('/');
        if (lastSlash >= 0)
        {
            baseName = baseName.substring(lastSlash + 1);
        }
        String cleaned = baseName.replaceAll("[^a-zA-Z0-9._-]", "_");
        if (cleaned.isBlank() || cleaned.equals("."))
        {
            return "unnamed_document";
        }
        return cleaned;
    }

    public String sanitizeCsvFormulaInjection(String text)
    {
        if (text == null || text.isEmpty())
        {
            return text;
        }
        char first = text.charAt(0);
        if (first == '=' || first == '+' || first == '-' || first == '@' || first == '\t' || first == '\r')
        {
            return "'" + text;
        }
        return text;
    }

    public String getFileExtension(String fileName)
    {
        if (fileName == null) return "";
        int dot = fileName.lastIndexOf('.');
        if (dot < 0 || dot == fileName.length() - 1)
        {
            return "";
        }
        return fileName.substring(dot + 1);
    }

    private boolean matchesMagic(byte[] data, byte[] magic)
    {
        if (data.length < magic.length)
        {
            return false;
        }
        for (int i = 0; i < magic.length; i++)
        {
            if (data[i] != magic[i])
            {
                return false;
            }
        }
        return true;
    }
}
