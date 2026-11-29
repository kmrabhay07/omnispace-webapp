package com.omnispace.repository;
import com.omnispace.model.User;
import java.util.Locale;
import java.util.Optional;
import org.springframework.data.mongodb.repository.MongoRepository;
public interface UserRepository extends MongoRepository<User, String> {
    Optional<User> findByEmail(String email);
    boolean existsByEmail(String email);

    default Optional<User> findByEmailIgnoreCase(String email) {
        return email == null ? Optional.empty() : findByEmail(email.trim().toLowerCase(Locale.ROOT));
    }

    default boolean existsByEmailIgnoreCase(String email) {
        return email != null && existsByEmail(email.trim().toLowerCase(Locale.ROOT));
    }
}
