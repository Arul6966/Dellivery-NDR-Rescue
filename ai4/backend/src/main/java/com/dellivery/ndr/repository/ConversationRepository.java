package com.dellivery.ndr.repository;

import com.dellivery.ndr.model.ConversationDocument;
import org.springframework.data.mongodb.repository.MongoRepository;
import java.util.List;

public interface ConversationRepository extends MongoRepository<ConversationDocument, String> {
    List<ConversationDocument> findByAwb(String awb);
    List<ConversationDocument> findByRequiresHumanTrue();
}
