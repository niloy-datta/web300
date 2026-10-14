package com.shl.operations.partnerintelligence;

import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.util.List;
import java.util.UUID;

import static org.springframework.http.HttpStatus.BAD_REQUEST;

/**
 * Controller for partner intelligence workbook upload, template inspection,
 * and asynchronous batch import tracking.
 */
@RestController
@RequestMapping("/api/partner-intelligence/import")
@PreAuthorize("hasAnyRole('ADMIN', 'MANAGEMENT')")
public class PartnerImportController
{
    private final PartnerImportService importService;

    public PartnerImportController(PartnerImportService importService)
    {
        this.importService = importService;
    }

    @PostMapping("/preview")
    public PartnerImportService.DetectionPreview previewWorkbook(
        @RequestParam("file") MultipartFile file
    )
    {
        if (file.isEmpty())
        {
            throw new ResponseStatusException(BAD_REQUEST, "File is required.");
        }
        try
        {
            return importService.previewWorkbook(file.getBytes(), file.getOriginalFilename());
        }
        catch (IOException e)
        {
            throw new ResponseStatusException(BAD_REQUEST, "Failed to read uploaded file: " + e.getMessage());
        }
    }

    @PostMapping("/upload")
    public PartnerImportService.ImportBatchInfo uploadAndProcess(
        @RequestParam("file") MultipartFile file,
        Authentication auth
    )
    {
        if (file.isEmpty())
        {
            throw new ResponseStatusException(BAD_REQUEST, "File is required.");
        }
        try
        {
            byte[] bytes = file.getBytes();
            String user = auth != null ? auth.getName() : "system";
            PartnerImportService.ImportBatchInfo batch = importService.createBatch(file.getOriginalFilename(), bytes, user);
            return importService.processBatch(batch.id(), bytes, user);
        }
        catch (IOException e)
        {
            throw new ResponseStatusException(BAD_REQUEST, "Failed to read uploaded file: " + e.getMessage());
        }
    }

    @GetMapping("/batches")
    public List<PartnerImportService.ImportBatchInfo> listBatches()
    {
        return importService.listBatches();
    }

    @GetMapping("/batches/{id}")
    public PartnerImportService.ImportBatchInfo getBatch(@PathVariable UUID id)
    {
        return importService.getBatch(id);
    }
}
