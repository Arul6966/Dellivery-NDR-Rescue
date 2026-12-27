package com.dellivery.ndr.integration;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.web.reactive.function.client.WebClient;
import org.springframework.web.reactive.function.client.WebClientResponseException;

import java.time.Duration;
import java.util.Map;
import java.util.concurrent.ConcurrentLinkedDeque;

@Service
public class TmsClientService {

    private final WebClient webClient;
    private final int rateLimitPerMinute;
    private final Duration timeout;
    private final ConcurrentLinkedDeque<Long> requestTimestamps = new ConcurrentLinkedDeque<>();

    public TmsClientService(
            @Value("${app.tms.base-url}") String baseUrl,
            @Value("${app.tms.rate-limit-per-minute:30}") int rateLimitPerMinute,
            @Value("${app.tms.timeout-seconds:7}") int timeoutSeconds) {
        this.webClient = WebClient.builder()
                .baseUrl(baseUrl)
                .defaultHeader(HttpHeaders.CONTENT_TYPE, MediaType.APPLICATION_JSON_VALUE)
                .build();
        this.rateLimitPerMinute = rateLimitPerMinute;
        this.timeout = Duration.ofSeconds(timeoutSeconds);
    }

    private synchronized void acquireRatePermit() throws InterruptedException {
        long now = System.currentTimeMillis();
        long cutoff = now - 60_000L;
        while (!requestTimestamps.isEmpty() && requestTimestamps.peekFirst() < cutoff) {
            requestTimestamps.pollFirst();
        }
        if (requestTimestamps.size() >= rateLimitPerMinute) {
            long waitMs = Math.max(100L, requestTimestamps.peekFirst() + 60_000L - now);
            Thread.sleep(Math.min(waitMs, 4000L));
        }
        requestTimestamps.addLast(System.currentTimeMillis());
    }

    @SuppressWarnings("unchecked")
    public Map<String, Object> getNdrByAwb(String awb, String apiKey) {
        for (int attempt = 1; attempt <= 3; attempt++) {
            try {
                acquireRatePermit();
                return webClient.get()
                        .uri(u -> u.path("/v1/ndr").queryParam("awb", awb).build())
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + apiKey)
                        .retrieve()
                        .bodyToMono(Map.class)
                        .block(timeout);
            } catch (Exception e) {
                if (attempt == 3) throw new RuntimeException("TMS NDR fetch failed after retries: " + e.getMessage(), e);
                sleepBackoff(attempt);
            }
        }
        throw new RuntimeException("Unreachable TMS retry state");
    }

    @SuppressWarnings("unchecked")
    public Map<String, Object> getShipment(String awb, String apiKey) {
        for (int attempt = 1; attempt <= 3; attempt++) {
            try {
                acquireRatePermit();
                return webClient.get()
                        .uri("/v1/shipments/{awb}", awb)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + apiKey)
                        .retrieve()
                        .bodyToMono(Map.class)
                        .block(timeout);
            } catch (Exception e) {
                if (attempt == 3) throw new RuntimeException("TMS shipment lookup failed: " + e.getMessage(), e);
                sleepBackoff(attempt);
            }
        }
        return Map.of();
    }

    @SuppressWarnings("unchecked")
    public Map<String, Object> checkPincodeServiceability(String pincode, String apiKey) {
        try {
            acquireRatePermit();
            return webClient.get()
                    .uri("/v1/pincodes/{pincode}", pincode)
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + apiKey)
                    .retrieve()
                    .bodyToMono(Map.class)
                    .block(timeout);
        } catch (Exception e) {
            return Map.of("pincode", pincode, "valid", true, "serviceable", false, "error", e.getMessage());
        }
    }

    /**
     * Executes an idempotent POST write to Dellivery TMS.
     * On timeout, NEVER immediately sends a duplicate POST — verifies shipment state via GET first.
     */
    @SuppressWarnings("unchecked")
    public Map<String, Object> idempotentWrite(
            String awb,
            String path,
            Map<String, Object> body,
            String idempotencyKey,
            String apiKey) {
        try {
            acquireRatePermit();
            Map<String, Object> res = webClient.post()
                    .uri(path)
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + apiKey)
                    .header("Idempotency-Key", idempotencyKey)
                    .bodyValue(body)
                    .retrieve()
                    .bodyToMono(Map.class)
                    .block(timeout);
            Map<String, Object> verified = getShipment(awb, apiKey);
            return Map.of("ok", true, "response", res == null ? Map.of() : res, "verified", verified);
        } catch (WebClientResponseException ex) {
            return Map.of("ok", false, "status", ex.getStatusCode().value(), "error", ex.getResponseBodyAsString());
        } catch (Exception timeoutOrNetwork) {
            // Post-timeout state check before safe retry with identical idempotency key
            Map<String, Object> state = getShipment(awb, apiKey);
            return Map.of("ok", false, "timedOut", true, "probedState", state, "idempotencyKey", idempotencyKey);
        }
    }

    private void sleepBackoff(int attempt) {
        try {
            Thread.sleep((long) Math.min(250 * Math.pow(2, attempt), 2500));
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        }
    }
}
