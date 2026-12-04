package com.omnispace.model;

import java.time.Instant;
import lombok.Data;
import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.index.Indexed;
import org.springframework.data.mongodb.core.mapping.Document;

@Data
@Document(collection = "password_reset_tokens")
public class PasswordResetToken {
    @Id
    private String id;

    private String email;

    @Indexed(unique = true)
    private String tokenHash;

    private Instant expiresAt;
    private boolean used;
    private Instant createdAt = Instant.now();
}
