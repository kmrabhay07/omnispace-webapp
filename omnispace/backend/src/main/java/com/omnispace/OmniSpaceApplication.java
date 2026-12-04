package com.omnispace;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
public class OmniSpaceApplication {
    public static void main(String[] args) {
        SpringApplication.run(OmniSpaceApplication.class, args);
    }
}
