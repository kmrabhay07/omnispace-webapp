package com.omnispace;

import com.omnispace.security.ApiRequestLimits;
import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import static org.assertj.core.api.Assertions.assertThat;

class RateLimitTest {
    @Test
    void loginRateLimitsAfterTenRequestsPerMinute() throws Exception {
        ApiRequestLimits filter = new ApiRequestLimits();
        FilterChain passThrough = (req, res) -> {};

        for (int i = 0; i < 10; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/auth/login");
            req.setRemoteAddr("10.0.0.5");
            MockHttpServletResponse res = new MockHttpServletResponse();
            filter.doFilter(req, res, passThrough);
            assertThat(res.getStatus()).isEqualTo(200);
        }

        MockHttpServletRequest blockedReq = new MockHttpServletRequest("POST", "/api/auth/login");
        blockedReq.setRemoteAddr("10.0.0.5");
        MockHttpServletResponse blockedRes = new MockHttpServletResponse();
        filter.doFilter(blockedReq, blockedRes, passThrough);
        assertThat(blockedRes.getStatus()).isEqualTo(429);
        assertThat(blockedRes.getHeader("Retry-After")).isEqualTo("60");
    }

    @Test
    void passwordResetRateLimitsAfterFiveRequestsPerMinute() throws Exception {
        ApiRequestLimits filter = new ApiRequestLimits();
        FilterChain passThrough = (req, res) -> {};

        for (int i = 0; i < 5; i++) {
            String path = i % 2 == 0 ? "/api/auth/forgot-password" : "/api/auth/reset-password";
            MockHttpServletRequest req = new MockHttpServletRequest("POST", path);
            req.setRemoteAddr("10.0.0.9");
            MockHttpServletResponse res = new MockHttpServletResponse();
            filter.doFilter(req, res, passThrough);
            assertThat(res.getStatus()).isEqualTo(200);
        }

        MockHttpServletRequest blockedReq = new MockHttpServletRequest("POST", "/api/auth/forgot-password");
        blockedReq.setRemoteAddr("10.0.0.9");
        MockHttpServletResponse blockedRes = new MockHttpServletResponse();
        filter.doFilter(blockedReq, blockedRes, passThrough);
        assertThat(blockedRes.getStatus()).isEqualTo(429);
    }
}
