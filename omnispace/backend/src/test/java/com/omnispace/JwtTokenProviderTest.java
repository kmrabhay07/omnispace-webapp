package com.omnispace;

import com.omnispace.security.JwtTokenProvider;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.userdetails.User;
import org.springframework.test.util.ReflectionTestUtils;

import java.lang.management.ManagementFactory;
import java.nio.charset.StandardCharsets;
import java.util.List;
import javax.crypto.SecretKey;

import static org.assertj.core.api.Assertions.assertThat;

class JwtTokenProviderTest {
    private static final String SECRET = "test-only-secret-with-at-least-thirty-two-bytes";
    private static final int BOMB_BYTES = 64 * 1024 * 1024;
    private final SecretKey ours = Keys.hmacShaKeyFor(SECRET.getBytes(StandardCharsets.UTF_8));
    private final JwtTokenProvider tokens = new JwtTokenProvider();

    @BeforeEach void configure() {
        ReflectionTestUtils.setField(tokens, "jwtSecret", SECRET);
        ReflectionTestUtils.setField(tokens, "jwtExpirationMs", 60_000);
    }

    @Test void ownTokensAreAcceptedAndForeignOnesAreNot() {
        var user = new User("buyer@example.com", "unused", List.of());
        String token = tokens.generateToken(new UsernamePasswordAuthenticationToken(user, null));
        assertThat(tokens.validateJwtToken(token)).isTrue();
        assertThat(tokens.getEmailFromJwtToken(token)).isEqualTo("buyer@example.com");
        assertThat(tokens.validateJwtToken(Jwts.builder().subject("x").signWith(Jwts.SIG.HS256.key().build()).compact())).isFalse();
    }

    @Test void compressedTokensAreRefusedEvenWithAValidSignature() {
        assertThat(tokens.validateJwtToken(Jwts.builder().subject("x").compressWith(Jwts.ZIP.GZIP).signWith(ours).compact())).isFalse();
        assertThat(tokens.validateJwtToken(Jwts.builder().subject("x").compressWith(Jwts.ZIP.DEF).signWith(ours).compact())).isFalse();
    }

    /** GHSA-j78m-9g88-c867: a small token that inflates to a huge one must not use up memory. */
    @Test void decompressionBombsAreRejectedWithoutBeingInflated() {
        byte[] zeros = new byte[BOMB_BYTES];
        var rsa = Jwts.SIG.RS256.keyPair().build();
        for (var zip : List.of(Jwts.ZIP.DEF, Jwts.ZIP.GZIP)) {
            for (String bomb : List.of(
                    Jwts.builder().content(zeros).compressWith(zip).encryptWith(rsa.getPublic(), Jwts.KEY.RSA_OAEP_256, Jwts.ENC.A256GCM).compact(),
                    Jwts.builder().content(zeros).compressWith(zip).encryptWith(Jwts.ENC.A256GCM.key().build(), Jwts.ENC.A256GCM).compact(),
                    Jwts.builder().content(zeros).compressWith(zip).signWith(ours).compact())) {
                assertThat(bomb.length()).isLessThan(BOMB_BYTES / 100);
                var threads = (com.sun.management.ThreadMXBean) ManagementFactory.getThreadMXBean();
                long before = threads.getCurrentThreadAllocatedBytes();
                assertThat(tokens.validateJwtToken(bomb)).isFalse();
                assertThat(threads.getCurrentThreadAllocatedBytes() - before).isLessThan(BOMB_BYTES / 4);
            }
        }
    }
}
