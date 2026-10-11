FROM maven:3.9.11-eclipse-temurin-25 AS build
WORKDIR /app
COPY pom.xml .
COPY src ./src
RUN mvn -B -DskipTests package
FROM eclipse-temurin:25-jre
RUN apt-get update && apt-get install -y --no-install-recommends curl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
# Only the vault storage tree is writable by the unprivileged runtime user; the
# application jar stays root-owned and read-only. Compose mounts a named volume
# here, which Docker initialises with this ownership on first use.
RUN mkdir -p /app/data/storage \
 && chown -R 10001:10001 /app/data \
 && chmod 0750 /app/data /app/data/storage
COPY --from=build /app/target/*.jar app.jar
ENV SHL_STORAGE_ROOT=/app/data/storage
USER 10001
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "/app/app.jar"]
