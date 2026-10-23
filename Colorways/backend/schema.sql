-- Colorways · Inventory database (MySQL 5.7+ / 8.x, MariaDB 10.4+)
-- Run once:   mysql -u root -p < schema.sql
-- (XAMPP:     C:\xampp\mysql\bin\mysql -u root < schema.sql)

CREATE DATABASE IF NOT EXISTS colorways
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE colorways;

CREATE TABLE IF NOT EXISTS suppliers (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name       VARCHAR(60)  NOT NULL,
  created_at TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_suppliers_name (name)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS items (
  id               INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  position         INT UNSIGNED  NOT NULL DEFAULT 0,          -- order shown in the table
  name             VARCHAR(80)   NOT NULL,
  brand            VARCHAR(60)   NOT NULL DEFAULT '',
  sku              VARCHAR(30)   NOT NULL,
  category         VARCHAR(40)   NOT NULL DEFAULT 'Uncategorized',
  supplier_id      INT UNSIGNED  NULL,
  stock            INT UNSIGNED  NOT NULL DEFAULT 0,
  uom              VARCHAR(20)   NOT NULL DEFAULT 'pc',
  supplier_price   DECIMAL(12,2) NOT NULL DEFAULT 0,
  retail_markup    DECIMAL(8,2)  NOT NULL DEFAULT 10,
  wholesale_markup DECIMAL(8,2)  NOT NULL DEFAULT 5,
  special_markup   DECIMAL(8,2)  NOT NULL DEFAULT 2,
  retail_price     DECIMAL(12,2) NOT NULL DEFAULT 0,
  wholesale_price  DECIMAL(12,2) NOT NULL DEFAULT 0,
  special_price    DECIMAL(12,2) NOT NULL DEFAULT 0,
  supplier_link    VARCHAR(500)  NOT NULL DEFAULT '',
  threshold        INT UNSIGNED  NOT NULL DEFAULT 8,
  notes            VARCHAR(500)  NOT NULL DEFAULT '',
  image            MEDIUMTEXT    NULL,                         -- built-in path or uploaded data: URL
  created_at       TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_items_sku (sku),
  KEY ix_items_position (position),
  KEY ix_items_supplier (supplier_id),
  CONSTRAINT fk_items_supplier FOREIGN KEY (supplier_id) REFERENCES suppliers (id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- ---------- Sample data (only inserted while the tables are empty) ----------
INSERT INTO suppliers (name)
SELECT s.name FROM (
  SELECT 'Shopee' AS name UNION ALL SELECT 'Lazada' UNION ALL SELECT 'Local Supplier' UNION ALL SELECT 'NBS Wholesale'
) s WHERE NOT EXISTS (SELECT 1 FROM suppliers);

INSERT INTO items (position, name, brand, sku, category, supplier_id, stock, uom, supplier_price,
                   retail_markup, wholesale_markup, special_markup, retail_price, wholesale_price, special_price, threshold, image)
SELECT d.position, d.name, d.brand, d.sku, d.category, (SELECT id FROM suppliers WHERE name = d.supplier),
       d.stock, d.uom, d.sp, 10, 5, 2, ROUND(d.sp*1.10,2), ROUND(d.sp*1.05,2), ROUND(d.sp*1.02,2), 8, d.image
FROM (
  SELECT 1 position,'A4 Bondpaper 70gsm' name,'Double A' brand,'INV-001' sku,'Paper' category,'Shopee' supplier,24 stock,'ream' uom,180.00 sp,'../Images/inventory/bond-paper.svg' image
  UNION ALL SELECT 2,'G2 Gel Pen 0.7mm Black','Pilot','INV-002','Writing','Shopee',18,'box',72.00,'../Images/inventory/gel-pen.svg'
  UNION ALL SELECT 3,'Brother Label Tape TZe-231','Brother','INV-003','Labels & Tape','Lazada',0,'pc',389.00,'../Images/inventory/label-tape.svg'
  UNION ALL SELECT 4,'Mongol #2 Pencil (Box of 12)','Faber-Castell','INV-004','Writing','Local Supplier',5,'box',96.00,'../Images/inventory/pencils.svg'
  UNION ALL SELECT 5,'Epson 003 Ink Black 65ml','Epson','INV-005','Ink & Toner','Shopee',7,'pc',285.00,'../Images/inventory/ink-bottle.svg'
  UNION ALL SELECT 6,'Manila Folder Long (100s)','Best Buy','INV-006','Filing','NBS Wholesale',32,'pack',215.00,'../Images/inventory/folder.svg'
  UNION ALL SELECT 7,'Stapler No. 35','Max','INV-007','Office Supplies','Shopee',12,'pc',145.00,'../Images/inventory/stapler.svg'
  UNION ALL SELECT 8,'Packaging Tape 48mm','Scotch','INV-009','Labels & Tape','Lazada',40,'roll',38.50,'../Images/inventory/packaging-tape.svg'
) d WHERE NOT EXISTS (SELECT 1 FROM items);
