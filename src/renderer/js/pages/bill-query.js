/* 账单查询 · 按账期核对有账单 / 缺账单 */
(function () {
  window.Pages = window.Pages || {};

  function emailCell(c) {
    if (!c.email) return `<span class="email-empty">${UI.icon('alert-circle', 13)}缺邮箱</span>`;
    return `<span class="email-text">${UI.escape(c.email)}</span>`;
  }

  function billFlag(c) {
    if (!c.bill) return `<span class="bill-flag missing"><i></i>未导入</span>`;
    return `<span class="bill-flag ok"><i></i>已导入</span><span class="cell-sub">v${c.bill.version}</span>`;
  }

  window.Pages['bill-query'] = {
    title: '账单查询',
    subtitle: '按账期核对哪些合同已有账单、哪些还缺账单，缺账单与缺邮箱优先展示',

    enter(query) {
      this.period = (query && query.period) || Store.currentPeriod();
      this.q = '';
      this.billFilter = '';
      this.emailFilter = '';
      this.sendFilter = '';
      this.page = 1;
      this.pageSize = 12;
      this.all = [];
      Store.setPeriod(this.period);
    },

    async render(view) {
      this.view = view;
      const res = await Api.listContracts({ period: this.period });
      this.all = res.data || [];

      const total = this.all.length;
      const hasBill = this.all.filter(c => !!c.bill).length;
      const noBill = total - hasBill;
      const noEmail = this.all.filter(c => !c.email).length;
      const sentCount = this.all.filter(c => c.month_send_count > 0).length;
      const rate = total ? Math.round((hasBill / total) * 100) : 0;

      const q = this.q.trim().toLowerCase();
      let list = this.all.filter(c => {
        if (q) {
          const hit = String(c.contract_no || '').toLowerCase().includes(q) ||
            String(c.customer_name || '').toLowerCase().includes(q) ||
            String(c.email || '').toLowerCase().includes(q);
          if (!hit) return false;
        }
        if (this.billFilter === 'has' && !c.bill) return false;
        if (this.billFilter === 'none' && c.bill) return false;
        if (this.emailFilter === 'has' && !c.email) return false;
        if (this.emailFilter === 'none' && c.email) return false;
        if (this.sendFilter === 'sent' && !(c.month_send_count > 0)) return false;
        if (this.sendFilter === 'unsent' && c.month_send_count > 0) return false;
        return true;
      });

      // 缺账单 → 缺邮箱 → 正常，问题项优先
      const rank = c => (c.bill ? (c.email ? 2 : 1) : 0);
      list = list.slice().sort((a, b) => rank(a) - rank(b) || String(a.contract_no).localeCompare(String(b.contract_no), 'zh-CN'));

      const totalFiltered = list.length;
      const start = (this.page - 1) * this.pageSize;
      const rowsData = list.slice(start, start + this.pageSize);

      const rows = rowsData.map(c => {
        const last = Store.lastSent(c.contract_no, this.period);
        return `<tr class="${c.bill ? '' : 'row-missing'}">
          <td>
            <div class="contract-cell" data-detail="${UI.escape(c.contract_no)}" style="cursor:pointer" title="查看该合同的月度账单">
              <span class="cno">${UI.escape(c.contract_no)}</span>
              <span class="cname">${UI.escape(c.customer_name)}</span>
            </div>
          </td>
          <td>${emailCell(c)}</td>
          <td>${billFlag(c)}</td>
          <td class="text-right num" style="color:${c.bill ? 'var(--accent)' : 'var(--mute)'};font-size:13px">${c.bill ? Store.money(c.bill.amount) : '—'}</td>
          <td>${c.bill ? UI.statusTag(c.bill.status) : UI.statusTag('无本期账单')}</td>
          <td>
            <div class="cell-main num">${c.month_send_count} <span class="muted" style="font-size:10.5px;font-family:var(--font-body)">次</span></div>
            <div class="cell-sub">${last ? UI.escape(String(last.sent_at).slice(5, 16)) : '尚未发送'}</div>
          </td>
          <td>
            <div class="actions" style="justify-content:flex-end">
              <button class="btn-link" data-detail="${UI.escape(c.contract_no)}">${UI.icon('eye', 13)}查看</button>
            </div>
          </td>
        </tr>`;
      }).join('');

      const periodOptions = Store.periods().map(p => `<option value="${p}" ${p === this.period ? 'selected' : ''}>${p}</option>`).join('');

      view.innerHTML = `
        <div class="stagger page-fixed">
          <div class="row-between" style="margin-bottom:14px">
            <div class="section-head" style="margin:0">
              <h2>账单核对</h2>
              <span class="sub">账期 ${UI.escape(this.period)} · 命中 ${totalFiltered} 个合同 · 缺账单优先</span>
            </div>
            <div class="row">
              <button class="btn btn-secondary" id="exportQuery">${UI.icon('download', 15)}导出核对表</button>
            </div>
          </div>

          <div class="send-stats">
            <div class="send-stat clickable ${!this.billFilter && !this.emailFilter && !this.sendFilter ? 'active' : ''}" data-quick="all">
              <div class="ss-icon">${UI.icon('users', 17)}</div>
              <div><div class="ss-value">${total}</div><div class="ss-label">合同总数</div></div>
            </div>
            <div class="send-stat ok clickable ${this.billFilter === 'has' ? 'active' : ''}" data-quick="has">
              <div class="ss-icon">${UI.icon('check-circle', 17)}</div>
              <div><div class="ss-value">${hasBill}</div><div class="ss-label">已有账单</div></div>
            </div>
            <div class="send-stat warn clickable ${this.billFilter === 'none' ? 'active' : ''}" data-quick="none">
              <div class="ss-icon">${UI.icon('alert-circle', 17)}</div>
              <div><div class="ss-value">${noBill}</div><div class="ss-label">缺少账单</div></div>
            </div>
            <div class="send-stat danger clickable ${this.emailFilter === 'none' ? 'active' : ''}" data-quick="email-none">
              <div class="ss-icon">${UI.icon('mail', 17)}</div>
              <div><div class="ss-value">${noEmail}</div><div class="ss-label">缺邮箱</div></div>
            </div>
          </div>

          <div class="bill-coverage">
            <div class="bc-main">
              <div class="bc-title">${UI.escape(this.period)} 账单覆盖情况</div>
              <div class="bc-bar"><span style="width:${rate}%"></span></div>
              <div class="bc-meta">
                <span>已有账单 ${hasBill}</span><span>缺少账单 ${noBill}</span><span>本月已发送 ${sentCount}</span>
              </div>
            </div>
            <div class="bc-rate"><strong>${rate}%</strong><span>覆盖率</span></div>
          </div>

          <section class="card">
            <div class="filter-bar">
              <div class="search-box">${UI.icon('search', 15)}<input class="input" id="bqSearch" placeholder="搜索合同号 / 客户名 / 邮箱" value="${UI.escape(this.q)}" /></div>
              <select class="select" id="bqPeriod" style="width:130px">${periodOptions}</select>
              <select class="select" id="bqBill">
                <option value="">全部账单状态</option>
                <option value="has" ${this.billFilter === 'has' ? 'selected' : ''}>已有账单</option>
                <option value="none" ${this.billFilter === 'none' ? 'selected' : ''}>缺少账单</option>
              </select>
              <select class="select" id="bqEmail">
                <option value="">全部邮箱状态</option>
                <option value="has" ${this.emailFilter === 'has' ? 'selected' : ''}>已有邮箱</option>
                <option value="none" ${this.emailFilter === 'none' ? 'selected' : ''}>缺邮箱</option>
              </select>
              <select class="select" id="bqSend">
                <option value="">全部发送情况</option>
                <option value="sent" ${this.sendFilter === 'sent' ? 'selected' : ''}>本月已发送</option>
                <option value="unsent" ${this.sendFilter === 'unsent' ? 'selected' : ''}>本月未发送</option>
              </select>
            </div>
            <div class="table-wrap">
              <table class="data">
                <thead><tr>
                  <th style="min-width:170px">合同 / 客户</th><th style="min-width:180px">收件邮箱</th><th style="width:110px">账单</th>
                  <th class="text-right" style="width:120px">金额</th><th style="width:100px">账单状态</th><th style="width:120px">本月发送</th>
                  <th style="text-align:right;width:90px">操作</th>
                </tr></thead>
                <tbody>${rows || `<tr><td colspan="7" class="table-empty">${UI.emptyState('search', '没有匹配的合同', '调整筛选条件，或先导入本期账单')}</td></tr>`}</tbody>
              </table>
            </div>
            ${UI.pager(totalFiltered, this.page, this.pageSize, `共 ${totalFiltered} 个合同`)}
          </section>
        </div>`;
      UI.hydrateIcons(view);

      view.querySelector('#bqSearch').addEventListener('input', UI.debounce((e) => {
        this.q = e.target.value; this.page = 1; this.render(view);
      }, 260));
      view.querySelector('#bqPeriod').addEventListener('change', (e) => {
        this.period = e.target.value;
        Store.setPeriod(this.period);
        if (window.App) window.App.updateChrome();
        this.page = 1;
        this.render(view);
      });
      view.querySelector('#bqBill').addEventListener('change', (e) => { this.billFilter = e.target.value; this.page = 1; this.render(view); });
      view.querySelector('#bqEmail').addEventListener('change', (e) => { this.emailFilter = e.target.value; this.page = 1; this.render(view); });
      view.querySelector('#bqSend').addEventListener('change', (e) => { this.sendFilter = e.target.value; this.page = 1; this.render(view); });
      view.querySelectorAll('[data-quick]').forEach(el => el.addEventListener('click', () => {
        const quick = el.dataset.quick;
        if (quick === 'all') {
          this.billFilter = ''; this.emailFilter = ''; this.sendFilter = '';
        } else if (quick === 'email-none') {
          this.emailFilter = this.emailFilter === 'none' ? '' : 'none';
        } else {
          this.billFilter = this.billFilter === quick ? '' : quick;
        }
        this.page = 1;
        this.render(view);
      }));
      view.querySelectorAll('[data-page]').forEach(btn => btn.addEventListener('click', () => {
        this.page = Number(btn.dataset.page);
        this.render(view);
      }));
      view.querySelectorAll('[data-detail]').forEach(el => el.addEventListener('click', () => {
        location.hash = '#/contracts?no=' + encodeURIComponent(el.dataset.detail);
      }));
      view.querySelector('#exportQuery').addEventListener('click', () => {
        UI.downloadCsv(`账单核对_${this.period}.csv`,
          ['合同号', '客户名', '邮箱', '账期', '是否有账单', '账单金额', '账单状态', '本月发送次数'],
          list.map(c => [
            c.contract_no,
            c.customer_name,
            c.email || '缺邮箱',
            this.period,
            c.bill ? '有账单' : '缺账单',
            c.bill && c.bill.amount !== null ? c.bill.amount : '',
            c.bill ? c.bill.status : '无本期账单',
            c.month_send_count
          ]));
        UI.toast(`已导出 ${list.length} 条核对记录`, 'success');
      });
    }
  };
})();
