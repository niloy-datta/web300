package com.shl.operations.documents.vault;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.nio.file.StandardOpenOption;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

@Component
public class LocalFileSystemStorageEngine implements StorageEngine
{

    private final Path rootPath;

    /**
     * Fails fast when the configured storage root cannot be created or written. Vault binaries
     * must never be redirected silently to an ephemeral location: the application refuses to
     * start and the container health check surfaces the misconfiguration instead.
     */
    public LocalFileSystemStorageEngine(@Value("${shl.storage.root:data/storage}") String rootDir)
    {
        this.rootPath = Paths.get(rootDir).toAbsolutePath().normalize();
        try
        {
            Files.createDirectories(this.rootPath);
        } catch (IOException e)
        {
            throw new IllegalStateException("Failed to initialize storage root directory: " + this.rootPath
                + " (set SHL_STORAGE_ROOT to a directory writable by the API process user)", e);
        }
        Path probe = this.rootPath.resolve(".write-probe-" + UUID.randomUUID());
        try
        {
            Files.write(probe, new byte[0], StandardOpenOption.CREATE_NEW, StandardOpenOption.WRITE);
            Files.delete(probe);
        } catch (IOException e)
        {
            throw new IllegalStateException("Storage root directory is not writable: " + this.rootPath
                + " (set SHL_STORAGE_ROOT to a directory writable by the API process user)", e);
        }
    }

    @Override
    public void store(String relativePath, byte[] content) throws IOException
    {
        Path target = resolveSecure(relativePath);
        Path parent = target.getParent();
        if (parent != null)
        {
            Files.createDirectories(parent);
        }


        Path tempFile = parent != null
            ? parent.resolve(".tmp_" + UUID.randomUUID())
            : rootPath.resolve(".tmp_" + UUID.randomUUID());

        try
        {
            Files.write(tempFile, content, StandardOpenOption.CREATE_NEW, StandardOpenOption.WRITE);



            Files.createLink(target, tempFile);
        }
        finally
        {
            Files.deleteIfExists(tempFile);
        }
    }

    @Override
    public byte[] retrieve(String relativePath) throws IOException
    {
        Path target = resolveSecure(relativePath);
        if (!Files.exists(target))
        {
            throw new IOException("File not found in storage: " + relativePath);
        }

        Path realTarget = target.toRealPath();
        Path realRoot = rootPath.toRealPath();
        if (!realTarget.startsWith(realRoot))
        {
            throw new SecurityException("Symlink directory traversal detected: " + relativePath);
        }
        return Files.readAllBytes(realTarget);
    }

    @Override
    public void delete(String relativePath) throws IOException
    {
        Path target = resolveSecure(relativePath);
        Files.deleteIfExists(target);
    }

    @Override
    public boolean exists(String relativePath)
    {
        try
        {
            Path target = resolveSecure(relativePath);
            if (!Files.exists(target))
            {
                return false;
            }
            Path realTarget = target.toRealPath();
            Path realRoot = rootPath.toRealPath();
            return realTarget.startsWith(realRoot);
        } catch (Exception e)
        {
            return false;
        }
    }

    private Path resolveSecure(String relativePath)
    {
        if (relativePath == null || relativePath.isBlank())
        {
            throw new IllegalArgumentException("Storage path cannot be empty");
        }
        Path resolved = rootPath.resolve(relativePath).normalize().toAbsolutePath();
        if (!resolved.startsWith(rootPath))
        {
            throw new SecurityException("Directory traversal attempt detected: " + relativePath);
        }
        return resolved;
    }
}
