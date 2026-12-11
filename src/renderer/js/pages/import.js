/* 账单导入 */
(function () {
  window.Pages = window.Pages || {};

  function baseName(filePath) {
    const text = String(filePath || '');
    const index = Math.max(text.lastIndexOf('/'), text.lastIndexOf('\\'));
    return index >= 0 ? text.slice(index + 1) : text;
  }

  function stepper(step) {
    const item = (n, label) => `<div class="step ${step === n ? 'active' : ''} ${step > n ? 'done' : ''}"><span class="step-no">${step > n ? UI.icon('check', 13) : n}</span><span>${label}</span></div>`;
    return `<div class="stepper">${item(1, '选择账单文件')}<span class="step-line"></span>${item(2, '解析并校对')}<span class="step-line"></span>${item(3, '确认导入结果')}</div>`;
  }

  function statusCell(row) {
    if (!row.period) return '<span class="tag tag-danger">缺账期</span>';
    if (row.status === 'conflict') return '<span class="tag tag-danger">同批次重复</span>';
    if (row.amount === null || row.amount === '') return '<span class="tag tag-accent">缺金额</span>';
    if (row.status === 'missing_period') return '<span class="tag tag-danger">缺账期</span>';
    if (row.is_update) return '<span class="tag tag-warning">覆盖更新</span>';
    if (row.is_new_contract) return '<span class="tag tag-info">新建合同</span>';
    return '<span class="tag tag-success">可导入</span>';
  }

  window.Pages.import = {
    title: '账单导入',
    subtitle: '支持多文件、多 Sheet，自动解析合同号、账期与金额',

    enter() {
      this.step = 1;
      this.files = [];
      this.rows = [];
      this.result = null;
      this.loading = false;
    },

    async render(view) {
      this.view = view;
      if (this.step === 2) return this.renderPreview(view);
      if (this.step === 3) return this.renderResult(view);
      return this.renderSelect(view);
    },

    renderSelect(view) {
      const files = this.files || [];
      const fileHtml = files.map((filePath, i) => `
        <div class="file-pill">
          <div class="file-icon">${UI.icon('file', 16)}</div>
          <div><div class="file-name">${UI.escape(baseName(filePath))}</div><div class="file-meta">待解析 · 支持多个 Sheet</div></div>
          <div class="spacer"></div>
          <button class="icon-btn danger" data-remove-file="${i}" title="移除">${UI.icon('x', 15)}</button>
        </div>`).join('');

      view.innerHTML = `
        <div class="stagger">
          ${stepper(1)}
          <section class="card">
            <div class="card-head">
              <h3>选择账单文件</h3>
              <span class="sub">Excel 文件可多选；每个 Sheet 将单独解析</span>
              <div class="spacer"></div>
              <span class="tag tag-outline no-dot">自动解析</span>
            </div>
            <div class="card-body">
              <div class="dropzone" id="dropzone">
                <div class="dz-icon">${UI.icon('upload', 24)}</div>
                <h3>点击选择，或将 Excel 拖拽到这里</h3>
                <p>支持 .xlsx / .xls；可一次导入多个文件、多个 Sheet</p>
              </div>
              ${fileHtml ? `<div class="file-list">${fileHtml}</div>` : ''}
              <div class="result-note" style="margin-top:14px">
                <strong>解析规则：</strong>合同号读取 A4；客户名优先 A7、回退 A5；账期/金额按“账期、账单月份、合计、应收金额”等关键词自动识别。识别不到的项可在下一步手工修正。
              </div>
            </div>
            <div class="card-foot">
              <button class="btn btn-secondary" id="clearFiles" ${files.length ? '' : 'disabled'}>清空文件</button>
              <button class="btn btn-primary" id="startParse" ${files.length ? '' : 'disabled'}>${UI.icon('arrow-right', 15)}开始解析</button>
            </div>
          </section>
        </div>`;
      UI.hydrateIcons(view);

      const dropzone = view.querySelector('#dropzone');
      dropzone.addEventListener('click', async () => {
        const res = await Api.selectImportFiles();
        if (res.code !== 0) {
          UI.toast(res.message, 'error');
          return;
        }
        const paths = res.data || [];
        if (!paths.length) return;
        paths.forEach(p => {
          if (!this.files.includes(p)) this.files.push(p);
        });
        this.render(view);
      });
      dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('dragover'); });
      dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
      dropzone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropzone.classList.remove('dragover');
        const dropped = Array.from(e.dataTransfer.files || []);
        const paths = dropped.map(f => f.path).filter(Boolean);
        if (!paths.length) {
          UI.toast('请点击选择文件', 'warning');
          return;
        }
        paths.filter(p => /\.(xlsx|xls)$/i.test(p)).forEach(p => {
          if (!this.files.includes(p)) this.files.push(p);
        });
        this.render(view);
      });
      view.querySelectorAll('[data-remove-file]').forEach(btn => {
        btn.addEventListener('click', () => {
          this.files.splice(Number(btn.dataset.removeFile), 1);
          this.render(view);
        });
      });
      view.querySelector('#clearFiles').addEventListener('click', () => {
        this.files = [];
        this.render(view);
      });
      view.querySelector('#startParse').addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        btn.innerHTML = `<span class="spin" style="display:inline-flex">${UI.icon('refresh', 15)}</span>解析中…`;
        const res = await Api.parseImportFiles(this.files);
        if (res.code !== 0) {
          UI.toast(res.message, 'error');
          btn.disabled = false;
          btn.innerHTML = '开始解析';
          return;
        }
        this.rows = res.data.rows;
        this.step = 2;
        this.render(view);
      });
    },

    renderPreview(view) {
      const rows = this.rows || [];
      const okCount = rows.filter(r => r.period && r.amount !== null).length;
      const warnCount = rows.length - okCount;
      const newCount = rows.filter(r => r.is_new_contract).length;
      const updateCount = rows.filter(r => r.is_update).length;
      const includedCount = rows.filter(r => r.include).length;

      const rowsHtml = rows.map((r, i) => {
        const mismatch = !r.is_new_contract && Store.contract(r.contract_no) && Store.contract(r.contract_no).customer_name !== r.customer_name;
        return `<tr data-row="${r.key}" style="${r.include ? '' : 'opacity:.45'}">
          <td><label class="checkbox"><input type="checkbox" data-include="${r.key}" ${r.include ? 'checked' : ''}></label></td>
          <td><div class="cell-main" style="font-family:var(--font-mono);font-size:11.5px">${UI.escape(r.contract_no)}</div><div class="cell-sub">${UI.escape(r.file)} · ${UI.escape(r.sheet)}</div></td>
          <td><div class="cell-main">${UI.escape(r.customer_name)}</div>${mismatch ? '<div class="cell-sub" style="color:var(--warning)">与合同库客户名不一致</div>' : ''}</td>
          <td><input class="editable-input" data-field="period" data-key="${r.key}" value="${UI.escape(r.period)}" placeholder="YYYY-MM" /></td>
          <td class="text-right"><input class="editable-input amount" data-field="amount" data-key="${r.key}" value="${r.amount === null ? '' : r.amount}" placeholder="金额" /></td>
          <td>${statusCell(r)}<div class="cell-sub" style="max-width:230px">${UI.escape(r.note || '')}</div></td>
          <td class="text-right"><button class="icon-btn danger" data-drop="${r.key}" title="移除">${UI.icon('x', 15)}</button></td>
        </tr>`;
      }).join('');

      view.innerHTML = `
        <div class="stagger page-fixed">
          ${stepper(2)}
          <section class="card">
            <div class="card-head">
              <h3>解析结果校对</h3>
              <span class="sub">可直接修改账期和金额，缺账期的记录无法导入</span>
              <div class="spacer"></div>
              <span class="tag tag-outline no-dot">${this.files.length} 个文件</span>
            </div>
            <div class="card-body" style="padding-bottom:10px">
              <div class="preview-summary">
                <span class="summary-pill info">共解析 <b>${rows.length}</b> 个 Sheet</span>
                <span class="summary-pill ok">信息完整 <b>${okCount}</b></span>
                <span class="summary-pill warn">需修正 <b>${warnCount}</b></span>
                <span class="summary-pill">将新建合同 <b>${newCount}</b></span>
                <span class="summary-pill">覆盖更新 <b>${updateCount}</b></span>
              </div>
            </div>
            <div class="table-wrap">
              <table class="data">
                <thead><tr>
                  <th style="width:40px"></th><th style="min-width:210px">合同 / 来源</th><th style="min-width:150px">客户名</th>
                  <th style="width:110px">账期</th><th style="width:120px" class="text-right">金额</th><th style="min-width:190px">解析状态</th><th style="width:50px"></th>
                </tr></thead>
                <tbody>${rowsHtml || `<tr><td colspan="7" class="table-empty">没有可导入的记录</td></tr>`}</tbody>
              </table>
            </div>
            <div class="card-foot">
              <span class="sub" style="margin-right:auto;font-size:11.5px">已勾选 ${includedCount} 条 · 缺账期的记录不会写入</span>
              <button class="btn btn-secondary" id="backSelect">${UI.icon('arrow-left', 14)}重新选择</button>
              <button class="btn btn-primary" id="confirmImport">${UI.icon('check', 15)}确认导入（${includedCount}）</button>
            </div>
          </section>
        </div>`;
      UI.hydrateIcons(view);

      view.querySelectorAll('[data-include]').forEach(cb => {
        cb.addEventListener('change', () => {
          const row = this.rows.find(r => r.key === cb.dataset.include);
          if (row) row.include = cb.checked;
          this.render(view);
        });
      });
      view.querySelectorAll('[data-field]').forEach(input => {
        input.addEventListener('change', () => {
          const row = this.rows.find(r => r.key === input.dataset.key);
          if (!row) return;
          if (input.dataset.field === 'period') row.period = input.value.trim();
          if (input.dataset.field === 'amount') row.amount = input.value.trim() === '' ? null : Number(input.value);
          if (row.period) row.status = 'ok';
          this.render(view);
        });
      });
      view.querySelectorAll('[data-drop]').forEach(btn => {
        btn.addEventListener('click', () => {
          this.rows = this.rows.filter(r => r.key !== btn.dataset.drop);
          this.render(view);
        });
      });
      view.querySelector('#backSelect').addEventListener('click', () => {
        this.step = 1;
        this.render(view);
      });
      view.querySelector('#confirmImport').addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        btn.innerHTML = `<span class="spin" style="display:inline-flex">${UI.icon('refresh', 15)}</span>写入中…`;
        const res = await Api.commitImport(this.rows);
        if (res.code !== 0) {
          UI.toast(res.message, 'error');
          btn.disabled = false;
          btn.innerHTML = '确认导入';
          return;
        }
        this.result = res.data;
        this.step = 3;
        this.render(view);
        UI.toast(`导入完成：新增 ${res.data.summary.new_bills} 条、更新 ${res.data.summary.updated_bills} 条`, 'success');
      });
    },

    renderResult(view) {
      const { batch, summary } = this.result;
      const created = summary.created || [];
      view.innerHTML = `
        <div class="stagger">
          ${stepper(3)}
          <section class="card">
            <div class="card-head">
              <h3>导入完成</h3>
              <span class="sub">${batch.batch_no} · ${batch.imported_at}</span>
              <div class="spacer"></div>
              <span class="tag tag-success">已写入本地数据库</span>
            </div>
            <div class="card-body">
              <div class="result-grid">
                <div class="result-card ok"><div class="rv">${summary.new_bills}</div><div class="rl">新增账单</div></div>
                <div class="result-card"><div class="rv" style="color:var(--primary)">${summary.updated_bills}</div><div class="rl">覆盖更新</div></div>
                <div class="result-card warn"><div class="rv">${summary.new_contracts}</div><div class="rl">自动新建合同</div></div>
                <div class="result-card"><div class="rv" style="color:${summary.failed ? 'var(--danger)' : 'var(--mute)'}">${summary.failed}</div><div class="rl">未导入 / 异常</div></div>
              </div>
              <div class="result-note">
                ${created.length ? `<strong>已自动新建合同：</strong>${created.join('、')}。这些合同的邮箱为空，已进入“缺邮箱”状态，请到合同管理补充邮箱后再发送。<br/>` : ''}
                <strong>下一步：</strong>账单已按“合同号 + 账期”归档。你可以进入合同详情查看每月账单，或直接到月度发送中心筛选本期待发送账单。
              </div>
              <div class="result-actions">
                <button class="btn btn-secondary" id="againImport">${UI.icon('upload', 15)}继续导入</button>
                <button class="btn btn-secondary" data-go="contracts">${UI.icon('file-text', 15)}查看合同与账单</button>
                <button class="btn btn-primary" data-go="send">${UI.icon('send', 15)}进入月度发送</button>
              </div>
            </div>
          </section>
        </div>`;
      UI.hydrateIcons(view);
      view.querySelector('#againImport').addEventListener('click', () => {
        this.step = 1;
        this.files = [];
        this.rows = [];
        this.result = null;
        this.render(view);
      });
      view.querySelectorAll('[data-go]').forEach(el => {
        el.addEventListener('click', () => { location.hash = '#/' + el.dataset.go; });
      });
    }
  };
})();
