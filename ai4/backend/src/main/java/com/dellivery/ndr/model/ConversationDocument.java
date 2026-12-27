package com.dellivery.ndr.model;

import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.index.Indexed;
import org.springframework.data.mongodb.core.mapping.Document;

import java.time.Instant;

@Document(collection = "conversations")
public class ConversationDocument {
    @Id
    private String id;
    @Indexed
    private String awb;
    private String ndrId;
    private String brand;
    private String language;
    private String status;
    private String outcome;
    private boolean aiPaused;
    private boolean reminderSent;
    private boolean requiresHuman;
    private String tmsApiKeyOverride;
    private int totalTokens;
    private double totalCostInr;
    private Instant createdAt;
    private Instant lastMessageAt;

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getAwb() { return awb; }
    public void setAwb(String awb) { this.awb = awb; }
    public String getNdrId() { return ndrId; }
    public void setNdrId(String ndrId) { this.ndrId = ndrId; }
    public String getBrand() { return brand; }
    public void setBrand(String brand) { this.brand = brand; }
    public String getLanguage() { return language; }
    public void setLanguage(String language) { this.language = language; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public String getOutcome() { return outcome; }
    public void setOutcome(String outcome) { this.outcome = outcome; }
    public boolean isAiPaused() { return aiPaused; }
    public void setAiPaused(boolean aiPaused) { this.aiPaused = aiPaused; }
    public boolean isReminderSent() { return reminderSent; }
    public void setReminderSent(boolean reminderSent) { this.reminderSent = reminderSent; }
    public boolean isRequiresHuman() { return requiresHuman; }
    public void setRequiresHuman(boolean requiresHuman) { this.requiresHuman = requiresHuman; }
    public String getTmsApiKeyOverride() { return tmsApiKeyOverride; }
    public void setTmsApiKeyOverride(String tmsApiKeyOverride) { this.tmsApiKeyOverride = tmsApiKeyOverride; }
    public int getTotalTokens() { return totalTokens; }
    public void setTotalTokens(int totalTokens) { this.totalTokens = totalTokens; }
    public double getTotalCostInr() { return totalCostInr; }
    public void setTotalCostInr(double totalCostInr) { this.totalCostInr = totalCostInr; }
    public Instant getCreatedAt() { return createdAt; }
    public void setCreatedAt(Instant createdAt) { this.createdAt = createdAt; }
    public Instant getLastMessageAt() { return lastMessageAt; }
    public void setLastMessageAt(Instant lastMessageAt) { this.lastMessageAt = lastMessageAt; }
}
