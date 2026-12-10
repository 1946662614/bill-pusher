/* 合同与账单 */
(function () {
  window.Pages = window.Pages || {};

  function emailCell(contract) {
    if (!contract.email) return `<span class="email-empty">${UI.icon('alert-circle', 13)}缺邮箱</span>`;
    return `<span class="email-text">${UI.escape(contract.email)}</span>`;
  }

  function statusOf(contract) {
    if (!contract.email) return '缺邮箱';
    if (!contract.bill) return '无本期账单';
    return contract.bill.status;
  }

  window.Pages.contracts = {
    title: '合同与账单',
    subtitle: '点击合同查看每月账单，支持单笔发送、补发与账单维护',

    enter(query) {
      this.q = '';
      this.emailFilter = '';
      this.enabledFilter = '';
      this.page = 1;
      this.pageSize = 9;
      this.pendingDetail = query && query.no ? query.no : '';
      this.list = [];
    },

    async render(view) {
      this.view = view;
      const res = await Api.listContracts({ q: this.q, email: this.emailFilter, enabled: this.enabledFilter, period: Store.currentPeriod() });
      this.list = res.data || [];
      const total = this.list.length;
      const start = (this.page - 1) * this.pageSize;
      const rowsData = this.list.slice(start, start + this.pageSize);
      const period = Store.currentPeriod();

      const rows = rowsData.map(c => {
        const status = statusOf(c);
        const canSend = c.email && c.bill && c.bill.amount !== null && c.bill.amount !== undefined && !['已作废'].includes(c.bill.status);
        return `<tr>
          <td>
            <div class="contract-cell" data-detail="${c.contract_no}" style="cursor:pointer" title="查看月度账单">
              <span class="cno">${UI.escape(c.contract_no)}</span>
              <span class="cname">${UI.escape(c.customer_name)}</span>
            </div>
          </td>
          <td>${emailCell(c)}</td>
          <td>
            ${c.bill ? `<div class="cell-main num" style="color:var(--accent)">${Store.money(c.bill.amount)}</div><div class="cell-sub">${c.bill.period} · v${c.bill.version}</div>` : `<span class="muted" style="font-size:11.5px">未导入 ${period} 账单</span>`}
          </td>
          <td>${UI.statusTag(status)}</td>
          <td class="num">${c.month_send_count} <span class="muted" style="font-size:10.5px;font-family:var(--font-body)">次</span></td>
          <td>
            <label class="switch" title="${c.enabled ? '点击停用该合同' : '点击启用该合同'}">
              <input type="checkbox" data-toggle="${c.id}" ${c.enabled ? 'checked' : ''} />
              <span></span>
            </label>
          </td>
          <td>
            <div class="actions">
              <button class="btn-link" data-detail="${c.contract_no}">${UI.icon('eye', 13)}详情</button>
              ${canSend ? `<button class="btn-link" data-send="${c.contract_no}">${UI.icon('send', 13)}发送</button>` : ''}
              <button class="icon-btn" data-edit="${c.id}" title="编辑合同">${UI.icon('edit', 14)}</button>
              <button class="icon-btn danger" data-del="${c.id}" title="删除合同">${UI.icon('trash', 14)}</button>
            </div>
          </td>
        </tr>`;
      }).join('');

      view.innerHTML = `
        <div class="stagger">
          <div class="row-between" style="margin-bottom:14px">
            <div class="section-head" style="margin:0">
              <h2>合同库</h2>
              <span class="sub">${period} · 共 ${this.list.length} 个合同</span>
            </div>
            <div class="row">
              <button class="btn btn-secondary" id="exportContracts">${UI.icon('download', 15)}导出</button>
              <button class="btn btn-primary" id="addContract">${UI.icon('plus', 15)}新增合同</button>
            </div>
          </div>

          <section class="card">
            <div class="filter-bar">
              <div class="search-box">${UI.icon('search', 15)}<input class="input" id="contractSearch" placeholder="搜索合同号 / 客户名 / 邮箱" value="${UI.escape(this.q)}" /></div>
              <select class="select" id="emailFilter">
                <option value="">全部邮箱状态</option>
                <option value="has" ${this.emailFilter === 'has' ? 'selected' : ''}>已有邮箱</option>
                <option value="empty" ${this.emailFilter === 'empty' ? 'selected' : ''}>缺邮箱</option>
              </select>
              <select class="select" id="enabledFilter">
                <option value="">全部启用状态</option>
                <option value="1" ${this.enabledFilter === '1' ? 'selected' : ''}>启用</option>
                <option value="0" ${this.enabledFilter === '0' ? 'selected' : ''}>停用</option>
              </select>
              <div class="spacer"></div>
              <span class="sub" style="font-size:11.5px">导入自动建合同与手工新增合同并存</span>
            </div>
            <div class="table-wrap">
              <table class="data">
                <thead><tr>
                  <th style="min-width:170px">合同 / 客户</th><th style="min-width:180px">收件邮箱</th><th style="min-width:140px">本期账单</th>
                  <th style="width:95px">状态</th><th style="width:80px">本月发送</th><th style="width:70px">启用</th><th style="text-align:right;width:190px">操作</th>
                </tr></thead>
                <tbody>${rows || `<tr><td colspan="7" class="table-empty">${UI.emptyState('file-text', '没有匹配的合同', '调整筛选条件，或新增一个合同')}</td></tr>`}</tbody>
              </table>
            </div>
            ${UI.pager(total, this.page, this.pageSize, `共 ${total} 个合同`)}
          </section>
        </div>`;
      UI.hydrateIcons(view);

      view.querySelector('#contractSearch').addEventListener('input', UI.debounce((e) => {
        this.q = e.target.value; this.page = 1; this.render(view);
      }, 260));
      view.querySelector('#emailFilter').addEventListener('change', (e) => { this.emailFilter = e.target.value; this.page = 1; this.render(view); });
      view.querySelector('#enabledFilter').addEventListener('change', (e) => { this.enabledFilter = e.target.value; this.page = 1; this.render(view); });
      view.querySelectorAll('[data-toggle]').forEach(el => el.addEventListener('change', async () => {
        const c = this.list.find(x => x.id === Number(el.dataset.toggle));
        if (!c) return;
        el.disabled = true;
        const res = await Api.toggleContract(c.id);
        if (res.code !== 0) {
          el.checked = !el.checked;
          el.disabled = false;
          UI.toast(res.message, 'error');
          return;
        }
        UI.toast(c.enabled ? '合同已停用' : '合同已启用', 'success');
        this.render(view);
      }));
      view.querySelectorAll('[data-page]').forEach(btn => btn.addEventListener('click', () => { this.page = Number(btn.dataset.page); this.render(view); }));
      view.querySelectorAll('[data-detail]').forEach(btn => btn.addEventListener('click', () => this.openDetail(btn.dataset.detail)));
      view.querySelectorAll('[data-edit]').forEach(btn => btn.addEventListener('click', () => {
        const c = this.list.find(x => x.id === Number(btn.dataset.edit));
        if (c) this.openContractForm(c);
      }));
      view.querySelectorAll('[data-del]').forEach(btn => btn.addEventListener('click', async () => {
        const c = this.list.find(x => x.id === Number(btn.dataset.del));
        if (!c) return;
        const confirmed = await UI.confirm({
          title: '删除合同',
          message: `确定删除合同 <strong>${UI.escape(c.contract_no)} · ${UI.escape(c.customer_name)}</strong> 吗？存在账单或发送记录的合同不能删除，只能停用。`,
          confirmText: '删除',
          tone: 'danger'
        });
        if (!confirmed) return;
        const res = await Api.deleteContract(c.id);
        if (res.code !== 0) { UI.toast(res.message, 'error'); return; }
        UI.toast('合同已删除', 'success');
        this.render(view);
      }));
      view.querySelectorAll('[data-send]').forEach(btn => btn.addEventListener('click', () => {
        const c = this.list.find(x => x.contract_no === btn.dataset.send);
        if (c && c.bill) this.openSendDialog(c.bill.id, c.contract_no);
      }));
      view.querySelector('#addContract').addEventListener('click', () => this.openContractForm(null));
      view.querySelector('#exportContracts').addEventListener('click', () => {
        UI.downloadCsv('合同列表.csv', ['合同号', '客户名', '邮箱', '本期账期', '本期金额', '本期状态', '本月发送次数', '启用'],
          this.list.map(c => [c.contract_no, c.customer_name, c.email, period, c.bill ? c.bill.amount : '', statusOf(c), c.month_send_count, c.enabled ? '启用' : '停用']));
        UI.toast('合同列表已导出', 'success');
      });

      if (this.pendingDetail) {
        const no = this.pendingDetail;
        this.pendingDetail = '';
        this.openDetail(no);
      }
    },

    openContractForm(contract) {
      const isEdit = !!contract;
      const m = UI.modal({
        title: isEdit ? '编辑合同' : '新增合同',
        subtitle: isEdit ? contract.contract_no : '手工新增合同；导入时也会自动创建缺失合同',
        body: `
          <div class="form-grid">
            <div class="field"><label>合同号 <span style="color:var(--danger)">*</span></label><input class="input" id="cfNo" value="${isEdit ? UI.escape(contract.contract_no) : ''}" placeholder="例如 HT-2026-017" /></div>
            <div class="field"><label>客户名 <span style="color:var(--danger)">*</span></label><input class="input" id="cfName" value="${isEdit ? UI.escape(contract.customer_name) : ''}" placeholder="客户公司全称" /></div>
            <div class="field span-2"><label>收件邮箱</label><input class="input" id="cfEmail" value="${isEdit ? UI.escape(contract.email || '') : ''}" placeholder="可以留空，之后在合同详情中补充" /><span class="field-hint">邮箱为空时不会进入批量发送队列，列表会标记“缺邮箱”。</span></div>
            <div class="field span-2"><label>备注</label><input class="input" id="cfRemark" value="${isEdit ? UI.escape(contract.remark || '') : ''}" placeholder="选填" /></div>
            <div class="field span-2"><label class="checkbox"><input type="checkbox" id="cfEnabled" ${!isEdit || contract.enabled ? 'checked' : ''} /> 启用该合同（停用后不参与批量发送）</label></div>
          </div>
          <div class="result-note" style="margin-top:14px">账期不再在合同上手工维护，发送时统一读取账单中的账期。</div>`,
        footer: `<button class="btn btn-secondary" data-close>取消</button><button class="btn btn-primary" id="saveContract">${isEdit ? '保存修改' : '创建合同'}</button>`
      });
      m.el.querySelector('#saveContract').addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        const data = {
          contract_no: m.el.querySelector('#cfNo').value.trim(),
          customer_name: m.el.querySelector('#cfName').value.trim(),
          email: m.el.querySelector('#cfEmail').value.trim(),
          remark: m.el.querySelector('#cfRemark').value.trim(),
          enabled: m.el.querySelector('#cfEnabled').checked
        };
        btn.disabled = true;
        const res = isEdit ? await Api.updateContract(contract.id, data) : await Api.createContract(data);
        btn.disabled = false;
        if (res.code !== 0) { UI.toast(res.message, 'error'); return; }
        m.close();
        UI.toast(isEdit ? '合同已更新' : '合同已创建', 'success');
        this.render(this.view);
      });
    },

    async openDetail(contractNo) {
      const res = await Api.getContractDetail(contractNo, Store.currentPeriod());
      if (res.code !== 0) { UI.toast(res.message, 'error'); return; }
      const { contract, bills, currentBill, totalSent, logs } = res.data;
      if (this.detailDrawer) this.detailDrawer.close();

      const billRows = bills.map(b => {
        const sent = b.sent_count;
        const canSend = contract.email && b.amount !== null && b.status !== '已作废';
        return `<tr style="${b.period === Store.currentPeriod() ? 'background:#fbfdff' : ''}">
          <td><div class="cell-main mono">${b.period}</div>${b.period === Store.currentPeriod() ? '<div class="cell-sub" style="color:var(--primary)">当前账期</div>' : ''}</td>
          <td class="text-right num" style="color:var(--accent);font-size:13px">${Store.money(b.amount)}</td>
          <td><span class="tag tag-outline">v${b.version}</span></td>
          <td>${UI.statusTag(b.status)}</td>
          <td class="num">${sent} 次</td>
          <td><div class="cell-sub" style="font-size:11px">${UI.escape(b.last_sent_at || '—')}</div></td>
          <td>
            <div class="actions">
              ${canSend ? `<button class="btn-link" data-bill-send="${b.id}">${UI.icon('send', 12)}${sent ? '再次发送' : '发送'}</button>` : ''}
              <button class="icon-btn" data-bill-edit="${b.id}" title="编辑账单">${UI.icon('edit', 13)}</button>
              <button class="icon-btn" data-bill-version="${b.id}" title="版本历史">${UI.icon('history', 13)}</button>
              <button class="icon-btn danger" data-bill-void="${b.id}" title="作废账单">${UI.icon('trash', 13)}</button>
            </div>
          </td>
        </tr>`;
      }).join('');

      const logHtml = logs.length ? logs.map(l => `<div class="version-item">
        <div class="version-tag" style="background:${l.status === '成功' ? 'var(--success-bg)' : 'var(--danger-bg)'};color:${l.status === '成功' ? 'var(--success)' : 'var(--danger)'}">${l.status === '成功' ? 'OK' : 'ERR'}</div>
        <div class="version-main"><div class="vt">${UI.escape(l.subject)}</div><div class="vm">${l.sent_at} · ${l.type} · ${UI.escape(l.recipient)}${l.error ? ' · ' + UI.escape(l.error) : ''}</div></div>
      </div>`).join('') : `<div class="muted" style="font-size:11.5px;padding:8px 0">暂无发送记录</div>`;

      const missingBanner = !contract.email ? `<div class="eligible-banner" style="border-color:#f2dfc0;background:#fffaf0">
        <span style="color:var(--warning);display:inline-flex">${UI.icon('alert-triangle', 16)}</span>
        <div style="flex:1">
          <div style="color:var(--warning);font-weight:600;margin-bottom:5px">该合同缺少收件邮箱，暂时不能发送</div>
          <div class="row" style="gap:8px">
            <input class="input" id="quickEmail" placeholder="输入收件邮箱，例如 finance@demo.com" style="height:32px" />
            <button class="btn btn-primary btn-sm" id="saveQuickEmail">保存邮箱</button>
          </div>
        </div>
      </div>` : '';

      const drawer = UI.drawer({
        title: contract.contract_no,
        subtitle: `${contract.customer_name} · ${contract.source} · ${contract.enabled ? '启用中' : '已停用'}`,
        body: `
          ${missingBanner}
          <div class="contract-summary">
            <div class="summary-tile"><div class="st-label">本期账单金额</div><div class="st-value money">${currentBill ? Store.money(currentBill.amount) : '—'}</div></div>
            <div class="summary-tile"><div class="st-label">本月发送次数</div><div class="st-value">${currentBill ? Store.monthSendCount(contract.contract_no, currentBill.period) : 0} <span style="font-size:11px;font-family:var(--font-body);color:var(--mute)">次</span></div></div>
            <div class="summary-tile"><div class="st-label">累计成功发送</div><div class="st-value">${totalSent}</div></div>
            <div class="summary-tile"><div class="st-label">邮箱</div><div class="st-value" style="font-family:var(--font-body);font-size:11.5px;line-height:1.45;word-break:break-all">${contract.email ? UI.escape(contract.email) : '<span style="color:var(--danger)">未填写</span>'}</div></div>
          </div>
          ${contract.remark ? `<div class="result-note" style="margin-bottom:14px;padding:10px 13px">备注：${UI.escape(contract.remark)}</div>` : ''}
          <section class="bill-panel">
            <div class="bill-panel-head">
              <h4>月度账单</h4><span class="sub">共 ${bills.length} 个账期</span>
              <div class="spacer"></div>
              <button class="btn btn-secondary btn-sm" data-drawer-close>关闭</button>
            </div>
            <div class="table-wrap">
              <table class="data">
                <thead><tr><th style="width:90px">账期</th><th class="text-right" style="width:110px">金额</th><th style="width:60px">版本</th><th style="width:90px">状态</th><th style="width:70px">发送</th><th style="width:120px">最近发送</th><th style="text-align:right;min-width:180px">操作</th></tr></thead>
                <tbody>${billRows || '<tr><td colspan="7" class="table-empty">该合同还没有账单，请先导入</td></tr>'}</tbody>
              </table>
            </div>
          </section>
          <section class="bill-panel" style="margin-top:14px">
            <div class="bill-panel-head"><h4>发送记录</h4><span class="sub">最近 6 条</span><div class="spacer"></div><button class="btn-link" data-go-logs>查看全部 ${UI.icon('arrow-right', 13)}</button></div>
            <div class="card-body" style="padding-top:4px;padding-bottom:6px">${logHtml}</div>
          </section>`,
        footer: `
          <button class="btn btn-secondary" data-drawer-close>关闭</button>
          <button class="btn btn-secondary" data-edit-contract>${UI.icon('edit', 14)}编辑合同</button>
          <button class="btn btn-secondary" data-toggle-contract>${UI.icon('power', 14)}${contract.enabled ? '停用合同' : '启用合同'}</button>`
      });
      this.detailDrawer = drawer;
      UI.hydrateIcons(drawer.el);

      drawer.el.querySelectorAll('[data-drawer-close]').forEach(b => b.addEventListener('click', drawer.close));
      drawer.el.querySelector('[data-go-logs]').addEventListener('click', () => { drawer.close(); location.hash = '#/logs'; });
      drawer.el.querySelector('[data-edit-contract]').addEventListener('click', () => { drawer.close(); this.openContractForm(contract); });
      drawer.el.querySelector('[data-toggle-contract]').addEventListener('click', async () => {
        const res2 = await Api.toggleContract(contract.id);
        if (res2.code !== 0) { UI.toast(res2.message, 'error'); return; }
        UI.toast(contract.enabled ? '合同已停用' : '合同已启用', 'success');
        drawer.close();
        this.render(this.view);
        this.openDetail(contractNo);
      });

      const saveEmailBtn = drawer.el.querySelector('#saveQuickEmail');
      if (saveEmailBtn) {
        saveEmailBtn.addEventListener('click', async () => {
          const email = drawer.el.querySelector('#quickEmail').value.trim();
          if (!email) { UI.toast('请输入邮箱地址', 'warning'); return; }
          const res2 = await Api.updateContract(contract.id, { ...contract, email });
          if (res2.code !== 0) { UI.toast(res2.message, 'error'); return; }
          UI.toast('邮箱已保存，可以发送了', 'success');
          drawer.close();
          this.render(this.view);
          this.openDetail(contractNo);
        });
      }

      drawer.el.querySelectorAll('[data-bill-send]').forEach(b => b.addEventListener('click', () => this.openSendDialog(Number(b.dataset.billSend), contractNo)));
      drawer.el.querySelectorAll('[data-bill-edit]').forEach(b => b.addEventListener('click', () => this.openBillForm(b.dataset.billEdit, contractNo)));
      drawer.el.querySelectorAll('[data-bill-version]').forEach(b => b.addEventListener('click', () => this.openVersions(b.dataset.billVersion, contractNo)));
      drawer.el.querySelectorAll('[data-bill-void]').forEach(b => b.addEventListener('click', async () => {
        const confirmed = await UI.confirm({ title: '作废账单', message: '作废后该账单不再参与发送，但历史发送记录会保留。确定继续吗？', confirmText: '作废账单', tone: 'danger' });
        if (!confirmed) return;
        const res2 = await Api.voidBill(b.dataset.billVoid);
        if (res2.code !== 0) { UI.toast(res2.message, 'error'); return; }
        UI.toast('账单已作废', 'success');
        drawer.close();
        this.openDetail(contractNo);
        this.render(this.view);
      }));
    },

    openBillForm(billId, contractNo) {
      const bill = Store.billById(billId);
      if (!bill) return;
      const m = UI.modal({
        title: '编辑账单',
        subtitle: `${bill.contract_no} · 当前 v${bill.version}`,
        body: `<div class="form-grid">
          <div class="field"><label>账期</label><input class="input" id="bfPeriod" value="${UI.escape(bill.period)}" placeholder="YYYY-MM" /></div>
          <div class="field"><label>账单金额</label><input class="input" id="bfAmount" value="${bill.amount === null ? '' : bill.amount}" placeholder="0.00" /></div>
          <div class="field span-2"><label>备注</label><input class="input" id="bfRemark" value="${UI.escape(bill.remark || '')}" placeholder="选填，仅内部可见" /></div>
        </div>
        <div class="result-note" style="margin-top:14px">修改账期会影响“合同号 + 账期”的唯一归档关系；金额补全后，账单会自动恢复为“待发送”。</div>`,
        footer: `<button class="btn btn-secondary" data-close>取消</button><button class="btn btn-primary" id="saveBill">保存修改</button>`
      });
      m.el.querySelector('#saveBill').addEventListener('click', async () => {
        const res = await Api.updateBill(billId, {
          period: m.el.querySelector('#bfPeriod').value.trim(),
          amount: m.el.querySelector('#bfAmount').value.trim(),
          remark: m.el.querySelector('#bfRemark').value.trim()
        });
        if (res.code !== 0) { UI.toast(res.message, 'error'); return; }
        m.close();
        UI.toast('账单已更新', 'success');
        if (this.detailDrawer) this.detailDrawer.close();
        this.render(this.view);
        this.openDetail(contractNo);
      });
    },

    async openVersions(billId, contractNo) {
      const res = await Api.listBillVersions(billId);
      const versions = res.data || [];
      const rows = versions.map(v => `<div class="version-item">
        <div class="version-tag">v${v.version}</div>
        <div class="version-main">
          <div class="vt">${Store.money(v.amount)} · ${UI.escape(v.period)}</div>
          <div class="vm">${UI.escape(v.imported_at)} · ${UI.escape(v.source_file)} / ${UI.escape(v.source_sheet)}${v.note ? ' · ' + UI.escape(v.note) : ''}</div>
        </div>
      </div>`).join('');
      UI.modal({
        title: '账单版本历史',
        subtitle: `合同 ${contractNo}`,
        body: `<div class="version-list">${rows || '<div class="muted">暂无版本记录</div>'}</div>`,
        footer: `<button class="btn btn-secondary" data-close>关闭</button>`
      });
    },

    openSendDialog(billId, contractNo) {
      const bill = Store.billById(billId);
      const contract = Store.contract(contractNo);
      if (!bill || !contract) return;
      if (!contract.email) { UI.toast('合同缺少邮箱，请先补充邮箱', 'error'); return; }
      if (bill.amount === null) { UI.toast('账单金额待补全，暂时不能发送', 'error'); return; }
      const tpl = Store.defaultTemplate();
      const vars = { 客户名: contract.customer_name, 合同号: bill.contract_no, 账期: bill.period, 账单金额: Store.money(bill.amount), 合同数量: 1, 年月日: Store.today() };
      const subject = Store.renderTemplate(tpl?.subject || '', vars);
      const body = Store.renderTemplate(tpl?.body || '', vars);
      const m = UI.modal({
        title: '发送本期账单',
        subtitle: '账期与金额自动读取自账单，无需手工填写',
        size: 'wide',
        body: `
          <div class="mail-preview">
            <div class="mail-preview-head">${UI.icon('mail', 14)} 收件人：${UI.escape(contract.email)}</div>
            <div class="mail-preview-subject">${UI.escape(subject)}</div>
            <div class="mail-preview-body">${UI.escape(body)}</div>
            <div class="mail-preview-head" style="border-top:1px solid var(--line);border-bottom:0">${UI.icon('paperclip', 14)} 附件：${UI.escape(bill.contract_no)}_${UI.escape(bill.period)}_账单.xlsx</div>
          </div>
          <div class="result-note" style="margin-top:14px">本次发送会计入 <strong>${bill.period}</strong> 的发送次数；当前已成功发送 <strong>${Store.sentCount(bill.id)}</strong> 次。</div>`,
        footer: `<button class="btn btn-secondary" data-close>取消</button><button class="btn btn-primary" id="confirmSingleSend">${UI.icon('send', 15)}确认发送</button>`
      });
      m.el.querySelector('#confirmSingleSend').addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        btn.innerHTML = `<span class="spin" style="display:inline-flex">${UI.icon('refresh', 15)}</span>发送中…`;
        const res = await Api.sendSingle(billId);
        if (res.code !== 0) { UI.toast(res.message, 'error'); btn.disabled = false; btn.innerHTML = '确认发送'; return; }
        m.close();
        UI.toast(`已发送至 ${contract.email}，本月次数已更新`, 'success');
        if (this.detailDrawer) this.detailDrawer.close();
        this.render(this.view);
        this.openDetail(contractNo);
      });
    }
  };
})();
