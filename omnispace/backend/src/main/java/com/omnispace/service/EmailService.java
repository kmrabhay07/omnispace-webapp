package com.omnispace.service;

import jakarta.mail.internet.MimeMessage;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

@Slf4j
@Service
@RequiredArgsConstructor
public class EmailService {
    private final ObjectProvider<JavaMailSender> mailSenderProvider;

    @Value("${spring.mail.username:}")
    private String smtpUsername;

    @Value("${spring.mail.password:}")
    private String smtpPassword;

    @Value("${app.mail.from:}")
    private String mailFrom;

    public boolean isConfigured() {
        return StringUtils.hasText(smtpUsername)
            && StringUtils.hasText(smtpPassword)
            && StringUtils.hasText(mailFrom);
    }

    public boolean sendHtmlEmail(String to, String subject, String htmlBody) {
        JavaMailSender sender = mailSenderProvider.getIfAvailable();
        if (sender == null || !isConfigured()) {
            log.warn("OCI SMTP email skipped (configure SMTP_USERNAME, SMTP_PASSWORD, and MAIL_FROM): to={}, subject={}", to, subject);
            return false;
        }
        try {
            MimeMessage msg = sender.createMimeMessage();
            MimeMessageHelper helper = new MimeMessageHelper(msg, "UTF-8");
            helper.setFrom(mailFrom);
            helper.setTo(to);
            helper.setSubject(subject);
            helper.setText(htmlBody, true);
            sender.send(msg);
            log.info("Sent email via OCI SMTP: to={}, subject={}", to, subject);
            return true;
        } catch (Exception ex) {
            log.error("Failed to send email via OCI SMTP: to={}, subject={}, err={}", to, subject, ex.getMessage());
            return false;
        }
    }

    public boolean sendPasswordResetEmail(String toEmail, String userName, String resetLink) {
        String safeName = StringUtils.hasText(userName) ? userName : "there";
        String html = """
            <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;background:#0f172a;color:#f8fafc;border-radius:12px;">
              <h2 style="margin:0 0 12px;color:#f472b6;">OmniSpace Password Reset</h2>
              <p style="color:#cbd5e1;line-height:1.6;">Hi %s,</p>
              <p style="color:#cbd5e1;line-height:1.6;">We received a request to reset your OmniSpace password. Click the button below within 30 minutes:</p>
              <p style="margin:24px 0;">
                <a href="%s" style="display:inline-block;padding:12px 20px;background:#ec4899;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:700;">Reset Password</a>
              </p>
              <p style="color:#94a3b8;font-size:12px;word-break:break-all;">Or copy this link: %s</p>
              <p style="color:#64748b;font-size:12px;margin-top:20px;">If you did not request this, you can safely ignore this email.</p>
            </div>
            """.formatted(escapeHtml(safeName), resetLink, resetLink);
        return sendHtmlEmail(toEmail, "Reset your OmniSpace password", html);
    }

    private static String escapeHtml(String s) {
        return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;");
    }
}
