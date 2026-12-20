-- Enable pgvector extension when running on pgvector-enabled PostgreSQL containers
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
