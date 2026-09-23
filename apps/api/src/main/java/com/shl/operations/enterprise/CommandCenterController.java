package com.shl.operations.enterprise;

import java.util.Map;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/command-center")
@PreAuthorize("hasAnyRole('ADMIN','MANAGEMENT')")
public class CommandCenterController
{
    private final CommandCenterService commandCenterService;

    public CommandCenterController(CommandCenterService commandCenterService)
    {
        this.commandCenterService = commandCenterService;
    }

    @GetMapping("/summary")
    public Map<String, Object> summary()
    {
        return commandCenterService.summary();
    }
}
