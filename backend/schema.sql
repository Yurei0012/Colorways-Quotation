-- Generated from backend/db.py (the server creates all of this by itself on first start)
CREATE DATABASE IF NOT EXISTS colorways CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE colorways;

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  role VARCHAR(20) NOT NULL,
  account VARCHAR(190) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL DEFAULT '',
  email VARCHAR(190) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  password_enc TEXT NULL,
  must_change TINYINT NOT NULL DEFAULT 0,
  last_seen DATETIME NULL,
  session_version INT NOT NULL DEFAULT 0,
  access_quotation TINYINT NOT NULL DEFAULT 0,
  access_inventory TINYINT NOT NULL DEFAULT 0,
  access_saved TINYINT NOT NULL DEFAULT 0,
  access_clients TINYINT NOT NULL DEFAULT 0,
  access_settings TINYINT NOT NULL DEFAULT 0,
  access_database_backup TINYINT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS suppliers (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL UNIQUE,
  created_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS inventory_categories (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  name_key VARCHAR(160) NOT NULL UNIQUE,
  created_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS inventory_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(160) NOT NULL,
  brand VARCHAR(120) NOT NULL DEFAULT '',
  sku VARCHAR(60) NOT NULL,
  category VARCHAR(80) NOT NULL DEFAULT 'Uncategorized',
  supplier_id INT NULL,
  stock INT NOT NULL DEFAULT 0,
  uom VARCHAR(30) NOT NULL DEFAULT 'pc',
  supplier_price DECIMAL(12,2) NOT NULL DEFAULT 0,
  retail_markup DECIMAL(8,2) NOT NULL DEFAULT 10,
  wholesale_markup DECIMAL(8,2) NOT NULL DEFAULT 5,
  special_markup DECIMAL(8,2) NOT NULL DEFAULT 2,
  retail_price DECIMAL(12,2) NOT NULL DEFAULT 0,
  wholesale_price DECIMAL(12,2) NOT NULL DEFAULT 0,
  special_price DECIMAL(12,2) NOT NULL DEFAULT 0,
  supplier_link VARCHAR(500) NOT NULL DEFAULT '',
  threshold INT NOT NULL DEFAULT 8,
  stock_alert_state VARCHAR(8) NOT NULL DEFAULT 'normal',
  notes TEXT NULL,
  image LONGTEXT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  version INT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  FOREIGN KEY (supplier_id) REFERENCES suppliers(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS clients (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  company VARCHAR(160) NOT NULL,
  company_code VARCHAR(20) NOT NULL DEFAULT '',
  tin_number VARCHAR(40) NOT NULL DEFAULT '',
  address TEXT NOT NULL,
  mobile VARCHAR(40) NOT NULL DEFAULT '',
  landline VARCHAR(40) NOT NULL DEFAULT '',
  designation VARCHAR(100) NOT NULL DEFAULT '',
  industry VARCHAR(100) NOT NULL DEFAULT '',
  payment_terms VARCHAR(100) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS quotations (
  id INT AUTO_INCREMENT PRIMARY KEY,
  quotation_no VARCHAR(20) NOT NULL UNIQUE,
  client_id INT NULL,
  client VARCHAR(160) NOT NULL DEFAULT '',
  company VARCHAR(160) NOT NULL DEFAULT '',
  contact VARCHAR(255) NOT NULL DEFAULT '',
  address TEXT NULL,
  mobile VARCHAR(40) NOT NULL DEFAULT '',
  designation VARCHAR(100) NOT NULL DEFAULT '',
  payment VARCHAR(100) NOT NULL DEFAULT '',
  wholesale TINYINT NOT NULL DEFAULT 0,
  total DECIMAL(14,2) NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'Pending',
  quote_date DATE NOT NULL,
  valid_until DATE NOT NULL,
  saved_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  created_by VARCHAR(160) NOT NULL DEFAULT '',
  created_by_id INT NULL,
  revision_request TEXT NULL,
  approval_status VARCHAR(20) NOT NULL DEFAULT 'none',
  approval_by VARCHAR(160) NOT NULL DEFAULT '',
  approval_at DATETIME NULL,
  approval_requested_by_id INT NULL,
  sent_to VARCHAR(190) NOT NULL DEFAULT '',
  sent_at DATETIME NULL,
  version INT NOT NULL DEFAULT 0,
  subtotal DECIMAL(14,2) NOT NULL DEFAULT 0,
  discount_total DECIMAL(14,2) NOT NULL DEFAULT 0,
  promotion_snapshot LONGTEXT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS quotation_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  quotation_id INT NOT NULL,
  line_no INT NOT NULL DEFAULT 0,
  item_id INT NULL,
  name VARCHAR(200) NOT NULL,
  brand VARCHAR(120) NOT NULL DEFAULT '',
  uom VARCHAR(30) NOT NULL DEFAULT '',
  description VARCHAR(255) NOT NULL DEFAULT '',
  qty INT NOT NULL DEFAULT 1,
  unit_price DECIMAL(12,2) NOT NULL DEFAULT 0,
  amount DECIMAL(14,2) NOT NULL DEFAULT 0,
  sku VARCHAR(60) NOT NULL DEFAULT '',
  FOREIGN KEY (quotation_id) REFERENCES quotations(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS item_code_sequences (
  category_key VARCHAR(160) NOT NULL PRIMARY KEY,
  code_prefix VARCHAR(20) NOT NULL,
  next_number INT NOT NULL DEFAULT 0,
  updated_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS item_code_registry (
  code VARCHAR(60) NOT NULL PRIMARY KEY,
  category_key VARCHAR(160) NOT NULL,
  assigned_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS promotions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  kind VARCHAR(20) NOT NULL,
  discount_type VARCHAR(20) NOT NULL,
  discount_value DECIMAL(12,2) NOT NULL DEFAULT 0,
  trigger_type VARCHAR(20) NOT NULL DEFAULT 'manual',
  trigger_value LONGTEXT NULL,
  start_date DATE NULL,
  end_date DATE NULL,
  active TINYINT NOT NULL DEFAULT 1,
  stackable TINYINT NOT NULL DEFAULT 0,
  is_template TINYINT NOT NULL DEFAULT 0,
  created_by_id INT NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS promotion_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  promotion_id INT NOT NULL,
  item_id INT NOT NULL,
  quantity INT NOT NULL DEFAULT 1,
  FOREIGN KEY (promotion_id) REFERENCES promotions(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS presets (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  items LONGTEXT NOT NULL,
  created_by VARCHAR(160) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS activity_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NULL,
  employee VARCHAR(160) NOT NULL,
  logged_at DATETIME NOT NULL,
  activity VARCHAR(120) NOT NULL,
  module VARCHAR(60) NOT NULL,
  category VARCHAR(40) NOT NULL DEFAULT 'Other',
  detail TEXT NULL,
  affected_type VARCHAR(30) NOT NULL DEFAULT '',
  affected_id VARCHAR(64) NOT NULL DEFAULT '',
  previous_values LONGTEXT NULL,
  updated_values LONGTEXT NULL,
  outcome VARCHAR(20) NOT NULL DEFAULT 'success',
  request_id VARCHAR(64) NOT NULL DEFAULT ''
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS idempotency_records (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  idempotency_key VARCHAR(128) NOT NULL,
  method VARCHAR(10) NOT NULL,
  path VARCHAR(255) NOT NULL,
  request_hash VARCHAR(64) NOT NULL,
  response_status INT NOT NULL DEFAULT 0,
  response_body LONGTEXT NULL,
  created_at DATETIME NOT NULL,
  UNIQUE (user_id, idempotency_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS notifications (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NULL,
  kind VARCHAR(40) NOT NULL,
  title VARCHAR(160) NOT NULL,
  message TEXT NULL,
  link VARCHAR(255) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL,
  read_at DATETIME NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS app_settings (
  setting_key VARCHAR(100) NOT NULL PRIMARY KEY,
  setting_value LONGTEXT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS profile_codes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  purpose VARCHAR(32) NOT NULL DEFAULT 'profile',
  code_hash VARCHAR(255) NOT NULL,
  expires_at DATETIME NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  used TINYINT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS trusted_devices (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  token_hash VARCHAR(64) NOT NULL UNIQUE,
  expires_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL,
  last_used_at DATETIME NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS password_resets (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  code_hash VARCHAR(255) NOT NULL,
  expires_at DATETIME NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  used TINYINT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS revoked_tokens (
  token_id VARCHAR(64) NOT NULL PRIMARY KEY,
  expires_at DATETIME NOT NULL,
  revoked_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS archive (
  id INT AUTO_INCREMENT PRIMARY KEY,
  entity_type VARCHAR(30) NOT NULL,
  entity_id INT NULL,
  title VARCHAR(255) NOT NULL DEFAULT '',
  subtitle VARCHAR(255) NOT NULL DEFAULT '',
  payload LONGTEXT NOT NULL,
  deleted_by_id INT NULL,
  deleted_by VARCHAR(160) NOT NULL DEFAULT '',
  deleted_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX idx_inventory_sku ON inventory_items (sku);
CREATE UNIQUE INDEX idx_inventory_sku_unique ON inventory_items (sku);
CREATE UNIQUE INDEX idx_item_code_prefix ON item_code_sequences (code_prefix);

CREATE INDEX idx_quotations_client ON quotations (client_id);

CREATE INDEX idx_qitems_quotation ON quotation_items (quotation_id);

CREATE INDEX idx_logs_at ON activity_logs (logged_at);

CREATE INDEX idx_archive_type ON archive (entity_type);

CREATE INDEX idx_notifications_user ON notifications (user_id, read_at);

CREATE INDEX idx_revoked_tokens_expiry ON revoked_tokens (expires_at);

CREATE INDEX idx_trusted_devices_user ON trusted_devices (user_id, expires_at);
