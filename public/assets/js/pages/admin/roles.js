// roles.js – trang Phân quyền & Vai trò quản trị: danh sách vai trò, ma trận quyền hạn và nhân sự nội bộ
import { USE_MOCK } from '../../config.js';
import { initAdminLayout } from '../../components/admin-layout.js';
import { confirmDialog } from '../../components/dialog.js';
import { showToast } from '../../components/toast.js';
import {
  PERMISSION_GROUPS,
  ALL_PERMISSION_KEYS,
  PERMISSION_DEPENDENCIES,
  PERMISSION_LABEL_MAP,
  getRequiredPermissions,
  getDependentPermissions,
  applyPermissionToggle,
  adminListRoles,
  adminSaveRole,
  adminToggleRolePermission,
  adminDeleteRole,
  adminListStaff,
  adminCreateStaff,
  adminAssignUserRole,
  adminToggleStaffLock,
  adminResetStaffPassword,
  validateStrongPassword,
  generateTemporaryPassword,
  previewAsStaff,
  getDefaultAdminPath,
} from '../../services/roles.js';
import { escapeHtml, icon, qs, qsa } from '../../utils/dom.js';
import { slugify, formatDate } from '../../utils/format.js';
import { bindTableActions, openDialogWithFocus } from '../../utils/table-actions.js';
import { validateRequired, validateEmail, validatePhone, validateForm, attachLiveValidation, clearFormErrors } from '../../utils/validate.js';

const admin = initAdminLayout('Phân quyền');
if (admin) {
  let roles = [];
  let staffList = [];
  const staffState = { q: '', role: 'all', status: 'all' };

  const tabRolesBtn = qs('#tab-btn-roles');
  const tabStaffBtn = qs('#tab-btn-staff');
  const panelRoles = qs('#panel-roles');
  const panelStaff = qs('#panel-staff');

  function switchTab(which) {
    const isRoles = which === 'roles';
    tabRolesBtn.setAttribute('aria-selected', String(isRoles));
    tabStaffBtn.setAttribute('aria-selected', String(!isRoles));
    panelRoles.hidden = !isRoles;
    panelStaff.hidden = isRoles;
  }

  tabRolesBtn.addEventListener('click', () => switchTab('roles'));
  tabStaffBtn.addEventListener('click', () => switchTab('staff'));

  function renderSummary() {
    const activeStaff = staffList.filter((u) => !u.isLocked).length;
    qs('#rbac-summary').innerHTML = `
      <article class="kpi-card">
        <div class="row muted" style="justify-content:space-between;font-size:.875rem"><span>Vai trò nội bộ</span>${icon('shield_person', 'icon-sm')}</div>
        <div class="kpi-value">${roles.length}</div>
      </article>
      <article class="kpi-card">
        <div class="row muted" style="justify-content:space-between;font-size:.875rem"><span>Nhân sự quản trị</span>${icon('badge', 'icon-sm')}</div>
        <div class="kpi-value">${staffList.length}</div>
      </article>
      <article class="kpi-card">
        <div class="row muted" style="justify-content:space-between;font-size:.875rem"><span>Đang hoạt động</span>${icon('verified_user', 'icon-sm')}</div>
        <div class="kpi-value" style="color:var(--success)">${activeStaff}</div>
      </article>
      <article class="kpi-card">
        <div class="row muted" style="justify-content:space-between;font-size:.875rem"><span>Quyền hệ thống</span>${icon('key', 'icon-sm')}</div>
        <div class="kpi-value">${ALL_PERMISSION_KEYS.length}</div>
      </article>`;
  }

  function syncRoleSelects() {
    const filterSel = qs('#staff-role');
    const prevFilter = filterSel.value || 'all';
    filterSel.innerHTML = '<option value="all">Tất cả vai trò</option>'
      + roles.map((r) => `<option value="${escapeHtml(r.code)}">${escapeHtml(r.name)}</option>`).join('');
    filterSel.value = roles.some((r) => r.code === prevFilter) ? prevFilter : 'all';

    qs('#sf-role').innerHTML = roles.map((r) => `<option value="${escapeHtml(r.code)}">${escapeHtml(r.name)}</option>`).join('');
  }

  function renderRolesTable() {
    qs('#roles-table').innerHTML = `
      <table class="responsive-table">
        <thead>
          <tr><th>Vai trò</th><th>Mô tả</th><th>Quyền hạn</th><th>Nhân sự</th><th>Thao tác</th></tr>
        </thead>
        <tbody>
          ${roles.map((r) => `
            <tr>
              <td class="col-name" data-primary>
                <div class="row" style="gap:.5rem">
                  <span class="badge ${escapeHtml(r.badge || 'badge-gray')}">${escapeHtml(r.name)}</span>
                  ${r.isSystem ? '<span class="muted" style="font-size:.75rem">Hệ thống</span>' : ''}
                </div>
                <div class="muted" style="font-size:.75rem;margin-top:.125rem">Mã: <code>${escapeHtml(r.code)}</code></div>
              </td>
              <td data-label="Mô tả"><span class="line-clamp-2">${escapeHtml(r.description || '—')}</span></td>
              <td data-label="Quyền hạn"><strong>${r.permissions.length}</strong> / ${ALL_PERMISSION_KEYS.length} quyền</td>
              <td data-label="Nhân sự">${r.userCount} người</td>
              <td class="col-actions" data-label="Thao tác">
                <div class="row" style="gap:.25rem;flex-wrap:nowrap">
                  <button type="button" class="icon-btn" data-action="edit-role" data-id="${escapeHtml(r.code)}" ${r.code === 'admin' ? 'disabled' : ''} aria-label="Sửa vai trò ${escapeHtml(r.name)}" title="${r.code === 'admin' ? 'Vai trò hệ thống luôn giữ toàn quyền' : 'Sửa vai trò'}">${icon('edit', 'icon-sm')}</button>
                  <button type="button" class="icon-btn" data-action="clone-role" data-id="${escapeHtml(r.code)}" aria-label="Nhân bản vai trò ${escapeHtml(r.name)}" title="Nhân bản vai trò">${icon('content_copy', 'icon-sm')}</button>
                  <button type="button" class="icon-btn" data-action="delete-role" data-id="${escapeHtml(r.code)}" ${r.isSystem ? 'disabled' : ''} aria-label="Xoá vai trò ${escapeHtml(r.name)}" title="${r.isSystem ? 'Không thể xoá vai trò hệ thống' : 'Xoá vai trò'}">${icon('delete', 'icon-sm')}</button>
                </div>
              </td>
            </tr>`).join('')}
        </tbody>
      </table>`;
  }

  function renderMatrix() {
    qs('#perm-matrix').innerHTML = `
      <table class="perm-matrix">
        <thead>
          <tr>
            <th>Chức năng / Quyền hạn</th>
            ${roles.map((r) => `<th class="perm-cell"><span class="badge ${escapeHtml(r.badge || 'badge-gray')}">${escapeHtml(r.name)}</span></th>`).join('')}
          </tr>
        </thead>
        <tbody>
          ${PERMISSION_GROUPS.map((group) => `
            <tr class="perm-group-row">
              <td colspan="${roles.length + 1}">${escapeHtml(group.label)}</td>
            </tr>
            ${group.permissions.map((perm) => {
              const reqs = PERMISSION_DEPENDENCIES[perm.key] || [];
              const reqLabels = reqs.map((k) => PERMISSION_LABEL_MAP[k] || k);
              const depTip = reqLabels.length ? `Cần có quyền: ${reqLabels.join(', ')}` : '';
              return `
              <tr>
                <td>
                  <strong>${escapeHtml(perm.label)}</strong>
                  ${reqLabels.length ? `<span class="badge badge-gray" style="margin-left:.375rem;font-size:.7rem" title="${escapeHtml(depTip)}">Cần: ${escapeHtml(reqLabels.join(', '))}</span>` : ''}
                  <div class="muted" style="font-size:.8125rem">${escapeHtml(perm.desc)}</div>
                </td>
                ${roles.map((r) => {
                  const checked = r.permissions.includes(perm.key);
                  const locked = r.code === 'admin';
                  return `
                    <td class="perm-cell">
                      <input type="checkbox"
                        data-matrix-role="${escapeHtml(r.code)}"
                        data-matrix-perm="${escapeHtml(perm.key)}"
                        aria-label="${escapeHtml(perm.label)} cho ${escapeHtml(r.name)}"
                        title="${escapeHtml(locked ? 'Quản trị viên luôn giữ toàn quyền' : (depTip || perm.label))}"
                        ${checked ? 'checked' : ''}
                        ${locked ? 'disabled' : ''}>
                    </td>`;
                }).join('')}
              </tr>`;
            }).join('')}
          `).join('')}
        </tbody>
      </table>`;
  }

  async function renderStaffTable() {
    const filtered = await adminListStaff(staffState);
    if (filtered.length === 0) {
      qs('#staff-table').innerHTML = `<div class="state-box" style="border:0">${icon('badge')}<p class="muted">Không có nhân sự nào phù hợp bộ lọc.</p></div>`;
      return;
    }

    qs('#staff-table').innerHTML = `
      <table class="responsive-table">
        <thead>
          <tr><th>Nhân sự</th><th>Liên hệ</th><th>Vai trò hiện tại</th><th>Trạng thái</th><th>Ngày tạo</th><th>Thao tác</th></tr>
        </thead>
        <tbody>
          ${filtered.map((u) => {
            const isMe = u.id === admin.id;
            const roleOpts = roles.map((r) =>
              `<option value="${escapeHtml(r.code)}" ${r.code === u.role ? 'selected' : ''}>${escapeHtml(r.name)}</option>`,
            ).join('');
            return `
              <tr>
                <td class="col-name" data-primary>
                  <strong>${escapeHtml(u.fullName)}</strong> ${isMe ? '<span class="badge badge-berry">Bạn</span>' : ''}
                  <div class="muted" style="font-size:.8125rem">${escapeHtml(u.email)}</div>
                </td>
                <td data-label="Liên hệ">${escapeHtml(u.phone || '—')}</td>
                <td data-label="Vai trò">
                  ${isMe
                    ? `<span class="badge ${escapeHtml(u.roleBadge)}">${escapeHtml(u.roleName)}</span>`
                    : `<select class="select" data-assign-role="${escapeHtml(u.id)}" aria-label="Đổi vai trò cho ${escapeHtml(u.fullName)}" style="min-height:2.25rem;padding-block:.25rem;min-width:11rem">${roleOpts}</select>`}
                </td>
                <td data-label="Trạng thái">
                  <div class="row" style="gap:.25rem">
                    <span class="badge ${u.isLocked ? 'badge-red' : 'badge-green'}">${u.isLocked ? 'Đang khoá' : 'Hoạt động'}</span>
                    ${u.mustChangePassword ? '<span class="badge badge-amber" title="Nhân sự phải đổi mật khẩu ở lần đăng nhập kế tiếp">Chờ đổi MK</span>' : ''}
                  </div>
                </td>
                <td data-label="Ngày tạo">${escapeHtml(formatDate(u.createdAt))}</td>
                <td class="col-actions" data-label="Thao tác">
                  <div class="row" style="gap:.375rem;flex-wrap:nowrap">
                    ${USE_MOCK && !isMe && !u.isLocked
                      ? `<button type="button" class="btn btn-secondary btn-sm" data-action="preview" data-id="${escapeHtml(u.id)}">${icon('visibility', 'icon-sm')}Thử vai trò</button>`
                      : ''}
                    ${!isMe
                      ? `<button type="button" class="icon-btn" data-action="reset-pass" data-id="${escapeHtml(u.id)}" aria-label="Đặt lại mật khẩu ${escapeHtml(u.fullName)}" title="Đặt lại mật khẩu tạm">${icon('lock_reset', 'icon-sm')}</button>`
                      : ''}
                    ${!isMe
                      ? `<button type="button" class="icon-btn" data-action="lock-staff" data-id="${escapeHtml(u.id)}" aria-label="${u.isLocked ? 'Mở khoá' : 'Khoá'} ${escapeHtml(u.fullName)}" title="${u.isLocked ? 'Mở khoá tài khoản' : 'Khoá tài khoản'}">${icon(u.isLocked ? 'lock_open' : 'lock', 'icon-sm')}</button>`
                      : '<span class="muted" style="font-size:.8125rem">—</span>'}
                  </div>
                </td>
              </tr>`;
          }).join('')}
        </tbody>
      </table>`;
  }

  async function refreshAll() {
    [roles, staffList] = await Promise.all([adminListRoles(), adminListStaff()]);
    renderSummary();
    syncRoleSelects();
    renderRolesTable();
    renderMatrix();
    await renderStaffTable();
  }

  // Bật/tắt quyền trực tiếp trên Ma trận (tự bật quyền cha / tự bỏ quyền con)
  qs('#perm-matrix').addEventListener('change', async (e) => {
    const cb = e.target.closest('input[data-matrix-role]');
    if (!cb) return;
    const roleCode = cb.dataset.matrixRole;
    const permKey = cb.dataset.matrixPerm;
    cb.disabled = true;
    try {
      const res = await adminToggleRolePermission(roleCode, permKey);
      if (res.addedParents?.length) {
        const names = res.addedParents.map((k) => PERMISSION_LABEL_MAP[k] || k).join(', ');
        showToast(`Đã bật kèm quyền phụ thuộc: ${names}.`);
      } else if (res.removedChildren?.length) {
        const names = res.removedChildren.map((k) => PERMISSION_LABEL_MAP[k] || k).join(', ');
        showToast(`Đã tự động bỏ các quyền con: ${names}.`);
      } else {
        showToast('Đã cập nhật quyền hạn.');
      }
      await refreshAll();
    } catch (error) {
      cb.checked = !cb.checked;
      cb.disabled = false;
      showToast(error.message, 'error');
    }
  });

  // Đổi vai trò nhân sự bằng select
  qs('#staff-table').addEventListener('change', async (e) => {
    const sel = e.target.closest('select[data-assign-role]');
    if (!sel) return;
    const userId = sel.dataset.assignRole;
    const nextRole = sel.value;
    try {
      await adminAssignUserRole(userId, nextRole);
      showToast('Đã cập nhật vai trò nhân sự.');
      await refreshAll();
    } catch (error) {
      showToast(error.message, 'error');
      await refreshAll();
    }
  });

  // Event delegation cho bảng Vai trò
  bindTableActions(qs('#roles-table'), {
    'edit-role'(code, btn) {
      const role = roles.find((r) => r.code === code);
      if (role) openRoleModal(role, { isEdit: true, triggerEl: btn });
    },
    'clone-role'(code, btn) {
      const role = roles.find((r) => r.code === code);
      if (role) {
        openRoleModal(
          { code: '', name: role.name + ' (Bản sao)', description: role.description, badge: role.badge, permissions: role.permissions.slice() },
          { isEdit: false, triggerEl: btn },
        );
      }
    },
    async 'delete-role'(code) {
      const role = roles.find((r) => r.code === code);
      if (!role) return;
      const ok = await confirmDialog({
        title: `Xoá vai trò "${role.name}"?`,
        message: 'Vai trò chỉ xoá được khi không còn nhân sự nào đang sử dụng.',
        confirmText: 'Xoá vai trò',
        danger: true,
      });
      if (!ok) return;
      try {
        await adminDeleteRole(code);
        showToast('Đã xoá vai trò.');
        await refreshAll();
      } catch (error) {
        showToast(error.message, 'error');
      }
    },
  });

  // Event delegation cho bảng Nhân sự
  bindTableActions(qs('#staff-table'), {
    preview(userId) {
      try {
        const target = previewAsStaff(userId);
        window.location.href = getDefaultAdminPath(target);
      } catch (error) {
        showToast(error.message, 'error');
      }
    },
    async 'reset-pass'(userId, btn) {
      const u = staffList.find((x) => x.id === userId);
      if (!u) return;
      const ok = await confirmDialog({
        title: `Đặt lại mật khẩu cho "${u.fullName}"?`,
        message: 'Hệ thống sẽ sinh một mật khẩu tạm ngẫu nhiên 12 ký tự và yêu cầu nhân sự đổi mật khẩu ở lần đăng nhập tiếp theo.',
        confirmText: 'Đặt lại mật khẩu',
      });
      if (!ok) return;
      try {
        const res = await adminResetStaffPassword(userId);
        await refreshAll();
        showOneTimePassword(u.fullName, u.email, res.temporaryPassword, btn);
      } catch (error) {
        showToast(error.message, 'error');
      }
    },
    async 'lock-staff'(userId) {
      const u = staffList.find((x) => x.id === userId);
      if (!u) return;
      const ok = await confirmDialog({
        title: `${u.isLocked ? 'Mở khoá' : 'Khoá'} tài khoản "${u.fullName}"?`,
        message: u.isLocked
          ? 'Nhân sự này sẽ đăng nhập lại được vào khu vực quản trị.'
          : 'Nhân sự này sẽ không thể đăng nhập cho đến khi được mở khoá.',
        confirmText: u.isLocked ? 'Mở khoá' : 'Khoá tài khoản',
        danger: !u.isLocked,
      });
      if (!ok) return;
      try {
        await adminToggleStaffLock(userId);
        showToast(u.isLocked ? 'Đã mở khoá tài khoản nhân sự.' : 'Đã khoá tài khoản nhân sự.');
        await refreshAll();
      } catch (error) {
        showToast(error.message, 'error');
      }
    },
  });

  // Hộp thoại Thêm / Sửa vai trò
  const roleDialog = qs('#role-dialog');
  const roleForm = qs('#role-form');
  const roleAlert = qs('#role-form-alert');
  const permsBox = qs('#rf-perms-box');
  const permsErr = qs('#rf-perms-error');
  const roleRules = {
    name: (v) => validateRequired(v, 'tên vai trò', 60),
  };
  attachLiveValidation(roleForm, roleRules);

  function renderPermCheckboxes(selectedKeys = []) {
    const set = new Set(selectedKeys);
    permsBox.innerHTML = PERMISSION_GROUPS.map((g) => `
      <div class="perm-group-box">
        <div class="perm-group-title">${escapeHtml(g.label)}</div>
        ${g.permissions.map((p) => {
          const reqs = getRequiredPermissions(p.key);
          const reqLabels = reqs.map((k) => PERMISSION_LABEL_MAP[k] || k);
          const tip = reqLabels.length ? `Cần có quyền: ${reqLabels.join(', ')}` : '';
          return `
          <label class="check" style="align-items:flex-start" title="${escapeHtml(tip)}">
            <input type="checkbox" name="permissions" value="${escapeHtml(p.key)}" ${set.has(p.key) ? 'checked' : ''} style="margin-top:.2rem">
            <span>
              <strong>${escapeHtml(p.label)}</strong>
              ${reqLabels.length ? ` <span class="badge badge-gray" style="font-size:.7rem">Cần: ${escapeHtml(reqLabels.join(', '))}</span>` : ''}
              <br><span class="muted" style="font-size:.8125rem">${escapeHtml(p.desc)}</span>
            </span>
          </label>`;
        }).join('')}
      </div>`).join('');
  }

  // Tự động đồng bộ quyền cha/con khi tick trong hộp thoại thêm/sửa vai trò
  permsBox.addEventListener('change', (e) => {
    const cb = e.target.closest('input[name="permissions"]');
    if (!cb) return;
    const current = qsa('input[name="permissions"]:checked', permsBox).map((b) => b.value);
    const baseWithoutSelf = cb.checked ? current.filter((k) => k !== cb.value) : [...current, cb.value];
    const { permissions: nextPerms, addedParents, removedChildren } = applyPermissionToggle(baseWithoutSelf, cb.value, cb.checked);
    const nextSet = new Set(nextPerms);
    qsa('input[name="permissions"]', permsBox).forEach((box) => { box.checked = nextSet.has(box.value); });
    if (addedParents.length) {
      showToast(`Đã tự chọn quyền cha: ${addedParents.map((k) => PERMISSION_LABEL_MAP[k] || k).join(', ')}.`);
    } else if (removedChildren.length) {
      showToast(`Đã tự bỏ quyền con: ${removedChildren.map((k) => PERMISSION_LABEL_MAP[k] || k).join(', ')}.`);
    }
  });

  function openRoleModal(role = null, { isEdit = false, triggerEl = null } = {}) {
    roleForm.reset();
    clearFormErrors(roleForm);
    roleAlert.hidden = true;
    permsErr.textContent = '';
    qs('#role-dialog-title').textContent = isEdit ? `Sửa vai trò: ${role.name}` : 'Thêm vai trò mới';
    roleForm.elements.isEdit.value = isEdit ? '1' : '0';
    roleForm.elements.originalCode.value = isEdit && role ? role.code : '';
    roleForm.elements.name.value = role ? role.name : '';
    roleForm.elements.code.value = role ? role.code : '';
    roleForm.elements.code.readOnly = isEdit;
    roleForm.elements.description.value = role ? (role.description || '') : '';
    roleForm.elements.badge.value = (role && role.badge) || 'badge-green';
    renderPermCheckboxes(role ? role.permissions : ['dashboard.view', 'orders.view']);
    openDialogWithFocus(roleDialog, triggerEl, roleForm.elements.name);
  }

  qs('#add-role-btn').addEventListener('click', (e) => openRoleModal(null, { isEdit: false, triggerEl: e.currentTarget }));
  qs('#rf-cancel').addEventListener('click', () => roleDialog.close());
  qs('#rf-name').addEventListener('input', () => {
    if (roleForm.elements.isEdit.value !== '1') {
      roleForm.elements.code.value = slugify(roleForm.elements.name.value).replace(/-/g, '_');
    }
  });
  qs('#rf-toggle-all').addEventListener('click', () => {
    const boxes = qsa('input[name="permissions"]', permsBox);
    const allChecked = boxes.every((b) => b.checked);
    boxes.forEach((b) => { b.checked = !allChecked; });
    qs('#rf-toggle-all').textContent = allChecked ? 'Chọn tất cả' : 'Bỏ chọn hết';
  });

  roleForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    roleAlert.hidden = true;
    permsErr.textContent = '';
    if (!validateForm(roleForm, roleRules)) return;
    const selected = qsa('input[name="permissions"]:checked', permsBox).map((b) => b.value);
    if (selected.length === 0) {
      permsErr.textContent = 'Vui lòng chọn ít nhất 1 quyền hạn.';
      return;
    }
    try {
      await adminSaveRole({
        isEdit: roleForm.elements.isEdit.value === '1',
        originalCode: roleForm.elements.originalCode.value,
        name: roleForm.elements.name.value.trim(),
        code: roleForm.elements.code.value.trim(),
        description: roleForm.elements.description.value.trim(),
        badge: roleForm.elements.badge.value,
        permissions: selected,
      });
      roleDialog.close();
      showToast('Đã lưu vai trò.');
      await refreshAll();
    } catch (error) {
      roleAlert.textContent = error.message;
      roleAlert.hidden = false;
    }
  });

  // Hộp thoại hiển thị mật khẩu tạm MỘT LẦN (đóng xong tự xoá khỏi DOM)
  const tempPassDialog = qs('#temp-pass-dialog');
  const tempPassValue = qs('#temp-pass-value');
  const tempPassDesc = qs('#temp-pass-desc');
  let oneTimeSecret = '';

  function showOneTimePassword(fullName, email, secret, triggerEl = null) {
    oneTimeSecret = secret;
    tempPassDesc.textContent = `Tài khoản ${fullName} (${email}) đã sẵn sàng với mật khẩu tạm sau:`;
    tempPassValue.textContent = secret;
    openDialogWithFocus(tempPassDialog, triggerEl, qs('#temp-pass-copy'));
  }

  qs('#temp-pass-copy').addEventListener('click', async () => {
    if (!oneTimeSecret) return;
    try {
      await navigator.clipboard.writeText(oneTimeSecret);
      showToast('Đã sao chép mật khẩu tạm.');
    } catch (error) {
      showToast('Không sao chép tự động được, vui lòng bôi đen và chép thủ công.', 'error');
    }
  });
  qs('#temp-pass-close').addEventListener('click', () => tempPassDialog.close());
  tempPassDialog.addEventListener('close', () => {
    oneTimeSecret = '';
    tempPassValue.textContent = '';
    tempPassDesc.textContent = '';
  });

  // Hộp thoại Thêm nhân sự
  const staffDialog = qs('#staff-dialog');
  const staffForm = qs('#staff-form');
  const staffAlert = qs('#staff-form-alert');
  const passInput = qs('#sf-pass');
  const togglePassBtn = qs('#sf-toggle-pass');
  const staffRules = {
    fullName: (v) => validateRequired(v, 'họ tên nhân sự', 80),
    email: validateEmail,
    phone: validatePhone,
    password: (v) => validateStrongPassword(v),
  };
  attachLiveValidation(staffForm, staffRules);

  function setPassVisible(visible) {
    passInput.type = visible ? 'text' : 'password';
    togglePassBtn.innerHTML = icon(visible ? 'visibility_off' : 'visibility', 'icon-sm');
    togglePassBtn.setAttribute('aria-label', visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu');
  }

  togglePassBtn.addEventListener('click', () => setPassVisible(passInput.type === 'password'));
  qs('#sf-gen-pass').addEventListener('click', () => {
    passInput.value = generateTemporaryPassword(12);
    setPassVisible(true);
    passInput.dispatchEvent(new Event('input', { bubbles: true }));
    showToast('Đã tạo mật khẩu ngẫu nhiên 12 ký tự.');
  });

  qs('#add-staff-btn').addEventListener('click', (e) => {
    staffForm.reset();
    clearFormErrors(staffForm);
    staffAlert.hidden = true;
    passInput.value = '';
    setPassVisible(false);
    if (roles.some((r) => r.code === 'staff')) staffForm.elements.role.value = 'staff';
    openDialogWithFocus(staffDialog, e.currentTarget, staffForm.elements.fullName);
  });
  qs('#sf-cancel').addEventListener('click', () => staffDialog.close());

  staffForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    staffAlert.hidden = true;
    if (!validateForm(staffForm, staffRules)) return;
    const tempPass = staffForm.elements.password.value;
    const fullName = staffForm.elements.fullName.value.trim();
    const email = staffForm.elements.email.value.trim();
    try {
      await adminCreateStaff({
        fullName,
        email,
        phone: staffForm.elements.phone.value.trim(),
        password: tempPass,
        role: staffForm.elements.role.value,
      });
      staffDialog.close();
      passInput.value = '';
      switchTab('staff');
      await refreshAll();
      showOneTimePassword(fullName, email, tempPass);
    } catch (error) {
      staffAlert.textContent = error.message;
      staffAlert.hidden = false;
    }
  });

  // Bộ lọc tab Nhân sự
  qs('#staff-q').addEventListener('input', (e) => { staffState.q = e.target.value; renderStaffTable(); });
  qs('#staff-role').addEventListener('change', (e) => { staffState.role = e.target.value; renderStaffTable(); });
  qs('#staff-status').addEventListener('change', (e) => { staffState.status = e.target.value; renderStaffTable(); });

  refreshAll();
}
