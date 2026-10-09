package com.shl.operations.documents.vault;

import java.nio.charset.StandardCharsets;
import java.nio.file.FileAlreadyExistsException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.stream.Stream;
import org.junit.jupiter.api.RepeatedTest;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Plain unit tests (no database): stored binaries are immutable. A check-then-rename is not
 * atomic, and on POSIX rename(2) silently replaces an existing destination.
 */
class LocalFileSystemStorageEngineConcurrencyTest
{

    @TempDir
    Path root;

    @RepeatedTest(20)
    void concurrentWritersToTheSameKeyCannotOverwriteEachOther() throws Exception
    {
        LocalFileSystemStorageEngine engine = new LocalFileSystemStorageEngine(root.toString());
        int writers = 8;
        CountDownLatch start = new CountDownLatch(1);
        ExecutorService pool = Executors.newFixedThreadPool(writers);
        List<Future<String>> results = new ArrayList<>();
        try
        {
            for (int i = 0; i < writers; i++)
            {
                String payload = "writer-" + i + "-" + "x".repeat(64 * 1024);
                results.add(pool.submit(() ->
                {
                    start.await();
                    try
                    {
                        engine.store("vault/race/key.bin", payload.getBytes(StandardCharsets.US_ASCII));
                        return payload;
                    } catch (FileAlreadyExistsException expected)
                    {
                        return null;
                    }
                }));
            }
            start.countDown();
            List<String> winners = new ArrayList<>();
            for (Future<String> f : results)
            {
                String won = f.get(30, TimeUnit.SECONDS);
                if (won != null)
                {
                    winners.add(won);
                }
            }
            assertThat(winners).as("exactly one writer may create an immutable key").hasSize(1);
            assertThat(engine.retrieve("vault/race/key.bin"))
                .as("the stored bytes are the winner's, never another writer's")
                .isEqualTo(winners.getFirst().getBytes(StandardCharsets.US_ASCII));
        }
        finally
        {
            pool.shutdownNow();
        }
        try (Stream<Path> files = Files.walk(root))
        {
            assertThat(files.filter(Files::isRegularFile).map(p -> p.getFileName().toString()))
                .as("no temporary files are left behind").containsExactly("key.bin");
        }
    }

    @Test
    void anExistingBinaryIsNeverReplaced() throws Exception
    {
        LocalFileSystemStorageEngine engine = new LocalFileSystemStorageEngine(root.toString());
        engine.store("vault/a/v1", "original".getBytes(StandardCharsets.US_ASCII));
        assertThatThrownBy(() -> engine.store("vault/a/v1", "replacement".getBytes(StandardCharsets.US_ASCII)))
            .isInstanceOf(FileAlreadyExistsException.class);
        assertThat(engine.retrieve("vault/a/v1")).isEqualTo("original".getBytes(StandardCharsets.US_ASCII));
    }
}
