-- =====================================================================
-- Anti Replay Attack Smart Door Lock - Database Schema
-- File: schema.sql
-- Target Database: MySQL
-- Description: SQL DDL Schema commands for user, transmitter, receiver, 
--              incident logs, and executed SQL audit history.
-- =====================================================================

-- 1. Create USER Table
CREATE TABLE IF NOT EXISTS `USER` (
  `user_id` VARCHAR(50) NOT NULL,
  `user_name` VARCHAR(100) NOT NULL,
  `username` VARCHAR(50) NOT NULL,
  `password` VARCHAR(255) NOT NULL,
  `role` VARCHAR(50) NOT NULL DEFAULT 'Admin',
  PRIMARY KEY (`user_id`),
  UNIQUE KEY `idx_user_username` (`username`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Seed Default User Account (Door Owner) with hashed password ('owner123' -> SHA-256)
INSERT INTO `USER` (`user_id`, `user_name`, `username`, `password`, `role`) VALUES
('USR-001', 'Smart Lock Owner', 'owner', '3d4f13459c5d0e23806f4776104c995f56641e494d13b4e60f0c058729583b27', 'Door Owner')
ON DUPLICATE KEY UPDATE `user_name` = VALUES(`user_name`), `password` = VALUES(`password`), `role` = VALUES(`role`);

-- 2. Create LIVE_TELEMETRY Table
-- Stores the latest hardware-reported packet and can also be used as a packet history table.
CREATE TABLE IF NOT EXISTS `LIVE_TELEMETRY` (
  `telemetry_id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `timestamp` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `received_counter` INT UNSIGNED NOT NULL,
  `access_status` VARCHAR(20) NOT NULL,
  `raw_buffer` VARCHAR(120) DEFAULT NULL,
  `aes_block` VARCHAR(40) DEFAULT NULL,
  `hmac_tag` VARCHAR(70) DEFAULT NULL,
  `mode` VARCHAR(20) DEFAULT NULL,
  `reason` VARCHAR(100) DEFAULT NULL,
  `uptime_ms` BIGINT UNSIGNED DEFAULT NULL,
  PRIMARY KEY (`telemetry_id`),
  KEY `idx_live_telemetry_timestamp` (`timestamp`),
  KEY `idx_live_telemetry_counter` (`received_counter`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 3. Create MONITOR_STATE Table
-- Stores lock status and last accepted counter without any secret material.
CREATE TABLE IF NOT EXISTS `MONITOR_STATE` (
  `state_id` VARCHAR(50) NOT NULL,
  `gate_status` VARCHAR(20) NOT NULL DEFAULT 'LOCKED',
  `last_accepted_counter` INT UNSIGNED NOT NULL DEFAULT 0,
  `system_mode` VARCHAR(20) NOT NULL DEFAULT 'ROLLING',
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`state_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 4. Create INCIDENT_LOG Table
CREATE TABLE IF NOT EXISTS `INCIDENT_LOG` (
  `log_id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `timestamp` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `received_counter` INT UNSIGNED NOT NULL,
  `access_status` VARCHAR(20) NOT NULL,
  PRIMARY KEY (`log_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 5. Create EXECUTED_QUERY Table
CREATE TABLE IF NOT EXISTS `EXECUTED_QUERY` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `timestamp` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `sql_query` TEXT NOT NULL,
  `params` TEXT NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;



