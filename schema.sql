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
  `role` VARCHAR(50) NOT NULL DEFAULT 'Admin',
  PRIMARY KEY (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 2. Create REMOTE_TRANSMITTER Table
CREATE TABLE IF NOT EXISTS `REMOTE_TRANSMITTER` (
  `device_id` VARCHAR(50) NOT NULL,
  `rolling_counter` INT UNSIGNED NOT NULL DEFAULT 0,
  `aes_secret_key` VARCHAR(64) NOT NULL,
  PRIMARY KEY (`device_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 3. Create SMART_GATE_RECEIVER Table
CREATE TABLE IF NOT EXISTS `SMART_GATE_RECEIVER` (
  `gate_id` VARCHAR(50) NOT NULL,
  `last_accepted_counter` INT UNSIGNED NOT NULL DEFAULT 0,
  `hmac_secret_key` VARCHAR(64) NOT NULL,
  `gate_status` VARCHAR(20) NOT NULL DEFAULT 'LOCKED',
  PRIMARY KEY (`gate_id`)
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

-- =====================================================================
-- SEED DATA - INITIAL VALUES FOR SYSTEM BOOTSTRAP
-- =====================================================================

-- Insert Default Admin User
INSERT INTO `USER` (`user_id`, `user_name`, `role`) 
VALUES ('USR-001', 'Admin Operator', 'Admin')
ON DUPLICATE KEY UPDATE `user_name` = VALUES(`user_name`);

-- Insert Default Remote Key Fob Transmitter (AES Secret Key)
INSERT INTO `REMOTE_TRANSMITTER` (`device_id`, `rolling_counter`, `aes_secret_key`)
ON DUPLICATE KEY UPDATE `rolling_counter` = VALUES(`rolling_counter`);

-- Insert Smart Gate Receiver Configuration
INSERT INTO `SMART_GATE_RECEIVER` (`gate_id`, `last_accepted_counter`, `hmac_secret_key`, `gate_status`)
ON DUPLICATE KEY UPDATE `last_accepted_counter` = VALUES(`last_accepted_counter`);


