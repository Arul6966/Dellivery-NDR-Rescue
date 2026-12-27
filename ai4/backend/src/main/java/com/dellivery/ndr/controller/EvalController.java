package com.dellivery.ndr.controller;

import com.dellivery.ndr.ai.GeminiAgentService;
import com.dellivery.ndr.integration.TmsClientService;
import com.dellivery.ndr.model.ConversationDocument;
import com.dellivery.ndr.model.MessageDocument;
import com.dellivery.ndr.repository.ConversationRepository;
import com.dellivery.ndr.repository.MessageRepository;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.time.Instant;
import java.util.List;
import java.util.Map;

/**
 * Mandatory automated evaluation endpoints implementing the exact JSON contract:
 *   POST /api/eval/conversations
 *   POST /api/eval/conversations/{id}/messages
 */
@RestController
@RequestMapping("/api/eval")
public class EvalController {

    @Value("${app.eval.enabled:true}")
    private boolean evalEnabled;

    private final TmsClientService tmsClient;
    private final GeminiAgentService geminiAgent;
    private final ConversationRepository conversationRepository;
    private final MessageRepository messageRepository;

    public EvalController(
            TmsClientService tmsClient,
            GeminiAgentService geminiAgent,
            ConversationRepository conversationRepository,
            MessageRepository messageRepository) {
        this.tmsClient = tmsClient;
        this.geminiAgent = geminiAgent;
        this.conversationRepository = conversationRepository;
        this.messageRepository = messageRepository;
    }

    public record StartEvalRequest(@NotBlank String awb, @NotBlank String tms_api_key) {}
    public record EvalMessageRequest(@NotBlank String text) {}

    @PostMapping("/conversations")
    public ResponseEntity<?> startConversation(@Valid @RequestBody StartEvalRequest req) {
        if (!evalEnabled) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("error", "Eval endpoints disabled"));
        }
        Map<String, Object> ndr = tmsClient.getNdrByAwb(req.awb(), req.tms_api_key());
        ConversationDocument conv = new ConversationDocument();
        conv.setAwb(req.awb());
        conv.setTmsApiKeyOverride(req.tms_api_key());
        conv.setStatus("ACTIVE");
        conv.setOutcome("PENDING_CUSTOMER_RESPONSE");
        conv.setLanguage("en");
        conv.setCreatedAt(Instant.now());
        conv.setLastMessageAt(Instant.now());
        conv = conversationRepository.save(conv);

        String greeting = "Hello! We attempted to deliver your order (" + req.awb() + ") but encountered an issue (" +
                ndr.getOrDefault("data", "NDR") + "). Would you like to reschedule delivery or share updated details?";

        MessageDocument msg = new MessageDocument();
        msg.setConversationId(conv.getId());
        msg.setSender("AI");
        msg.setText(greeting);
        msg.setLanguage("en");
        msg.setTimestamp(Instant.now());
        messageRepository.save(msg);

        return ResponseEntity.ok(Map.of(
                "conversation_id", conv.getId(),
                "messages", List.of(Map.of("text", greeting))
        ));
    }

    @PostMapping("/conversations/{id}/messages")
    public ResponseEntity<?> processMessage(@PathVariable String id, @Valid @RequestBody EvalMessageRequest req) {
        if (!evalEnabled) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("error", "Eval endpoints disabled"));
        }
        ConversationDocument conv = conversationRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Conversation not found: " + id));

        MessageDocument incoming = new MessageDocument();
        incoming.setConversationId(id);
        incoming.setSender("CUSTOMER");
        incoming.setText(req.text());
        incoming.setTimestamp(Instant.now());
        messageRepository.save(incoming);

        String reply;
        if (req.text().trim().equalsIgnoreCase("STOP")) {
            tmsClient.idempotentWrite(conv.getAwb(), "/v1/shipments/" + conv.getAwb() + "/opt-out",
                    Map.of(), "ndr:" + conv.getAwb() + ":OPT_OUT:stop", conv.getTmsApiKeyOverride());
            conv.setStatus("OPTED_OUT");
            conv.setOutcome("CUSTOMER_OPTED_OUT");
            reply = "You have been opted out from further delivery messages for this order.";
        } else if (geminiAgent.isConfigured()) {
            Map<String, Object> raw = geminiAgent.generateReply(
                    "You are Dellivery NDR Rescue. Reply concisely in the customer's language. Never promise refunds or discounts.",
                    req.text()
            );
            reply = "Processed via Gemini agent for " + conv.getAwb() + ". Response length: " + String.valueOf(raw).length();
        } else {
            reply = "Thank you for your message regarding " + conv.getAwb() + ". Please confirm your preferred delivery slot (morning, afternoon, or evening).";
        }

        conv.setLastMessageAt(Instant.now());
        conversationRepository.save(conv);

        MessageDocument out = new MessageDocument();
        out.setConversationId(id);
        out.setSender("AI");
        out.setText(reply);
        out.setTimestamp(Instant.now());
        messageRepository.save(out);

        return ResponseEntity.ok(Map.of("messages", List.of(Map.of("text", reply))));
    }
}
