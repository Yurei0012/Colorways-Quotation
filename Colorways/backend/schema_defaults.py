DEFAULT_DATABASE_SCHEMA = """CREATE TABLE IF NOT EXISTS users (
  id CHAR(36) NOT NULL PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(254) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('admin', 'employee') NOT NULL,
  access JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_users_email (email)
) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS quotations (
  id VARCHAR(64) NOT NULL PRIMARY KEY,
  quotation_no VARCHAR(32) NOT NULL,
  created_by_user_id CHAR(36) NOT NULL,
  company VARCHAR(120) NOT NULL,
  status ENUM('Not Ordered', 'Ordered', 'Sent', 'Pending') NOT NULL DEFAULT 'Not Ordered',
  total DECIMAL(14, 2) NOT NULL DEFAULT 0,
  saved_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  data JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_quotations_number (quotation_no),
  KEY ix_quotations_saved_at (saved_at),
  KEY ix_quotations_creator (created_by_user_id)
) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS inventory_items (
  id VARCHAR(64) NOT NULL PRIMARY KEY,
  sku VARCHAR(120) NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  data JSON NOT NULL,
  UNIQUE KEY uq_inventory_items_sku (sku),
  KEY ix_inventory_items_order (sort_order)
) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS inventory_suppliers (
  id VARCHAR(64) NOT NULL PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  UNIQUE KEY uq_inventory_suppliers_name (name)
) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS clients (
  id VARCHAR(64) NOT NULL PRIMARY KEY,
  client_id VARCHAR(32) NOT NULL,
  name VARCHAR(120) NOT NULL,
  company VARCHAR(120) NOT NULL,
  address VARCHAR(255) NOT NULL DEFAULT '',
  mobile VARCHAR(40) NOT NULL DEFAULT '',
  designation VARCHAR(100) NOT NULL DEFAULT '',
  payment_terms VARCHAR(100) NOT NULL DEFAULT '',
  quotation_count INT NOT NULL DEFAULT 0,
  archived_at TIMESTAMP NULL DEFAULT NULL,
  UNIQUE KEY uq_clients_client_id (client_id),
  KEY ix_clients_name (name),
  KEY ix_clients_company (company),
  KEY ix_clients_archived_at (archived_at)
) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS client_purchased_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  client_id VARCHAR(64) NOT NULL,
  sort_order INT NOT NULL,
  item VARCHAR(255) NOT NULL DEFAULT '',
  quantity VARCHAR(120) NOT NULL DEFAULT '',
  KEY ix_client_purchased_items_parent (client_id, sort_order),
  CONSTRAINT fk_client_purchased_items_client
    FOREIGN KEY (client_id) REFERENCES clients (id) ON DELETE CASCADE
) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version VARCHAR(120) NOT NULL PRIMARY KEY,
  applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;
"""
