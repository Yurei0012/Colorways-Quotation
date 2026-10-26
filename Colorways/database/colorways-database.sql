CREATE TABLE IF NOT EXISTS users (
  id CHAR(36) NOT NULL PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(254) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('admin', 'employee') NOT NULL,
  can_quotation BOOLEAN NOT NULL DEFAULT FALSE,
  can_inventory BOOLEAN NOT NULL DEFAULT FALSE,
  can_saved BOOLEAN NOT NULL DEFAULT FALSE,
  can_clients BOOLEAN NOT NULL DEFAULT FALSE,
  can_settings BOOLEAN NOT NULL DEFAULT FALSE,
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
  client_id VARCHAR(64) NOT NULL DEFAULT '',
  client_name VARCHAR(120) NOT NULL DEFAULT '',
  contact VARCHAR(255) NOT NULL DEFAULT '',
  address VARCHAR(255) NOT NULL DEFAULT '',
  mobile VARCHAR(40) NOT NULL DEFAULT '',
  designation VARCHAR(100) NOT NULL DEFAULT '',
  payment_terms VARCHAR(100) NOT NULL DEFAULT '',
  quotation_date VARCHAR(80) NOT NULL DEFAULT '',
  valid_until VARCHAR(80) NOT NULL DEFAULT '',
  saved_date VARCHAR(80) NOT NULL DEFAULT '',
  created_by VARCHAR(120) NOT NULL DEFAULT '',
  wholesale BOOLEAN NOT NULL DEFAULT FALSE,
  revision_request VARCHAR(500) NOT NULL DEFAULT '',
  status ENUM('Not Ordered', 'Ordered', 'Sent', 'Pending') NOT NULL DEFAULT 'Not Ordered',
  total DECIMAL(14, 2) NOT NULL DEFAULT 0,
  saved_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_quotations_number (quotation_no),
  KEY ix_quotations_saved_at (saved_at),
  KEY ix_quotations_creator (created_by_user_id)
) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS quotation_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  quotation_id VARCHAR(64) NOT NULL,
  sort_order INT NOT NULL,
  item_id VARCHAR(64) NOT NULL DEFAULT '',
  name VARCHAR(200) NOT NULL DEFAULT '',
  brand VARCHAR(200) NOT NULL DEFAULT '',
  uom VARCHAR(40) NOT NULL DEFAULT '',
  description VARCHAR(500) NOT NULL DEFAULT '',
  quantity DECIMAL(14, 3) NOT NULL DEFAULT 0,
  unit_price DECIMAL(14, 2) NOT NULL DEFAULT 0,
  amount DECIMAL(14, 2) NOT NULL DEFAULT 0,
  KEY ix_quotation_items_parent (quotation_id, sort_order),
  CONSTRAINT fk_quotation_items_quotation
    FOREIGN KEY (quotation_id) REFERENCES quotations (id) ON DELETE CASCADE
) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS inventory_items (
  id VARCHAR(64) NOT NULL PRIMARY KEY,
  sku VARCHAR(120) NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  name VARCHAR(200) NOT NULL,
  brand VARCHAR(200) NOT NULL DEFAULT '',
  category VARCHAR(200) NOT NULL DEFAULT '',
  supplier VARCHAR(200) NOT NULL DEFAULT '',
  stock INT NOT NULL DEFAULT 0,
  uom VARCHAR(40) NOT NULL DEFAULT '',
  supplier_price DECIMAL(14, 2) NOT NULL DEFAULT 0,
  retail_price DECIMAL(14, 2) NOT NULL DEFAULT 0,
  wholesale_price DECIMAL(14, 2) NOT NULL DEFAULT 0,
  special_price DECIMAL(14, 2) NOT NULL DEFAULT 0,
  retail_markup DECIMAL(8, 3) NOT NULL DEFAULT 0,
  wholesale_markup DECIMAL(8, 3) NOT NULL DEFAULT 0,
  special_markup DECIMAL(8, 3) NOT NULL DEFAULT 0,
  supplier_link VARCHAR(1000) NOT NULL DEFAULT '',
  threshold INT NOT NULL DEFAULT 0,
  notes TEXT NOT NULL,
  image LONGTEXT NOT NULL,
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
