(function () {
  const SHIFT = {
    DAY: '주간', NIGHT: '야간', OTHER: '기타근무', OFF: '휴무', LEAVE: '연차'
  };
  const SHORT_SHIFT = { DAY: '주', NIGHT: '야', OTHER: '기', OFF: '휴', LEAVE: '연' };
  const WORK = new Set(['DAY', 'NIGHT', 'OTHER']);
  const ROLE = { ADMIN: '관리자', SITE_MANAGER: '현장 관리자', WORKER: '실무자', CS_AGENT: '민원 상담자' };
  const DAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'];
  const cache = new Map();
  const requests = new Map();
  const byId = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const today = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  const isActive = user => Number(user.is_active) !== 0;
  const canEdit = () => ['ADMIN', 'SITE_MANAGER', 'SUPER_ADMIN'].includes(window.currentConsoleRole);
  const shortRole = user => user.role_name || ROLE[user.role] || user.role;

  let rosterMonth = today().slice(0, 7);
  let calendarMonth = '';
  let calendarDay = '';
  let compact = true;
  let editorVersion = 0;
  let saving = false;

  function dateKey(month, day) {
    return `${month}-${String(day).padStart(2, '0')}`;
  }

  function daysInMonth(month) {
    const [year, number] = month.split('-').map(Number);
    return new Date(Date.UTC(year, number, 0)).getUTCDate();
  }

  function shiftMonth(month, delta) {
    const date = new Date(month + '-01T00:00:00Z');
    date.setUTCMonth(date.getUTCMonth() + delta);
    return date.toISOString().slice(0, 7);
  }

  function scheduleKey(userId, date) {
    return `${userId}|${date}`;
  }

  function formatTime(entry) {
    if (!WORK.has(entry.shift_type)) return '';
    const nextDay = entry.end_time < entry.start_time ? ' (익일)' : '';
    return `${entry.start_time}–${entry.end_time}${nextDay}`;
  }

  function indexData(data) {
    const byDate = new Map();
    const byUserDate = new Map();
    const usersById = new Map(data.users.map(user => [user.id, user]));
    data.schedules.forEach(entry => {
      byUserDate.set(scheduleKey(entry.user_id, entry.work_date), entry);
      if (!byDate.has(entry.work_date)) byDate.set(entry.work_date, []);
      byDate.get(entry.work_date).push(entry);
    });
    return { ...data, byDate, byUserDate, usersById };
  }

  async function getMonth(month, force = false) {
    if (force) {
      cache.delete(month);
      requests.delete(month);
    }
    if (cache.has(month)) return cache.get(month);
    if (requests.has(month)) return requests.get(month);
    const request = (async () => {
      const res = await fetch('/api/work-schedules?month=' + encodeURIComponent(month));
      const data = await res.json();
      if (!res.ok || !Array.isArray(data.users) || !Array.isArray(data.schedules)) {
        throw new Error(data.error || '근무표를 불러올 수 없습니다.');
      }
      const indexed = indexData(data);
      if (requests.get(month) === request) cache.set(month, indexed);
      return indexed;
    })();
    requests.set(month, request);
    try {
      return await request;
    } finally {
      if (requests.get(month) === request) requests.delete(month);
    }
  }

  function tell(message, error = false) {
    if (typeof showToastNotification === 'function') {
      showToastNotification(message, error ? 'ERROR' : undefined);
    } else {
      alert(message);
    }
  }

  function init() {
    const mount = byId('work-roster-panel');
    if (!mount || mount.dataset.ready) return;
    mount.dataset.ready = 'true';
    mount.innerHTML = `
      <section class="ws-panel" aria-labelledby="ws-title">
        <div class="ws-heading">
          <div>
            <h2 id="ws-title">월간 근무배치표</h2>
            <p>근무자별 근무시간과 배치 현황을 확인하세요.</p>
          </div>
          <div class="ws-actions">
            <button type="button" class="ws-button" id="ws-open-calendar">일정 달력</button>
            <button type="button" class="ws-button ws-primary" id="ws-add">+ 근무표 입력</button>
          </div>
        </div>
        <div id="ws-summary" class="ws-summary" aria-live="polite"></div>
        <div class="ws-toolbar">
          <div class="ws-month-controls">
            <button type="button" class="ws-button ws-icon-button" id="ws-prev" aria-label="이전 달">‹</button>
            <input type="month" id="ws-month" aria-label="근무표 조회 월">
            <button type="button" class="ws-button ws-icon-button" id="ws-next" aria-label="다음 달">›</button>
            <button type="button" class="ws-button" id="ws-today">이번 달</button>
          </div>
          <div class="ws-filters">
            <div class="ws-view-controls" role="group" aria-label="근무표 표시 방식">
              <button type="button" class="ws-button" id="ws-compact" aria-pressed="true">월 전체</button>
              <button type="button" class="ws-button" id="ws-detail" aria-pressed="false">시간 상세</button>
            </div>
            <label class="ws-sr-only" for="ws-group">직무 그룹</label>
            <select id="ws-group" data-native="true"><option value="">전체 사용자</option></select>
            <label class="ws-sr-only" for="ws-search">근무자 검색</label>
            <input id="ws-search" type="search" placeholder="근무자 검색">
          </div>
        </div>
        <div class="ws-legend" aria-label="근무 유형">
          ${Object.entries(SHIFT).map(([key, label]) => `<span class="ws-legend-item ws-${key.toLowerCase()}">${label}</span>`).join('')}
          <span class="ws-legend-item ws-unassigned">미배정</span>
        </div>
        <div class="ws-table-wrap" tabindex="0" aria-label="월간 근무표, 좌우 스크롤 가능">
          <table class="ws-table" id="ws-table"><caption class="ws-sr-only">근무자별 월간 근무배치표</caption></table>
        </div>
        <p id="ws-message" class="ws-message" role="status"></p>
      </section>
    `;
    byId('ws-add').hidden = !canEdit();
    byId('ws-prev').addEventListener('click', () => setMonth(shiftMonth(rosterMonth, -1)));
    byId('ws-next').addEventListener('click', () => setMonth(shiftMonth(rosterMonth, 1)));
    byId('ws-today').addEventListener('click', () => setMonth(today().slice(0, 7)));
    byId('ws-month').addEventListener('change', e => {
      if (e.target.value) setMonth(e.target.value);
    });
    byId('ws-group').addEventListener('change', renderRoster);
    byId('ws-search').addEventListener('input', renderRoster);
    byId('ws-compact').addEventListener('click', () => setCompact(true));
    byId('ws-detail').addEventListener('click', () => setCompact(false));
    byId('ws-add').addEventListener('click', () => openEditor('', defaultRosterDate()));
    byId('ws-open-calendar').addEventListener('click', () => {
      if (typeof showWorkScheduleCalendar === 'function') showWorkScheduleCalendar(defaultRosterDate());
    });
    byId('ws-table').addEventListener('click', e => {
      const button = e.target.closest('[data-ws-user][data-ws-date]');
      if (!button) return;
      if (canEdit()) openEditor(button.dataset.wsUser, button.dataset.wsDate);
      else showEntry(button.dataset.wsUser, button.dataset.wsDate);
    });
    createEditor();
    setMonth(rosterMonth);
  }

  function defaultRosterDate() {
    return today().startsWith(rosterMonth) ? today() : rosterMonth + '-01';
  }

  function setMonth(month) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return;
    rosterMonth = month;
    byId('ws-month').value = month;
    loadRoster();
  }

  function setCompact(value) {
    compact = value;
    byId('ws-compact').setAttribute('aria-pressed', String(value));
    byId('ws-detail').setAttribute('aria-pressed', String(!value));
    renderRoster();
  }

  async function loadRoster(force = false) {
    if (!byId('ws-table')) return;
    const month = rosterMonth;
    if (!cache.has(month) || force) byId('ws-message').textContent = '근무표를 불러오는 중입니다.';
    try {
      await getMonth(month, force);
      if (month === rosterMonth) renderRoster();
    } catch (error) {
      if (month === rosterMonth) {
        byId('ws-summary').innerHTML = '';
        byId('ws-table').innerHTML = '';
        byId('ws-message').textContent = error.message;
      }
    }
  }

  function renderRoster() {
    const data = cache.get(rosterMonth);
    if (!data || !byId('ws-table')) return;
    const groupSelect = byId('ws-group');
    const selectedGroup = groupSelect.value;
    const groups = [...new Set(data.users.map(shortRole))].sort((a, b) => a.localeCompare(b, 'ko'));
    groupSelect.innerHTML = '<option value="workers">현장 실무자 전체</option><option value="">전체 사용자</option>' +
      groups.map(group => `<option value="group:${esc(group)}">${esc(group)}</option>`).join('');
    const hasWorkers = data.users.some(user => user.role === 'WORKER');
    const availableGroups = ['', 'workers', ...groups.map(group => 'group:' + group)];
    groupSelect.value = groupSelect.dataset.ready && availableGroups.includes(selectedGroup)
      ? selectedGroup : (hasWorkers ? 'workers' : '');
    groupSelect.dataset.ready = 'true';

    const keyword = byId('ws-search').value.trim().toLowerCase();
    const users = data.users.filter(user =>
      (!groupSelect.value || (groupSelect.value === 'workers'
        ? user.role === 'WORKER' : 'group:' + shortRole(user) === groupSelect.value)) &&
      (!keyword || `${user.name} ${user.position_name} ${shortRole(user)}`.toLowerCase().includes(keyword)));

    const activeUsers = users.filter(isActive);
    const day = defaultRosterDate();
    const dayEntries = activeUsers.map(user => data.byUserDate.get(scheduleKey(user.id, day)));
    const working = dayEntries.filter(entry => entry && WORK.has(entry.shift_type)).length;
    const rest = dayEntries.filter(entry => entry && !WORK.has(entry.shift_type)).length;
    const dateLabel = day === today() ? '오늘' : `${Number(day.slice(5, 7))}월 ${Number(day.slice(8))}일`;
    const userIds = new Set(users.map(user => user.id));
    const scheduledDays = data.schedules.filter(entry =>
      userIds.has(entry.user_id) && WORK.has(entry.shift_type)).length;
    const summary = [
      [`${dateLabel} 근무 배정`, working + '명'],
      [`${dateLabel} 휴무·연차`, rest + '명'],
      [`${dateLabel} 미배정`, activeUsers.length - working - rest + '명'],
      ['월간 근무 배정', scheduledDays + '인일']
    ];
    byId('ws-summary').innerHTML = summary.map(([label, value]) =>
      `<div class="ws-summary-card"><span>${label}</span><strong>${value}</strong></div>`).join('');

    const dates = Array.from({ length: daysInMonth(rosterMonth) }, (_, index) => dateKey(rosterMonth, index + 1));
    const head = dates.map(date => {
      const weekday = new Date(date + 'T00:00:00Z').getUTCDay();
      return `<th scope="col" class="${weekday === 0 || weekday === 6 ? 'ws-weekend' : ''} ${date === today() ? 'ws-is-today' : ''}"><strong>${Number(date.slice(8))}</strong><span>${DAY_NAMES[weekday]}</span></th>`;
    }).join('');
    const rows = users.map(user => {
      const cells = dates.map(date => {
        const entry = data.byUserDate.get(scheduleKey(user.id, date));
        const label = entry ? SHIFT[entry.shift_type] : '미배정';
        const time = entry ? formatTime(entry) : '';
        const detail = [user.name, date, label, time, entry?.location, entry?.notes].filter(Boolean).join(' · ');
        return `<td class="${date === today() ? 'ws-is-today' : ''}">
          <button type="button" class="ws-cell ${entry ? 'ws-' + entry.shift_type.toLowerCase() : 'ws-unassigned'}"
            data-ws-user="${esc(user.id)}" data-ws-date="${date}" title="${esc(detail)}" aria-label="${esc(detail)}">
            <span>${entry ? (compact ? SHORT_SHIFT[entry.shift_type] : label) : '–'}</span>
            ${time ? `<small>${esc(time.replace(' (익일)', '+1'))}</small>` : ''}
          </button></td>`;
      }).join('');
      const live = user.role === 'WORKER' && isActive(user)
        ? ({ WORKING: '근무중', REST: '휴게', OFF: '퇴근' }[user.work_status] || '') : '';
      return `<tr><th scope="row" class="ws-person"><strong>${esc(user.name)}${!isActive(user) ? ' (비활성)' : ''}</strong><small>${esc(shortRole(user))}${user.position_name ? ' · ' + esc(user.position_name) : ''}</small>${live ? `<small class="ws-live-status">앱 상태: ${live}</small>` : ''}</th>${cells}</tr>`;
    }).join('');

    byId('ws-table').classList.toggle('ws-compact', compact);
    byId('ws-table').innerHTML = `<caption class="ws-sr-only">${rosterMonth} 근무자별 월간 근무표</caption>
      <thead><tr><th scope="col" class="ws-person">근무자 / 직무</th>${head}</tr></thead>
      <tbody>${rows}</tbody>`;
    byId('ws-message').textContent = users.length
      ? `총 ${users.length}명 · ${canEdit() ? '날짜 칸을 눌러 근무 배치를 입력하거나 수정하세요.' : '날짜 칸을 눌러 근무 배치를 확인하세요.'}`
      : '조회 조건에 해당하는 근무자가 없습니다. 사용자관리에서 등록해 주세요.';
  }

  function showEntry(userId, date) {
    const data = cache.get(date.slice(0, 7));
    const entry = data?.byUserDate.get(scheduleKey(userId, date));
    const user = data?.usersById.get(userId);
    if (!entry) return tell(`${user?.name || '근무자'} · ${date} · 미배정`);
    tell([user?.name, date, SHIFT[entry.shift_type], formatTime(entry), entry.location, entry.notes].filter(Boolean).join(' · '));
  }

  function calendarBadge(date) {
    const entries = cache.get(date.slice(0, 7))?.byDate.get(date) || [];
    if (!entries.length) return '';
    const on = entries.filter(entry => WORK.has(entry.shift_type)).length;
    const off = entries.length - on;
    return `<span class="ws-calendar-badge" title="근무 ${on}명, 휴무·연차 ${off}명">근무 ${on}${off ? ' · 휴무 ' + off : ''}</span>`;
  }

  function renderCalendarDay() {
    const mount = byId('work-calendar-day');
    if (!mount || !calendarDay) return;
    const data = cache.get(calendarMonth);
    const entries = data?.byDate.get(calendarDay) || [];
    const rows = entries.map(entry => {
      const user = data.usersById.get(entry.user_id);
      return `<button type="button" class="ws-calendar-row" data-ws-user="${esc(entry.user_id)}" data-ws-date="${calendarDay}">
        <span><strong>${esc(user?.name || '근무자')}</strong><small>${esc(formatTime(entry) || '–')}${entry.location ? ' · ' + esc(entry.location) : ''}</small></span>
        <span class="ws-legend-item ws-${entry.shift_type.toLowerCase()}">${SHIFT[entry.shift_type]}</span>
      </button>`;
    }).join('');
    mount.innerHTML = `<section class="ws-panel ws-calendar-panel">
      <div class="ws-heading"><div><h3>근무배치</h3><p>${calendarDay} · ${entries.length}명</p></div>
        ${canEdit() ? '<button type="button" class="ws-button ws-primary" data-ws-add-date>+ 근무표 입력</button>' : ''}
      </div>
      <div class="ws-calendar-list">${data ? (rows || '<p class="ws-message">등록된 근무배치가 없습니다.</p>') : '<p class="ws-message">근무표를 불러오는 중입니다.</p>'}</div>
    </section>`;
    mount.onclick = e => {
      const add = e.target.closest('[data-ws-add-date]');
      if (add && canEdit()) return openEditor('', calendarDay);
      const row = e.target.closest('[data-ws-user][data-ws-date]');
      if (row) {
        if (canEdit()) openEditor(row.dataset.wsUser, row.dataset.wsDate);
        else showEntry(row.dataset.wsUser, row.dataset.wsDate);
      }
    };
  }

  async function renderCalendar(month, date, force = false) {
    const previousMonth = calendarMonth;
    calendarMonth = month;
    calendarDay = date.startsWith(month) ? date : month + '-01';
    if (cache.has(month) && !force) {
      renderCalendarDay();
      return;
    }
    if (previousMonth !== month || !byId('work-calendar-day')?.innerHTML) renderCalendarDay();
    try {
      await getMonth(month, force);
      if (calendarMonth !== month) return;
      renderCalendarDay();
      if (typeof refreshWorkScheduleCalendar === 'function') refreshWorkScheduleCalendar();
    } catch (error) {
      if (calendarMonth === month && byId('work-calendar-day')) {
        byId('work-calendar-day').innerHTML = `<p class="ws-message">${esc(error.message)}</p>`;
      }
    }
  }

  function createEditor() {
    if (byId('ws-dialog')) return;
    const dialog = document.createElement('dialog');
    dialog.id = 'ws-dialog';
    dialog.className = 'ws-dialog';
    dialog.setAttribute('aria-labelledby', 'ws-editor-title');
    dialog.innerHTML = `
      <form id="ws-form">
        <div class="ws-editor-heading">
          <div><h2 id="ws-editor-title">근무표 입력</h2><p>한 날짜 또는 기간을 선택해 동일한 근무를 배정합니다.</p></div>
          <button type="button" class="ws-button ws-icon-button" id="ws-close" aria-label="닫기">×</button>
        </div>
        <div class="ws-editor-fields">
          <label class="ws-field">근무자<select id="ws-editor-user" data-native="true" required></select></label>
          <div class="ws-field-grid">
            <label class="ws-field">시작일<input type="date" id="ws-start-date" required></label>
            <label class="ws-field">종료일<input type="date" id="ws-end-date" required></label>
          </div>
          <label class="ws-checkbox" id="ws-weekdays-label"><input type="checkbox" id="ws-weekdays"> 평일(월~금)만 적용</label>
          <label class="ws-field">근무 유형<select id="ws-shift" data-native="true" required>${Object.entries(SHIFT).map(([key, label]) => `<option value="${key}">${label}</option>`).join('')}</select></label>
          <div class="ws-field-grid" id="ws-time-fields">
            <label class="ws-field">근무 시작<input id="ws-start-time" type="time"></label>
            <label class="ws-field">근무 종료<input id="ws-end-time" type="time"></label>
          </div>
          <p class="ws-help" id="ws-time-note">종료 시간이 시작 시간보다 빠르면 익일 종료로 표시됩니다.</p>
          <label class="ws-field" id="ws-location-label">근무 배치·장소<input id="ws-location" maxlength="100" placeholder="예: 본관 1층 안내데스크"></label>
          <label class="ws-field">메모<textarea id="ws-notes" maxlength="500" rows="3" placeholder="교대 및 특이사항"></textarea></label>
          <p class="ws-help" id="ws-range-summary" aria-live="polite"></p>
          <p class="ws-editor-error" id="ws-editor-error" role="alert"></p>
        </div>
        <div class="ws-editor-footer">
          <button type="button" class="ws-button ws-delete" id="ws-delete" hidden>선택일 삭제</button>
          <div class="ws-actions">
            <button type="button" class="ws-button" id="ws-cancel">취소</button>
            <button type="submit" class="ws-button ws-primary" id="ws-save">근무표 저장</button>
          </div>
        </div>
      </form>`;
    document.body.appendChild(dialog);
    byId('ws-close').addEventListener('click', closeEditor);
    byId('ws-cancel').addEventListener('click', closeEditor);
    dialog.addEventListener('cancel', e => { if (saving) e.preventDefault(); });
    byId('ws-editor-user').addEventListener('change', loadEditorEntry);
    byId('ws-start-date').addEventListener('change', () => {
      const start = byId('ws-start-date').value;
      const end = byId('ws-end-date');
      if (!end.value || end.value < start || end.dataset.lastStart === end.value) end.value = start;
      end.min = start;
      end.dataset.lastStart = start;
      loadEditorEntry();
    });
    byId('ws-end-date').addEventListener('change', updateEditorSummary);
    byId('ws-weekdays').addEventListener('change', updateEditorSummary);
    byId('ws-shift').addEventListener('change', () => {
      const type = byId('ws-shift').value;
      if (type === 'NIGHT') {
        byId('ws-start-time').value = '22:00';
        byId('ws-end-time').value = '06:00';
      } else if (type === 'DAY') {
        byId('ws-start-time').value = '09:00';
        byId('ws-end-time').value = '18:00';
      }
      updateShiftFields();
    });
    byId('ws-form').addEventListener('submit', saveEditor);
    byId('ws-delete').addEventListener('click', deleteEditor);
  }

  async function openEditor(userId = '', date = today()) {
    if (!canEdit()) return;
    createEditor();
    const version = ++editorVersion;
    try {
      const data = await getMonth(date.slice(0, 7));
      if (version !== editorVersion) return;
      const available = data.users.filter(isActive);
      const existingUser = data.usersById.get(userId);
      if (existingUser && !isActive(existingUser)) available.push(existingUser);
      if (!available.length) return tell('먼저 사용자관리에서 근무자를 등록해 주세요.', true);
      const select = byId('ws-editor-user');
      select.innerHTML = '<option value="">근무자 선택</option>' + available.map(user =>
        `<option value="${esc(user.id)}">${esc(user.name)} · ${esc(shortRole(user))}${isActive(user) ? '' : ' (비활성)'}</option>`).join('');
      select.value = userId || '';
      byId('ws-start-date').value = date;
      byId('ws-end-date').min = date;
      byId('ws-end-date').value = date;
      byId('ws-end-date').dataset.lastStart = date;
      byId('ws-weekdays').checked = false;
      setEditorEntry(data.byUserDate.get(scheduleKey(userId, date)));
      if (!byId('ws-dialog').open) byId('ws-dialog').showModal();
    } catch (error) {
      tell(error.message, true);
    }
  }

  async function loadEditorEntry() {
    const date = byId('ws-start-date').value;
    const userId = byId('ws-editor-user').value;
    const version = ++editorVersion;
    setEditorEntry(null);
    if (!date || !userId) return;
    try {
      const data = await getMonth(date.slice(0, 7));
      if (version === editorVersion && byId('ws-dialog').open) {
        setEditorEntry(data.byUserDate.get(scheduleKey(userId, date)));
      }
    } catch (error) {
      byId('ws-editor-error').textContent = error.message;
    }
  }

  function setEditorEntry(entry) {
    byId('ws-shift').value = entry?.shift_type || 'DAY';
    byId('ws-start-time').value = entry?.start_time || '09:00';
    byId('ws-end-time').value = entry?.end_time || '18:00';
    byId('ws-location').value = entry?.location || '';
    byId('ws-notes').value = entry?.notes || '';
    byId('ws-editor-error').textContent = '';
    updateShiftFields();
    updateEditorSummary();
  }

  function updateShiftFields() {
    const working = WORK.has(byId('ws-shift').value);
    ['ws-time-fields', 'ws-time-note', 'ws-location-label'].forEach(id => byId(id).hidden = !working);
    ['ws-start-time', 'ws-end-time'].forEach(id => {
      byId(id).required = working;
      byId(id).disabled = !working;
    });
  }

  function selectedDates() {
    const startDate = byId('ws-start-date').value;
    const endDate = byId('ws-end-date').value;
    if (!startDate || !endDate || endDate < startDate) return [];
    const start = new Date(startDate + 'T00:00:00Z');
    const end = new Date(endDate + 'T00:00:00Z');
    const count = Math.round((end - start) / 86400000) + 1;
    if (!Number.isFinite(count) || count < 1 || count > 62) return [];
    const weekdaysOnly = byId('ws-weekdays').checked;
    return Array.from({ length: count }, (_, index) => new Date(start.getTime() + index * 86400000))
      .filter(date => !weekdaysOnly || (date.getUTCDay() > 0 && date.getUTCDay() < 6))
      .map(date => date.toISOString().slice(0, 10));
  }

  function updateEditorSummary() {
    const userId = byId('ws-editor-user').value;
    const start = byId('ws-start-date').value;
    const end = byId('ws-end-date').value;
    const entry = cache.get(start.slice(0, 7))?.byUserDate.get(scheduleKey(userId, start));
    byId('ws-delete').hidden = !entry || start !== end;
    byId('ws-weekdays-label').hidden = start === end;
    if (start === end) byId('ws-weekdays').checked = false;
    const dates = selectedDates();
    byId('ws-range-summary').textContent = dates.length
      ? `${dates.length}일에 적용됩니다. 이미 등록된 같은 날의 근무표는 새 배치로 갱신됩니다.`
      : '기간은 최대 62일이며, 적용할 날짜가 있어야 합니다.';
  }

  function closeEditor() {
    if (!saving) {
      editorVersion++;
      byId('ws-dialog').close();
    }
  }

  function setBusy(busy) {
    saving = busy;
    ['ws-save', 'ws-delete', 'ws-close', 'ws-cancel'].forEach(id => byId(id).disabled = busy);
    byId('ws-save').textContent = busy ? '저장 중…' : '근무표 저장';
    byId('ws-form').setAttribute('aria-busy', String(busy));
  }

  function invalidateDates(dates) {
    new Set(dates.map(date => date.slice(0, 7))).forEach(month => {
      cache.delete(month);
      requests.delete(month);
    });
  }

  async function refresh() {
    cache.clear();
    requests.clear();
    await Promise.all([
      loadRoster(),
      calendarMonth ? renderCalendar(calendarMonth, calendarDay) : Promise.resolve()
    ]);
  }

  async function saveEditor(e) {
    e.preventDefault();
    if (saving) return;
    const dates = selectedDates();
    const data = {
      user_id: byId('ws-editor-user').value,
      dates,
      shift_type: byId('ws-shift').value,
      start_time: byId('ws-start-time').value,
      end_time: byId('ws-end-time').value,
      location: byId('ws-location').value,
      notes: byId('ws-notes').value
    };
    if (!data.user_id || !dates.length) {
      byId('ws-editor-error').textContent = '근무자와 유효한 날짜를 선택해 주세요.';
      return;
    }
    setBusy(true);
    byId('ws-editor-error').textContent = '';
    try {
      const res = await fetch('/api/work-schedules', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || '근무표 저장에 실패했습니다.');
      setBusy(false);
      closeEditor();
      invalidateDates(dates);
      tell(`${result.count}일의 근무표가 저장되었습니다.`);
      await Promise.all([loadRoster(), calendarMonth ? renderCalendar(calendarMonth, calendarDay) : Promise.resolve()]);
    } catch (error) {
      byId('ws-editor-error').textContent = error.message;
    } finally {
      setBusy(false);
    }
  }

  async function deleteEditor() {
    if (saving || !confirm('선택한 날짜의 근무 배치를 삭제할까요?')) return;
    const userId = byId('ws-editor-user').value;
    const date = byId('ws-start-date').value;
    setBusy(true);
    try {
      const query = new URLSearchParams({ user_id: userId, date });
      const res = await fetch('/api/work-schedules?' + query, { method: 'DELETE' });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || '근무표 삭제에 실패했습니다.');
      setBusy(false);
      closeEditor();
      invalidateDates([date]);
      tell(result.message);
      await Promise.all([loadRoster(), calendarMonth ? renderCalendar(calendarMonth, calendarDay) : Promise.resolve()]);
    } catch (error) {
      byId('ws-editor-error').textContent = error.message;
    } finally {
      setBusy(false);
    }
  }

  window.WorkSchedule = { init, openEditor, calendarBadge, renderCalendar, refresh };
})();
