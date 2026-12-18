/* FreshTrack — Team page (FR-01: staff overview & access) — managers only */
(async function () {
  const user = await FT.ui.initPage({ page: 'team', managerOnly: true });
  if (!user) return;

  const esc = FT.utils.escapeHtml;
  const fmt = FT.utils.formatNumber;
  const body = document.getElementById('teamBody');
  let members = [];

  function initials(name) {
    return String(name).trim().split(/\s+/).slice(0, 2).map(w => w.charAt(0).toUpperCase()).join('') || '?';
  }

  async function load() {
    body.innerHTML = FT.ui.loadingRow(6);
    try {
      members = await FT.store.listTeam();
      render();
    } catch (err) {
      body.innerHTML = FT.ui.emptyRow(6, 'bi-wifi-off', err.message);
    }
  }

  function render() {
    const managers = members.filter(m => m.role === 'manager').length;
    const pending = members.filter(m => !m.approved).length;
    document.getElementById('kpiMembers').textContent = fmt(members.length);
    document.getElementById('kpiManagers').textContent = fmt(managers);
    document.getElementById('kpiStaff').textContent = fmt(members.length - managers - pending);
    document.getElementById('kpiPending').textContent = fmt(pending);
    // waiting members first, then everyone else by name
    members.sort((a, b) => (a.approved === b.approved ? 0 : a.approved ? 1 : -1));

    if (!members.length) {
      body.innerHTML = FT.ui.emptyRow(6, 'bi-people', 'No members yet.');
      return;
    }
    body.innerHTML = members.map(m => {
      const isMe = m.id === user.id;
      const isManager = m.role === 'manager';
      const action = isMe
        ? '<span class="small text-muted">This is you</span>'
        : !m.approved
        ? `<button type="button" class="btn btn-sm btn-success" data-approve="${m.id}"><i class="bi bi-check2-circle me-1"></i>Approve</button>`
        : `${!isManager ? `<button type="button" class="btn btn-sm btn-outline-secondary me-1" data-revoke="${m.id}" title="Take access away again"><i class="bi bi-slash-circle me-1"></i>Remove access</button>` : ''}<button type="button" class="btn btn-sm ${isManager ? 'btn-outline-secondary' : 'btn-outline-primary'}" data-role-change="${m.id}">
             <i class="bi ${isManager ? 'bi-arrow-down-circle' : 'bi-arrow-up-circle'} me-1"></i>${isManager ? 'Make staff' : 'Make manager'}
           </button>`;
      return `
        <tr class="${m.approved ? '' : 'ft-pending-row'}">
          <td class="ft-cell-product">
            <div class="d-flex align-items-center gap-2">
              <span class="ft-avatar" aria-hidden="true">${esc(initials(m.full_name))}</span>
              <div class="min-w-0">
                <div class="fw-semibold text-truncate">${esc(m.full_name)}${isMe ? ' <span class="badge text-bg-light border ms-1">You</span>' : ''}</div>
                <div class="small text-muted text-truncate">${esc(m.email)}</div>
              </div>
            </div>
          </td>
          <td data-label="Role">${m.approved
            ? `<span class="badge ft-status ${isManager ? 'ft-status-discounted' : 'ft-status-active'}">${isManager ? 'Manager' : 'Staff'}</span>`
            : '<span class="badge ft-status ft-status-pending"><i class="bi bi-hourglass-split me-1"></i>Waiting</span>'}</td>
          <td data-label="Joined" class="text-nowrap">${FT.utils.formatDate(String(m.created_at || '').slice(0, 10))}</td>
          <td data-label="Batches added" class="text-end">${fmt(m.batches_added)}</td>
          <td data-label="Disposals" class="text-end">${fmt(m.disposals)}</td>
          <td data-label="Access" class="text-end">${action}</td>
        </tr>`;
    }).join('');
  }

  body.addEventListener('click', (e) => {
    const approveBtn = e.target.closest('[data-approve], [data-revoke]');
    if (approveBtn) {
      const approve = approveBtn.hasAttribute('data-approve');
      const m = members.find(x => x.id === (approveBtn.dataset.approve || approveBtn.dataset.revoke));
      if (!m) return;
      FT.ui.modal({
        title: approve ? 'Approve this member?' : 'Take access away?',
        bodyHtml: `
          <div class="ft-modal-summary mb-3"><div class="fw-semibold">${esc(m.full_name)}</div><div class="small text-muted">${esc(m.email)}</div></div>
          <p class="small mb-0">${approve
            ? 'They can sign in as Staff: add batches, update quantities and dispose stock. Only approve people who work in your store.'
            : 'They will be signed out and cannot see the inventory until a manager approves them again.'}</p>`,
        confirmText: approve ? 'Approve' : 'Remove access',
        confirmClass: approve ? 'btn-success' : 'btn-danger',
        onConfirm: async () => {
          await FT.store.approveUser(m.id, approve);
          FT.ui.toast(approve ? `${m.full_name} can now sign in.` : `${m.full_name} no longer has access.`, 'success');
          await load();
        }
      });
      return;
    }
    const btn = e.target.closest('[data-role-change]');
    if (!btn) return;
    const m = members.find(x => x.id === btn.dataset.roleChange);
    if (!m) return;
    const newRole = m.role === 'manager' ? 'staff' : 'manager';
    FT.ui.modal({
      title: newRole === 'manager' ? 'Make this member a manager?' : 'Change to staff?',
      bodyHtml: `
        <div class="ft-modal-summary mb-3"><div class="fw-semibold">${esc(m.full_name)}</div><div class="small text-muted">${esc(m.email)}</div></div>
        <p class="small mb-0">${newRole === 'manager'
          ? 'Managers can apply discounts, delete batches, change product details, see waste reports and manage the team.'
          : 'Staff can add batches, update quantities and dispose stock, but cannot discount, delete or see reports.'}</p>`,
      confirmText: newRole === 'manager' ? 'Make manager' : 'Make staff',
      confirmClass: newRole === 'manager' ? 'btn-primary' : 'btn-secondary',
      onConfirm: async () => {
        await FT.store.setUserRole(m.id, newRole);
        FT.ui.toast(`${m.full_name} is now ${newRole === 'manager' ? 'a manager' : 'staff'}.`, 'success');
        await load();
      }
    });
  });

  load();
})();
