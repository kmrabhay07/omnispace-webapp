package com.omnispace.controller;

import com.omnispace.service.PodStatusScheduler;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/admin/pod-status")
@RequiredArgsConstructor
public class AdminStatusController {
    private final PodStatusScheduler podStatusScheduler;

    @PostMapping("/send")
    public PodStatusScheduler.PodReport triggerStatusEmail(@RequestParam(required = false) String to) {
        return podStatusScheduler.sendNow(to);
    }
}
