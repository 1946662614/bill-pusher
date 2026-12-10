/* 发送记录 */
(function () {
  window.Pages = window.Pages || {};

  window.Pages.logs = {
    title: '发送记录',
    subtitle: '按账期、合同与状态追溯每一次发送，可查看详情并重发',

    enter() {
      this.q = '';
      this.period = '';
      this.status = '';
      this.type = '';
      this.page = 1;
      this.pageSize = 10;
      this.logs = [];
    },

    async render(view) {
      this.view = view;
      const res = await Api.listLogs({ q: this.q, period: this.period, status: this.status, type: this.type });
      this.logs = res.data || [];
      const total = this.logs.length;
      const start = (this.page - 1) * this.pageSize;
      const rowsData = this.logs.slice(start, start + this.pageSize);
      const success = this.logs.filter(l => l.status === '成功').length;
      const failed = total - success;
      const periodOptions = ['', ...Store.periods()].map(p => `<option value="${p}" ${this.period === p ? 'selected' : ''}>${p || '全部账期'}</option>`).join('');
      const types = ['', '批量发送', '单笔发送', '合并发送', '补发', '重发'];
      const typeOptions = types.map(t => `<option value="${t}" ${this.type === t ? 'selected' : ''}>${t || '全部类型'}</option>`).join('');

      const rows = rowsData.map(l => `<tr>
        <td><div class="cell-main mono" style="font-size:11.5px">${UI.escape(l.sent_at)}</div><div class="cell-sub mono">${UI.escape(l.message_id || '—')}</div></td>
        <td><div class="contract-cell"><span class="cno">${UI.escape(l.contract_no)}</span><span class="cname">${UI.escape(l.customer_name)}</span></div></td>
        <td><span class="mono">${UI.escape(l.period)}</span></td>
        <td><span class="email-text">${UI.escape(l.recipient || '—')}</span></td>
        <td style="max-width:280px"><div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${UI.escape(l.subject)}</div><div class="cell-sub">${l.attachments.length} 个附件${l.error ? ' · <span style="color:var(--danger)">' + UI.escape(l.error) + '</span>' : ''}</div></td>
        <td>${UI.tag(l.type, 'tag-outline')}</td>
        <td>${UI.logStatusTag(l.status)}</td>
        <td>
          <div class="actions">
            <button class="btn-link" data-log="${l.id}">${UI.icon('eye', 13)}详情</button>
            <button class="btn-link" data-resend="${l.id}">${UI.icon('rotate-ccw', 13)}重发</button>
          </div>
        </td>
      </tr>`).join('');

      view.innerHTML = `
        <div class="stagger">
          <div class="row-between" style="margin-bottom:14px">
            <div class="section-head" style="margin:0"><h2>发送流水</h2><span class="sub">共 ${total} 条记录</span></div>
            <div class="row">
              <button class="btn btn-secondary" id="exportLogs">${UI.icon('download', 15)}导出</button>
              <button class="btn btn-primary" data-go="send">${UI.icon('send', 15)}去发送</button>
            </div>
          </div>

          <div class="kpi-grid" style="grid-template-columns:repeat(3,minmax(0,1fr))">
            <div class="kpi-card"><div class="kpi-label">${UI.icon('list-checks', 14)}发送记录</div><div class="kpi-value">${total}</div><div class="kpi-foot">含单发、批量、补发与重发</div></div>
            <div class="kpi-card ok"><div class="kpi-label">${UI.icon('check-circle', 14)}成功</div><div class="kpi-value">${success}</div><div class="kpi-foot">成功才计入月度发送次数</div></div>
            <div class="kpi-card alert"><div class="kpi-label">${UI.icon('x-circle', 14)}失败</div><div class="kpi-value">${failed}</div><div class="kpi-foot">可查看原因并重发</div></div>
          </div>

          <section class="card">
            <div class="filter-bar">
              <div class="search-box">${UI.icon('search', 15)}<input class="input" id="logSearch" placeholder="搜索合同号 / 客户 / 收件人 / 标题" value="${UI.escape(this.q)}" /></div>
              <select class="select" id="logPeriod">${periodOptions}</select>
              <select class="select" id="logStatus">
                <option value="">全部状态</option>
                <option value="成功" ${this.status === '成功' ? 'selected' : ''}>成功</option>
                <option value="失败" ${this.status === '失败' ? 'selected' : ''}>失败</option>
              </select>
              <select class="select" id="logType">${typeOptions}</select>
            </div>
            <div class="table-wrap">
              <table class="data">
                <thead><tr><th style="min-width:160px">发送时间</th><th style="min-width:150px">合同 / 客户</th><th style="width:80px">账期</th><th style="min-width:170px">收件人</th><th style="min-width:240px">邮件</th><th style="width:90px">类型</th><th style="width:70px">状态</th><th style="text-align:right;width:140px">操作</th></tr></thead>
                <tbody>${rows || `<tr><td colspan="8" class="table-empty">${UI.emptyState('inbox', '没有匹配的发送记录', '调整筛选条件，或先到月度发送中心发送账单')}</td></tr>`}</tbody>
              </table>
            </div>
            ${UI.pager(total, this.page, this.pageSize, `共 ${total} 条记录`)}
          </section>
        </div>`;
      UI.hydrateIcons(view);

      view.querySelector('#logSearch').addEventListener('input', UI.debounce((e) => { this.q = e.target.value; this.page = 1; this.render(view); }, 260));
      view.querySelector('#logPeriod').addEventListener('change', (e) => { this.period = e.target.value; this.page = 1; this.render(view); });
      view.querySelector('#logStatus').addEventListener('change', (e) => { this.status = e.target.value; this.page = 1; this.render(view); });
      view.querySelector('#logType').addEventListener('change', (e) => { this.type = e.target.value; this.page = 1; this.render(view); });
      view.querySelectorAll('[data-go]').forEach(el => el.addEventListener('click', () => { location.hash = '#/' + el.dataset.go; }));
      view.querySelectorAll('[data-page]').forEach(btn => btn.addEventListener('click', () => { this.page = Number(btn.dataset.page); this.render(view); }));
      view.querySelectorAll('[data-log]').forEach(btn => btn.addEventListener('click', () => this.showDetail(btn.dataset.log)));
      view.querySelectorAll('[data-resend]').forEach(btn => btn.addEventListener('click', () => this.resend(btn.dataset.resend)));
      view.querySelector('#exportLogs').addEventListener('click', () => {
        UI.downloadCsv('发送记录.csv', ['发送时间', '合同号', '客户名', '账期', '收件人', '邮件标题', '类型', '状态', '失败原因', 'MessageId'], this.logs.map(l => [l.sent_at, l.contract_no, l.customer_name, l.period, l.recipient, l.subject, l.type, l.status, l.error, l.message_id]));
        UI.toast('发送记录已导出', 'success');
      });
    },

    showDetail(id) {
      const l = this.logs.find(x => x.id === Number(id));
      if (!l) return;
      const m = UI.modal({
        title: '发送详情',
        subtitle: `${l.contract_no} · ${l.sent_at}`,
        size: 'wide',
        body: `
          <div class="mail-preview">
            <div class="mail-preview-head">${UI.icon('mail', 14)} ${UI.escape(l.recipient)}</div>
            <div class="mail-preview-subject">${UI.escape(l.subject)}</div>
            <div class="mail-preview-body">${UI.escape(l.body)}</div>
            <div class="mail-preview-head" style="border-top:1px solid var(--line);border-bottom:0">${UI.icon('paperclip', 14)} ${l.attachments.map(a => UI.escape(a)).join('、')}</div>
          </div>
          <div class="card" style="margin-top:14px">
            <div class="card-body">
              <div class="log-meta-grid">
                <div><span class="k">发送状态：</span><span class="v">${UI.logStatusTag(l.status)}</span></div>
                <div><span class="k">发送类型：</span><span class="v">${UI.escape(l.type)}</span></div>
                <div><span class="k">账期：</span><span class="v mono">${l.period}</span></div>
                <div><span class="k">账单 ID：</span><span class="v mono">#${l.bill_id}</span></div>
                <div><span class="k">MessageId：</span><span class="v mono" style="word-break:break-all">${UI.escape(l.message_id || '—')}</span></div>
                <div><span class="k">发送时间：</span><span class="v">${UI.escape(l.sent_at)}</span></div>
              </div>
              ${l.error ? `<div class="eligible-banner" style="margin-top:12px;border-color:#f0cfcb;background:#fffafa;color:var(--danger)">${UI.icon('alert-circle', 16)}<div>${UI.escape(l.error)}</div></div>` : ''}
            </div>
          </div>`,
        footer: `<button class="btn btn-secondary" data-close>关闭</button><button class="btn btn-primary" id="detailResend">${UI.icon('rotate-ccw', 14)}重发此账单</button>`
      });
      m.el.querySelector('#detailResend').addEventListener('click', () => { m.close(); this.resend(id); });
    },

    async resend(id) {
      const l = this.logs.find(x => x.id === Number(id));
      if (!l) return;
      const confirmed = await UI.confirm({
        title: '重发账单',
        message: `将再次发送 <strong>${UI.escape(l.contract_no)}</strong> 的 <strong>${l.period}</strong> 账单至 ${UI.escape(l.recipient)}。成功后会累计本月发送次数。`,
        confirmText: '确认重发'
      });
      if (!confirmed) return;
      const res = await Api.resendLog(id);
      if (res.code !== 0) { UI.toast(res.message, 'error'); return; }
      UI.toast('重发成功，发送次数已累计', 'success');
      this.render(this.view);
    }
  };
})();
