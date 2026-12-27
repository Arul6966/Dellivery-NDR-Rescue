package com.dellivery.ndr.repository;

import com.dellivery.ndr.model.MessageDocument;
import org.springframework.data.mongodb.repository.MongoRepository;
import java.util.List;

public interface MessageRepository extends MongoRepository<MessageDocument, String> {
    List<MessageDocument> findByConversationIdOrderByTimestampAsc(String conversationId);
}
