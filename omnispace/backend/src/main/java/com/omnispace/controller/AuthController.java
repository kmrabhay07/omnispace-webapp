package com.omnispace.controller;
import com.omnispace.dto.*;
import com.omnispace.model.PasswordResetToken;
import com.omnispace.model.User;
import com.omnispace.repository.PasswordResetTokenRepository;
import com.omnispace.repository.UserRepository;
import com.omnispace.security.*;
import com.omnispace.service.EmailService;
import jakarta.validation.Valid;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Locale;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.security.authentication.*;
import org.springframework.security.core.Authentication;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
@RestController
@RequestMapping("/api/auth")
@RequiredArgsConstructor
public class AuthController {
    private static final SecureRandom RANDOM = new SecureRandom();
    private final AuthenticationManager authenticationManager;
    private final UserRepository users;
    private final PasswordResetTokenRepository resetTokens;
    private final PasswordEncoder passwordEncoder;
    private final JwtTokenProvider tokenProvider;
    private final CurrentUser currentUser;
    private final EmailService emailService;

    @Value("${app.mail.frontend-url:https://omnispace-webapp-x3xh.vercel.app}")
    private String frontendUrl;
    @PostMapping("/login")
    public AuthResponse login(@Valid @RequestBody AuthRequest.Login input) {
        return authenticate(input.getEmail().trim().toLowerCase(Locale.ROOT), input.getPassword());
    }
    @PostMapping("/register") @ResponseStatus(HttpStatus.ACCEPTED)
    public void register(@Valid @RequestBody AuthRequest.Register input) {
        String email = input.getEmail().trim().toLowerCase(Locale.ROOT);
        if (input.getPassword().getBytes(StandardCharsets.UTF_8).length > 72)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Password must be at most 72 UTF-8 bytes");
        String passwordHash = passwordEncoder.encode(input.getPassword());
        if (users.existsByEmailIgnoreCase(email)) return;

        User user = new User();
        user.setName(input.getName().trim()); user.setEmail(email);
        user.setPassword(passwordHash); user.setRole("USER");
        try {
            users.insert(user);
        } catch (DuplicateKeyException ignored) {
            // A concurrent registration already created the account.
        }
    }
    @GetMapping("/me")
    public AuthResponse me(Authentication authentication) {
        User user = currentUser.require(authentication);
        return new AuthResponse(null, "Bearer", user.getId(), user.getName(), user.getEmail(), user.getRole());
    }
    @PostMapping("/forgot-password")
    public Map<String, String> forgotPassword(@Valid @RequestBody AuthRequest.ForgotPassword input) {
        String email = input.getEmail().trim().toLowerCase(Locale.ROOT);
        users.findByEmail(email).ifPresent(user -> {
            byte[] raw = new byte[32];
            RANDOM.nextBytes(raw);
            String token = Base64.getUrlEncoder().withoutPadding().encodeToString(raw);
            PasswordResetToken prt = new PasswordResetToken();
            prt.setEmail(email);
            prt.setTokenHash(sha256Hex(token));
            prt.setExpiresAt(Instant.now().plus(30, ChronoUnit.MINUTES));
            prt.setUsed(false);
            resetTokens.insert(prt);
            String base = frontendUrl.endsWith("/") ? frontendUrl.substring(0, frontendUrl.length() - 1) : frontendUrl;
            emailService.sendPasswordResetEmail(email, user.getName(), base + "/reset-password?token=" + token);
        });
        return Map.of("message", "If an account exists for that email, a reset link has been sent.");
    }
    @PostMapping("/reset-password")
    public Map<String, String> resetPassword(@Valid @RequestBody AuthRequest.ResetPassword input) {
        if (input.getNewPassword().getBytes(StandardCharsets.UTF_8).length > 72)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Password must be at most 72 UTF-8 bytes");
        PasswordResetToken prt = resetTokens.findByTokenHash(sha256Hex(input.getToken().trim()))
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid or expired reset link"));
        if (prt.isUsed() || prt.getExpiresAt().isBefore(Instant.now()))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid or expired reset link");
        User user = users.findByEmail(prt.getEmail())
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "Account not found"));
        user.setPassword(passwordEncoder.encode(input.getNewPassword()));
        users.save(user);
        prt.setUsed(true);
        resetTokens.save(prt);
        return Map.of("message", "Password updated successfully. You can now sign in.");
    }
    private static String sha256Hex(String value) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (Exception ex) {
            throw new IllegalStateException("SHA-256 unavailable", ex);
        }
    }
    private AuthResponse authenticate(String email, String password) {
        Authentication authentication = authenticationManager.authenticate(new UsernamePasswordAuthenticationToken(email, password));
        User user = currentUser.require(authentication);
        return new AuthResponse(tokenProvider.generateToken(authentication), "Bearer",
            user.getId(), user.getName(), user.getEmail(), user.getRole());
    }
}
