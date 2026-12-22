const { db } = require('./database.js');

const SHIFT_TYPES = new Set(['DAY', 'NIGHT', 'OTHER', 'OFF', 'LEAVE']);
const WORK_TYPES = new Set(['DAY', 'NIGHT', 'OTHER']);
const DATE_PATTERN = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

// Add the new table after the existing database schema and migrations are ready.
async function initWorkSchedules() {
  await db.transaction(async tx => {
    if (db.isPg) await tx.prepare('SELECT pg_advisory_xact_lock(?)').get(93152841);
    await tx.exec(`
      CREATE TABLE IF NOT EXISTS work_schedules (
        company_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        work_date TEXT NOT NULL,
        shift_type TEXT NOT NULL CHECK (shift_type IN ('DAY', 'NIGHT', 'OTHER', 'OFF', 'LEAVE')),
        start_time TEXT,
        end_time TEXT,
        location TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL,
        PRIMARY KEY (company_id, user_id, work_date),
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id)
      );
    `);
    await tx.exec('CREATE INDEX IF NOT EXISTS idx_work_schedules_company_date ON work_schedules(company_id, work_date)');
  });
}

function isValidDate(value) {
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function getMonthRange(month) {
  if (typeof month !== 'string' || !MONTH_PATTERN.test(month)) return null;
  const start = month + '-01';
  if (!isValidDate(start)) return null;
  const end = new Date(start + 'T00:00:00Z');
  end.setUTCMonth(end.getUTCMonth() + 1);
  if (end.getUTCFullYear() > 9999) return null;
  return { start, end: end.toISOString().slice(0, 10) };
}

function validateSchedule(body) {
  if (!body || typeof body.user_id !== 'string' || !body.user_id.trim()) {
    return { error: '근무자를 선택해 주세요.' };
  }
  if (!Array.isArray(body.dates) || body.dates.length < 1 || body.dates.length > 62 || !body.dates.every(isValidDate)) {
    return { error: '유효한 근무일을 1~62일 선택해 주세요.' };
  }
  if (!SHIFT_TYPES.has(body.shift_type)) return { error: '근무 유형을 선택해 주세요.' };

  const working = WORK_TYPES.has(body.shift_type);
  if (working && (!TIME_PATTERN.test(body.start_time || '') || !TIME_PATTERN.test(body.end_time || '') || body.start_time === body.end_time)) {
    return { error: '서로 다른 시작·종료 시간을 입력해 주세요. 야간 근무는 종료 시간이 다음 날에 해당할 수 있습니다.' };
  }
  const location = typeof body.location === 'string' ? body.location.trim() : '';
  const notes = typeof body.notes === 'string' ? body.notes.trim() : '';
  if (location.length > 100 || notes.length > 500) {
    return { error: '근무 배치는 100자, 메모는 500자 이내로 입력해 주세요.' };
  }
  return {
    userId: body.user_id.trim(),
    dates: [...new Set(body.dates)].sort(),
    shiftType: body.shift_type,
    startTime: working ? body.start_time : null,
    endTime: working ? body.end_time : null,
    location: working ? location : '',
    notes
  };
}

async function getWorkSchedules(companyId, range) {
  const users = await db.prepare(`
    SELECT u.id, u.name, u.role, u.is_active,
           COALESCE(u.work_status, 'WORKING') AS work_status,
           COALESCE(p.name, u.position_name, '') AS position_name,
           COALESCE(r.name, '') AS role_name
    FROM users u
    LEFT JOIN custom_roles r ON r.id = u.custom_role_id AND r.company_id = u.company_id
    LEFT JOIN job_positions p ON p.id = u.position_id AND p.company_id = u.company_id
    WHERE u.company_id = ?
      AND (COALESCE(u.is_active, 1) = 1 OR EXISTS (
        SELECT 1 FROM work_schedules s
        WHERE s.company_id = u.company_id AND s.user_id = u.id
          AND s.work_date >= ? AND s.work_date < ?
      ))
    ORDER BY CASE WHEN u.role = 'WORKER' THEN 0 ELSE 1 END, COALESCE(r.name, ''), u.name, u.id
  `).all(companyId, range.start, range.end);
  const schedules = await db.prepare(`
    SELECT user_id, work_date, shift_type, start_time, end_time, location, notes, updated_at
    FROM work_schedules
    WHERE company_id = ? AND work_date >= ? AND work_date < ?
    ORDER BY work_date, user_id
  `).all(companyId, range.start, range.end);
  return { users, schedules };
}

async function saveWorkSchedules(companyId, schedule) {
  const user = await db.prepare(
    'SELECT id, is_active FROM users WHERE id = ? AND company_id = ?'
  ).get(schedule.userId, companyId);
  if (!user) return { status: 404, error: '해당 회사의 근무자를 찾을 수 없습니다.' };
  if (user.is_active === 0) return { status: 409, error: '비활성 계정에는 신규 근무표를 배정할 수 없습니다.' };

  // 한 번의 INSERT ... ON CONFLICT로 날짜 범위를 원자적으로 저장한다.
  const rows = schedule.dates.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ');
  const now = new Date().toISOString();
  const values = schedule.dates.flatMap(date => [
    companyId, schedule.userId, date, schedule.shiftType, schedule.startTime,
    schedule.endTime, schedule.location, schedule.notes, now
  ]);
  await db.prepare(`
    INSERT INTO work_schedules (company_id, user_id, work_date, shift_type, start_time, end_time, location, notes, updated_at)
    VALUES ${rows}
    ON CONFLICT (company_id, user_id, work_date) DO UPDATE SET
      shift_type = excluded.shift_type, start_time = excluded.start_time,
      end_time = excluded.end_time, location = excluded.location,
      notes = excluded.notes, updated_at = excluded.updated_at
  `).run(...values);
  return { status: 200, count: schedule.dates.length };
}

async function deleteWorkSchedule(companyId, userId, workDate) {
  const result = await db.prepare(
    'DELETE FROM work_schedules WHERE company_id = ? AND user_id = ? AND work_date = ?'
  ).run(companyId, userId, workDate);
  return result.changes > 0;
}

module.exports = { initWorkSchedules, isValidDate, getMonthRange, validateSchedule, getWorkSchedules, saveWorkSchedules, deleteWorkSchedule };
