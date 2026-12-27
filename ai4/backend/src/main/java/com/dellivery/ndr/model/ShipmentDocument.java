package com.dellivery.ndr.model;

import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.index.Indexed;
import org.springframework.data.mongodb.core.mapping.Document;

import java.time.Instant;

@Document(collection = "shipments")
public class ShipmentDocument {
    @Id
    private String id;
    @Indexed(unique = true)
    private String awb;
    @Indexed
    private String ndrId;
    @Indexed
    private String brand;
    private String customerName;
    private String customerPhoneMasked;
    private String addressMasked;
    private String city;
    private String pincode;
    @Indexed
    private String reasonCode;
    private String courierRemark;
    private String paymentMode;
    private int codAmount;
    private int attemptNo;
    private String shipmentStatus;
    private String conversationStatus;
    private String aiResolution;
    private String language;
    private String nextAttemptDate;
    private String nextAttemptSlot;
    private String paymentLink;
    private boolean optedOut;
    private Instant attemptedAt;
    private Instant lastUpdated;

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getAwb() { return awb; }
    public void setAwb(String awb) { this.awb = awb; }
    public String getNdrId() { return ndrId; }
    public void setNdrId(String ndrId) { this.ndrId = ndrId; }
    public String getBrand() { return brand; }
    public void setBrand(String brand) { this.brand = brand; }
    public String getCustomerName() { return customerName; }
    public void setCustomerName(String customerName) { this.customerName = customerName; }
    public String getCustomerPhoneMasked() { return customerPhoneMasked; }
    public void setCustomerPhoneMasked(String customerPhoneMasked) { this.customerPhoneMasked = customerPhoneMasked; }
    public String getAddressMasked() { return addressMasked; }
    public void setAddressMasked(String addressMasked) { this.addressMasked = addressMasked; }
    public String getCity() { return city; }
    public void setCity(String city) { this.city = city; }
    public String getPincode() { return pincode; }
    public void setPincode(String pincode) { this.pincode = pincode; }
    public String getReasonCode() { return reasonCode; }
    public void setReasonCode(String reasonCode) { this.reasonCode = reasonCode; }
    public String getCourierRemark() { return courierRemark; }
    public void setCourierRemark(String courierRemark) { this.courierRemark = courierRemark; }
    public String getPaymentMode() { return paymentMode; }
    public void setPaymentMode(String paymentMode) { this.paymentMode = paymentMode; }
    public int getCodAmount() { return codAmount; }
    public void setCodAmount(int codAmount) { this.codAmount = codAmount; }
    public int getAttemptNo() { return attemptNo; }
    public void setAttemptNo(int attemptNo) { this.attemptNo = attemptNo; }
    public String getShipmentStatus() { return shipmentStatus; }
    public void setShipmentStatus(String shipmentStatus) { this.shipmentStatus = shipmentStatus; }
    public String getConversationStatus() { return conversationStatus; }
    public void setConversationStatus(String conversationStatus) { this.conversationStatus = conversationStatus; }
    public String getAiResolution() { return aiResolution; }
    public void setAiResolution(String aiResolution) { this.aiResolution = aiResolution; }
    public String getLanguage() { return language; }
    public void setLanguage(String language) { this.language = language; }
    public String getNextAttemptDate() { return nextAttemptDate; }
    public void setNextAttemptDate(String nextAttemptDate) { this.nextAttemptDate = nextAttemptDate; }
    public String getNextAttemptSlot() { return nextAttemptSlot; }
    public void setNextAttemptSlot(String nextAttemptSlot) { this.nextAttemptSlot = nextAttemptSlot; }
    public String getPaymentLink() { return paymentLink; }
    public void setPaymentLink(String paymentLink) { this.paymentLink = paymentLink; }
    public boolean isOptedOut() { return optedOut; }
    public void setOptedOut(boolean optedOut) { this.optedOut = optedOut; }
    public Instant getAttemptedAt() { return attemptedAt; }
    public void setAttemptedAt(Instant attemptedAt) { this.attemptedAt = attemptedAt; }
    public Instant getLastUpdated() { return lastUpdated; }
    public void setLastUpdated(Instant lastUpdated) { this.lastUpdated = lastUpdated; }
}
