CREATE TABLE IF NOT EXISTS queue_state (
  id TINYINT UNSIGNED PRIMARY KEY,
  payload JSON NOT NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS queue_accounts (
  id CHAR(36) PRIMARY KEY,
  username VARCHAR(190) UNIQUE,
  email VARCHAR(190) UNIQUE,
  google_subject VARCHAR(255) UNIQUE,
  display_name VARCHAR(120) NOT NULL,
  password_hash VARCHAR(255),
  role VARCHAR(24) NOT NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS queue_sessions (
  token_hash CHAR(64) PRIMARY KEY,
  account_id CHAR(36) NOT NULL,
  role VARCHAR(24) NOT NULL,
  expires_at BIGINT NOT NULL,
  INDEX queue_sessions_account (account_id),
  INDEX queue_sessions_expiry (expires_at)
) ENGINE=InnoDB;

