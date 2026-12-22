-- Fielder PostgreSQL schema (SQLite application schema, without seed data).
-- Maintain with application schema changes. Existing tables are preserved on startup.

CREATE TABLE IF NOT EXISTS companies (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      subdomain TEXT UNIQUE,
      logo_url TEXT,
      plan TEXT DEFAULT 'FREE',
      status TEXT DEFAULT 'ACTIVE',
      monthly_ticket_limit INTEGER DEFAULT 100,
      monthly_used_count INTEGER DEFAULT 0,
      storage_limit_mb INTEGER DEFAULT 500,
      storage_used_mb INTEGER DEFAULT 15,
      enabled_features TEXT DEFAULT '{"checklists":true,"realtime_sse":true,"public_qr":true,"outsource":true}',
      admin_name TEXT,
      admin_email TEXT,
      admin_phone TEXT,
      buildings TEXT DEFAULT '["본관"]',
      floors TEXT DEFAULT '["1F"]',
      buildings_config TEXT,
      created_at TEXT DEFAULT to_char((CURRENT_TIMESTAMP AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      address TEXT,
      contact_phone TEXT,
      message_monthly_limit INTEGER DEFAULT 50,
      message_extra_credit INTEGER DEFAULT 0,
      message_enabled INTEGER DEFAULT 1,
      deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS custom_roles (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      is_system INTEGER DEFAULT 0,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS locations (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL,
      floor TEXT NOT NULL, -- 'B2', 'B1', '1F', '2F', '3F', '4F', '5F', '6F', '7F'
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      category TEXT DEFAULT 'MAIN_TOWER',
      description TEXT,
      created_at TEXT DEFAULT to_char((CURRENT_TIMESTAMP AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      building TEXT DEFAULT '본관',
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL,
      role TEXT NOT NULL,
      name TEXT NOT NULL,
      phone TEXT,
      custom_role_id TEXT,
      created_at TEXT DEFAULT to_char((CURRENT_TIMESTAMP AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      email TEXT,
      password TEXT,
      is_active INTEGER DEFAULT 1,
      must_change_password INTEGER DEFAULT 0,
      last_login_at TEXT,
      invite_token TEXT,
      invite_expires_at TEXT,
      work_status TEXT DEFAULT 'WORKING',
      position_id TEXT,
      position_name TEXT,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
      FOREIGN KEY (custom_role_id) REFERENCES custom_roles(id)
);

CREATE TABLE IF NOT EXISTS tickets (
      id TEXT PRIMARY KEY,
      ticket_no TEXT UNIQUE NOT NULL,
      company_id TEXT NOT NULL,
      location_id TEXT NOT NULL,
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT,
      reporter_type TEXT DEFAULT 'PUBLIC_QR', -- 'PUBLIC_QR'(일반사용자 모바일 민원/건의), 'STAFF_APP'(현장직원 순찰)
      reporter_name TEXT,
      reporter_phone TEXT,
      status TEXT DEFAULT 'PENDING', -- 'PENDING'(접수대기), 'IN_PROGRESS'(진행중), 'WAITING_APPROVAL'(승인대기), 'COMPLETED'(마감완료)

      target_type TEXT,
      target_group_role_id TEXT,
      assignee_id TEXT,

      instruction_title TEXT,
      instruction_notes TEXT,
      instruction_photo_url TEXT,

      resolution_type TEXT, -- 'RESOLVED', 'UNRESOLVED'
      unresolved_reason TEXT,
      unresolved_photo_url TEXT,

      completion_notes TEXT,
      completion_photo_url TEXT,
      completed_by_name TEXT,

      admin_notes TEXT,
      claimed_by_name TEXT,

      created_at TEXT DEFAULT to_char((CURRENT_TIMESTAMP AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      assigned_at TEXT,
      started_at TEXT,
      completed_at TEXT,
      approved_at TEXT,
      photo_url TEXT,
      due_date TEXT,
      cancelled_at TEXT,
      cancelled_reason TEXT,
      cs_memo TEXT,
      cs_updated_at TEXT,
      cs_agent_name TEXT,

      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
      FOREIGN KEY (location_id) REFERENCES locations(id),
      FOREIGN KEY (target_group_role_id) REFERENCES custom_roles(id),
      FOREIGN KEY (assignee_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS blocked_users (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL,
      phone TEXT NOT NULL,
      reason TEXT,
      created_at TEXT DEFAULT to_char((CURRENT_TIMESTAMP AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS sms_otps (
      phone TEXT PRIMARY KEY,
      otp_code TEXT NOT NULL,
      expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS patrol_logs (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL,
      user_id TEXT,
      worker_name TEXT NOT NULL,
      building TEXT DEFAULT '본관',
      floor TEXT NOT NULL,
      location_name TEXT NOT NULL,
      check_items TEXT, -- JSON
      notes TEXT,
      photo_url TEXT,
      created_at TEXT DEFAULT to_char((CURRENT_TIMESTAMP AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL,
      company_id TEXT,
      expires_at TEXT NOT NULL,
      created_at TEXT DEFAULT to_char((CURRENT_TIMESTAMP AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);

CREATE TABLE IF NOT EXISTS company_applications (
      id TEXT PRIMARY KEY,
      company_name TEXT NOT NULL,
      requested_slug TEXT NOT NULL,
      admin_name TEXT NOT NULL,
      admin_email TEXT NOT NULL,
      admin_phone TEXT,
      password_hash TEXT NOT NULL,
      status TEXT DEFAULT 'PENDING_REVIEW', -- PENDING_REVIEW, APPROVED, REJECTED, CANCELLED
      reviewer_id TEXT,
      review_note TEXT,
      company_id TEXT,
      created_at TEXT DEFAULT to_char((CURRENT_TIMESTAMP AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      reviewed_at TEXT
);

CREATE TABLE IF NOT EXISTS message_logs (
      id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
      company_id TEXT NOT NULL,
      channel TEXT NOT NULL,
      purpose TEXT NOT NULL,
      recipient_phone TEXT NOT NULL,
      template_code TEXT,
      content_preview TEXT,
      provider TEXT NOT NULL DEFAULT 'mock',
      provider_msg_id TEXT,
      status TEXT NOT NULL DEFAULT 'SENT',
      fail_reason TEXT,
      cost_units INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS message_credit_logs (
      id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
      company_id TEXT NOT NULL,
      delta INTEGER NOT NULL,
      reason TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS qr_verify_tokens (
      token TEXT PRIMARY KEY,
      company_id TEXT NOT NULL,
      phone TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
      id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
      company_id TEXT,
      actor_id TEXT,
      actor_role TEXT,
      action TEXT NOT NULL,
      target_type TEXT,
      target_id TEXT,
      details TEXT,
      created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS inspection_templates (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL,
      title TEXT NOT NULL,
      target_role_id TEXT,
      target_role_name TEXT,
      building TEXT DEFAULT '전체',
      frequency TEXT DEFAULT 'DAILY',
      items TEXT NOT NULL,
      description TEXT,
      is_active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT to_char((CURRENT_TIMESTAMP AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS inspection_logs (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL,
      template_id TEXT,
      template_title TEXT NOT NULL,
      worker_id TEXT,
      worker_name TEXT NOT NULL,
      role_name TEXT,
      building TEXT NOT NULL,
      floor TEXT NOT NULL,
      location_name TEXT NOT NULL,
      results TEXT NOT NULL,
      status TEXT DEFAULT '양호',
      notes TEXT,
      photo_url TEXT,
      is_confirmed INTEGER DEFAULT 0,
      confirmed_at TEXT,
      confirmed_by TEXT,
      completed_at TEXT DEFAULT to_char((CURRENT_TIMESTAMP AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS notices (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      target_scope TEXT DEFAULT 'ALL',
      target_role_id TEXT,
      target_role_name TEXT DEFAULT '전체',
      is_pinned INTEGER DEFAULT 0,
      author_id TEXT,
      author_name TEXT,
      attachment_name TEXT,
      attachment_url TEXT,
      created_at TEXT DEFAULT to_char((CURRENT_TIMESTAMP AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      updated_at TEXT,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS notice_reads (
      notice_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      read_at TEXT DEFAULT to_char((CURRENT_TIMESTAMP AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      PRIMARY KEY (notice_id, user_id),
      FOREIGN KEY (notice_id) REFERENCES notices(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS job_positions (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL,
      name TEXT NOT NULL,
      sort_order INTEGER DEFAULT 0,
      created_at TEXT DEFAULT to_char((CURRENT_TIMESTAMP AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_company_email ON users(company_id, LOWER(email)) WHERE email IS NOT NULL AND email != '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_roles_company_name ON custom_roles(company_id, LOWER(TRIM(name)));

CREATE INDEX IF NOT EXISTS idx_message_logs_company_created ON message_logs(company_id, created_at);
