/* 导入记录 */
(function () {
  window.Pages = window.Pages || {};

  window.Pages['import-records'] = {
    title: '导入记录',
    subtitle: '每次导入的批次、文件与异常明细均可追溯',

    enter() {
      this.q = '';
      this.page = 1;
      this.pageSize = 8;
      this.batches = [];
    },

    async render(view) {
      this.view = view;
      const res = await Api.listImportBatches();
      this.batches = res.data || [];
      const q = this.q.trim().toLowerCase();
      const list = this.batches.filter(b => !q || b.batch_no.toLowerCase().includes(q) || (b.operator || '').toLowerCase().includes(q) || String(b.imported_at).includes(q));
      const total = list.length;
      const start = (this.page - 1) * this.pageSize;
      const pageRows = list.slice(start, start + this.pageSize);
      const totalNew = this.batches.reduce((sum, b) => sum + b.new_contracts, 0);
      const totalUpdated = this.batches.reduce((sum, b) => sum + b.updated_bills, 0);
      const totalFailed = this.batches.reduce((sum, b) => sum + b.failed_count, 0);

      const rows = pageRows.map(b => `
        <tr>
          <td><div class="cell-main mono" style="font-size:11.8px;color:var(--primary)">${UI.escape(b.batch_no)}</div><div class="cell-sub">${UI.escape(b.operator || '')}</div></td>
          <td><div class="cell-main">${UI.escape(b.imported_at)}</div><div class="cell-sub">${b.file_count} 个文件 · ${b.sheet_count} 个 Sheet</div></td>
          <td class="num">${b.success_count} <span class="muted" style="font-family:var(--font-body)">/ ${b.sheet_count}</span></td>
          <td class="num" style="color:var(--primary)">${b.new_contracts}</td>
          <td class="num">${b.updated_bills}</td>
          <td>${b.failed_count ? UI.tag(b.failed_count + ' 条异常', 'tag-warning') : UI.tag('全部成功', 'tag-success')}</td>
          <td>
            <div class="actions">
              <button class="btn-link" data-view="${b.id}">${UI.icon('eye', 13)}明细</button>
              <button class="btn-link" data-export="${b.id}">${UI.icon('download', 13)}导出</button>
              <button class="btn-link" style="color:var(--danger)" data-undo="${b.id}" ${b.failed_count === b.sheet_count ? 'disabled' : ''}>撤销</button>
            </div>
          </td>
        </tr>`).join('');

      view.innerHTML = `
        <div class="stagger">
          <div class="row-between" style="margin-bottom:14px">
            <div class="section-head" style="margin:0"><h2>导入批次</h2><span class="sub">共 ${this.batches.length} 次导入</span></div>
            <button class="btn btn-primary" data-go="import">${UI.icon('upload', 15)}新建导入</button>
          </div>
          <div class="kpi-grid" style="grid-template-columns:repeat(3,minmax(0,1fr))">
            <div class="kpi-card"><div class="kpi-label">${UI.icon('file-text', 14)}累计批次</div><div class="kpi-value">${this.batches.length}</div><div class="kpi-foot">每次导入形成独立批次</div></div>
            <div class="kpi-card ok"><div class="kpi-label">${UI.icon('users', 14)}自动新建合同</div><div class="kpi-value">${totalNew}</div><div class="kpi-foot">导入时合同库不存在</div></div>
            <div class="kpi-card warn"><div class="kpi-label">${UI.icon('alert-triangle', 14)}异常 Sheet</div><div class="kpi-value">${totalFailed}</div><div class="kpi-foot">可在导入预览时修正</div></div>
          </div>
          <section class="card">
            <div class="filter-bar">
              <div class="search-box">${UI.icon('search', 15)}<input class="input" id="recordSearch" placeholder="搜索批次号 / 时间 / 操作人" value="${UI.escape(this.q)}" /></div>
              <div class="spacer"></div>
              <span class="sub" style="font-size:11.5px">累计更新账单 ${totalUpdated} 条</span>
            </div>
            <div class="table-wrap">
              <table class="data">
                <thead><tr><th>批次号</th><th>导入时间</th><th>成功 / Sheet</th><th>新建合同</th><th>更新账单</th><th>异常</th><th style="text-align:right">操作</th></tr></thead>
                <tbody>${rows || `<tr><td colspan="7" class="table-empty">${UI.emptyState('inbox', '没有导入记录', '导入账单后，这里会保留每次导入明细')}</td></tr>`}</tbody>
              </table>
            </div>
            ${UI.pager(total, this.page, this.pageSize, `共 ${total} 个批次`)}
          </section>
        </div>`;
      UI.hydrateIcons(view);

      view.querySelector('#recordSearch').addEventListener('input', UI.debounce((e) => {
        this.q = e.target.value;
        this.page = 1;
        this.render(view);
      }, 260));
      view.querySelectorAll('[data-go]').forEach(el => el.addEventListener('click', () => { location.hash = '#/' + el.dataset.go; }));
      view.querySelectorAll('[data-page]').forEach(btn => btn.addEventListener('click', () => {
        this.page = Number(btn.dataset.page);
        this.render(view);
      }));
      view.querySelectorAll('[data-view]').forEach(btn => btn.addEventListener('click', () => this.showDetail(btn.dataset.view)));
      view.querySelectorAll('[data-export]').forEach(btn => btn.addEventListener('click', () => this.exportBatch(btn.dataset.export)));
      view.querySelectorAll('[data-undo]').forEach(btn => btn.addEventListener('click', () => this.undo(btn.dataset.undo)));
    },

    showDetail(id) {
      const b = this.batches.find(x => x.id === Number(id));
      if (!b) return;
      const rows = b.rows.map(r => `<tr>
        <td style="font-size:11.5px">${UI.escape(r.file)}<div class="cell-sub">${UI.escape(r.sheet)}</div></td>
        <td class="mono" style="font-size:11.5px">${UI.escape(r.contract_no)}</td>
        <td>${UI.escape(r.customer_name)}</td>
        <td class="mono">${UI.escape(r.period || '—')}</td>
        <td class="text-right num">${Store.money(r.amount)}</td>
        <td>${UI.tag(r.result, r.result.includes('失败') ? 'tag-danger' : (r.result.includes('待补全') ? 'tag-accent' : 'tag-success'))}</td>
      </tr>`).join('');
      UI.modal({
        title: '导入批次明细',
        subtitle: `${b.batch_no} · ${b.imported_at}`,
        size: 'xwide',
        body: `
          <div class="preview-summary">
            <span class="summary-pill info">${b.file_count} 个文件</span>
            <span class="summary-pill">${b.sheet_count} 个 Sheet</span>
            <span class="summary-pill ok">成功 ${b.success_count}</span>
            <span class="summary-pill warn">异常 ${b.failed_count}</span>
            <span class="summary-pill">新建合同 ${b.new_contracts}</span>
            <span class="summary-pill">更新账单 ${b.updated_bills}</span>
          </div>
          <div class="table-wrap" style="border:1px solid var(--line);border-radius:9px">
            <table class="data">
              <thead><tr><th>文件 / Sheet</th><th>合同号</th><th>客户名</th><th>账期</th><th class="text-right">金额</th><th>结果</th></tr></thead>
              <tbody>${rows || '<tr><td colspan="6" class="table-empty">无明细</td></tr>'}</tbody>
            </table>
          </div>`,
        footer: `<button class="btn btn-secondary" data-close>关闭</button>`
      });
    },

    exportBatch(id) {
      const b = this.batches.find(x => x.id === Number(id));
      if (!b) return;
      UI.downloadCsv(`${b.batch_no}_导入明细.csv`, ['文件', 'Sheet', '合同号', '客户名', '账期', '金额', '结果'], b.rows.map(r => [r.file, r.sheet, r.contract_no, r.customer_name, r.period, r.amount, r.result]));
      UI.toast('导入明细已导出', 'success');
    },

    async undo(id) {
      const b = this.batches.find(x => x.id === Number(id));
      if (!b) return;
      const confirmed = await UI.confirm({
        title: '撤销本次导入',
        message: `将删除批次 <strong>${UI.escape(b.batch_no)}</strong> 新增/更新的账单，并清理本批次自动创建且无账单的合同。已产生发送记录的批次无法撤销。`,
        confirmText: '确认撤销',
        tone: 'danger'
      });
      if (!confirmed) return;
      const res = await Api.undoImportBatch(id);
      if (res.code !== 0) { UI.toast(res.message, 'error'); return; }
      UI.toast('已撤销该导入批次', 'success');
      this.render(this.view);
    }
  };
})();
