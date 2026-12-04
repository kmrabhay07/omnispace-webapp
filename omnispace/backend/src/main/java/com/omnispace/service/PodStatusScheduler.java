package com.omnispace.service;

import com.omnispace.repository.DesignProjectRepository;
import com.omnispace.repository.PropertyRepository;
import com.omnispace.repository.UserRepository;
import java.lang.management.ManagementFactory;
import java.time.Duration;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.bson.Document;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

@Slf4j
@Service
@RequiredArgsConstructor
public class PodStatusScheduler {
    private final MongoTemplate mongoTemplate;
    private final UserRepository users;
    private final PropertyRepository properties;
    private final DesignProjectRepository designs;
    private final EmailService emailService;

    @Value("${app.mail.status-to:ak24nov2002@gmail.com}")
    private String statusRecipient;

    @Scheduled(cron = "${app.mail.status-cron:0 0 9 * * *}", zone = "Asia/Kolkata")
    public void sendDailyPodStatus() {
        sendNow(statusRecipient);
    }

    public PodReport sendNow(String recipientOverride) {
        String to = StringUtils.hasText(recipientOverride) ? recipientOverride : statusRecipient;
        long startNs = System.nanoTime();
        String dbStatus = "UP";
        long dbPingMs = 0;
        long userCount = 0;
        long propertyCount = 0;
        long designCount = 0;
        String dbError = "";

        try {
            mongoTemplate.executeCommand(new Document("ping", 1));
            dbPingMs = (System.nanoTime() - startNs) / 1_000_000;
            userCount = users.count();
            propertyCount = properties.count();
            designCount = designs.count();
        } catch (Exception ex) {
            dbStatus = "DOWN";
            dbError = ex.getMessage() != null ? ex.getMessage() : "Connection failed";
            log.error("Daily pod status DB ping failed: {}", dbError);
        }

        Duration uptime = Duration.ofMillis(ManagementFactory.getRuntimeMXBean().getUptime());
        long heapUsedMb = (Runtime.getRuntime().totalMemory() - Runtime.getRuntime().freeMemory()) / (1024 * 1024);
        long heapMaxMb = Runtime.getRuntime().maxMemory() / (1024 * 1024);
        String nowIst = ZonedDateTime.now(ZoneId.of("Asia/Kolkata"))
            .format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm z"));

        String subject = String.format("[OmniSpace Pod %s] Daily Status Report (%s)", dbStatus, nowIst);
        String html = """
            <div style="font-family:Inter,Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;background:#0f172a;color:#f8fafc;border-radius:12px;">
              <h2 style="margin:0 0 8px;color:%s;">OmniSpace Backend Pod: %s</h2>
              <p style="margin:0 0 18px;color:#94a3b8;font-size:13px;">Checked at %s</p>
              <table style="width:100%%;border-collapse:collapse;background:#1e293b;border-radius:8px;overflow:hidden;">
                <tr><td style="padding:10px 14px;color:#94a3b8;">Autonomous DB</td><td style="padding:10px 14px;font-weight:700;">%s (%d ms)</td></tr>
                <tr><td style="padding:10px 14px;color:#94a3b8;">Pod Uptime</td><td style="padding:10px 14px;">%dd %dh %dm</td></tr>
                <tr><td style="padding:10px 14px;color:#94a3b8;">JVM Heap</td><td style="padding:10px 14px;">%d MB / %d MB</td></tr>
                <tr><td style="padding:10px 14px;color:#94a3b8;">Users</td><td style="padding:10px 14px;">%d</td></tr>
                <tr><td style="padding:10px 14px;color:#94a3b8;">Properties</td><td style="padding:10px 14px;">%d</td></tr>
                <tr><td style="padding:10px 14px;color:#94a3b8;">Saved Designs</td><td style="padding:10px 14px;">%d</td></tr>
              </table>
              %s
            </div>
            """.formatted(
            "UP".equals(dbStatus) ? "#4ade80" : "#f87171",
            dbStatus,
            nowIst,
            dbStatus, dbPingMs,
            uptime.toDays(), uptime.toHoursPart(), uptime.toMinutesPart(),
            heapUsedMb, heapMaxMb,
            userCount, propertyCount, designCount,
            dbError.isEmpty() ? "" : "<p style=\"color:#fca5a5;margin-top:14px;font-size:12px;\">Error: " + dbError + "</p>"
        );

        boolean sent = StringUtils.hasText(to) && emailService.sendHtmlEmail(to, subject, html);
        return new PodReport(dbStatus, dbPingMs, uptime.toMinutes(), heapUsedMb, heapMaxMb, userCount, propertyCount, designCount, sent);
    }

    public record PodReport(
        String dbStatus,
        long dbPingMs,
        long uptimeMinutes,
        long heapUsedMb,
        long heapMaxMb,
        long users,
        long properties,
        long designs,
        boolean emailSent
    ) {}
}
