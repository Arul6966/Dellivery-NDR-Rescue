package com.dellivery.ndr.repository;

import com.dellivery.ndr.model.ShipmentDocument;
import org.springframework.data.mongodb.repository.MongoRepository;
import java.util.Optional;

public interface ShipmentRepository extends MongoRepository<ShipmentDocument, String> {
    Optional<ShipmentDocument> findByAwb(String awb);
    Optional<ShipmentDocument> findByNdrId(String ndrId);
}
