package com.shl.operations.documents.vault;

import java.io.IOException;

public interface StorageEngine
{
    void store(String path, byte[] content) throws IOException;
    byte[] retrieve(String path) throws IOException;
    void delete(String path) throws IOException;
    boolean exists(String path);
}
