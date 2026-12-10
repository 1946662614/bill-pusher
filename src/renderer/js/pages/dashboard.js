/* 工作台 */
(function () {
  window.Pages = window.Pages || {};

  function kpi(label, value, foot, iconName, tone = '') {
    return `<div class="kpi-card ${tone}">
      <div class="kpi-label">${UI.icon(iconName, 14)}${label}</div>
      <div class="kpi-value">${value}</div>
      <div class="kpi-foot">${foot}</div>
    </div>`;
  }

  window.Pages.dashboard = {
    title: '工作台',
    subtitle: '掌握本期账单导入、待发送与补发情况',

    async render(view) {
      const period = Store.currentPeriod();
      const res = await Api.getDashboard(period);
      if (res.code !== 0) { view.innerHTML = UI.emptyState('alert-circle', '加载失败', res.message); return; }
      const { stats, queue, recentImports, recentLogs } = res.data;

      const periodOptions = Store.periods().map(p => `<option value="${p}" ${p === period ? 'selected' : ''}>${p}</option>`).join('');
      const queueHtml = queue.length ? queue.map(item => `
        <div class="queue-item" data-queue="${item.contract_no}">
          <div class="queue-avatar">${UI.escape(item.customer_name.slice(0, 1))}</div>
          <div class="queue-main">
            <div class="queue-name">${UI.escape(item.customer_name)} <span class="mono" style="font-size:10.5px;color:var(--mute)">${item.contract_no}</span></div>
            <div class="queue-meta">${item.reason} · 账期 ${item.period}</div>
          </div>
          ${UI.statusTag(item.status)}
          ${UI.icon('chevron-right', 15)}
        </div>`).join('') : UI.emptyState('check-circle', '本期没有待处理事项', '所有合同账单均已发送或暂不需要处理');

      const importHtml = recentImports.length ? recentImports.map(b => `
        <div class="recent-import-item">
          <span class="import-dot ${b.failed_count ? 'warn' : ''}"></span>
          <div style="min-width:0;flex:1">
            <div class="t">${b.batch_no} · ${b.file_count} 个文件 / ${b.sheet_count} 个 Sheet</div>
            <div class="m">${b.imported_at} · 新建 ${b.new_contracts} 合同 / 更新 ${b.updated_bills} 账单${b.failed_count ? ` · <span style="color:var(--warning)">${b.failed_count} 条异常</span>` : ''}</div>
          </div>
        </div>`).join('') : UI.emptyState('inbox', '暂无导入记录', '导入账单后会在这里展示');

      const logHtml = recentLogs.length ? recentLogs.map(l => `
        <tr>
          <td class="mono">${UI.escape(l.sent_at.slice(5))}</td>
          <td><div class="cell-main">${UI.escape(l.customer_name)}</div><div class="cell-sub mono">${l.contract_no} · ${l.period}</div></td>
          <td>${UI.tag(l.type, 'tag-outline')}</td>
          <td>${UI.logStatusTag(l.status)}</td>
        </tr>`).join('') : `<tr><td colspan="4" class="table-empty">暂无发送记录</td></tr>`;

      const progressColor = stats.progress >= 80 ? 'var(--success)' : 'var(--primary)';

      view.innerHTML = `
        <div class="stagger">
          <div class="row-between" style="margin-bottom:14px">
            <div class="section-head" style="margin:0">
              <h2>本期总览</h2>
              <span class="sub">数据范围：账期 ${period}</span>
            </div>
            <div class="row">
              <select class="select" id="dashPeriod" style="width:130px">${periodOptions}</select>
              <button class="btn btn-secondary" data-go="import">${UI.icon('upload', 15)}导入账单</button>
              <button class="btn btn-primary" data-go="send">${UI.icon('send', 15)}去发送</button>
            </div>
          </div>

          <div class="kpi-grid">
            ${kpi('合同总数', stats.contracts, `缺本期账单 ${stats.missingBill} 个`, 'users')}
            ${kpi('本期账单', stats.bills, `待补全 ${stats.incomplete} 条`, 'receipt')}
            ${kpi('待发送', stats.pending, '有邮箱、有账单、未发送', 'send', 'accent')}
            ${kpi('已发送', stats.sent, `本期送达进度 ${stats.progress}%`, 'check-circle', 'ok')}
            ${kpi('待补发', stats.supplement, '账单已更新，需补发', 'refresh', 'warn')}
            ${kpi('缺邮箱', stats.missingEmail, '补齐后才能进入发送队列', 'mail', 'alert')}
          </div>

          <div class="dash-grid">
            <div class="stack">
              <section class="card">
                <div class="card-head">
                  <h3>待处理队列</h3>
                  <span class="sub">按优先级排序</span>
                  <div class="spacer"></div>
                  <button class="btn-link" data-go="send">查看发送中心 ${UI.icon('arrow-right', 13)}</button>
                </div>
                <div class="card-body" style="padding-top:6px;padding-bottom:8px">${queueHtml}</div>
              </section>

              <section class="card">
                <div class="card-head">
                  <h3>最近发送记录</h3>
                  <span class="sub">含成功与失败</span>
                  <div class="spacer"></div>
                  <button class="btn-link" data-go="logs">全部记录 ${UI.icon('arrow-right', 13)}</button>
                </div>
                <div class="table-wrap">
                  <table class="data">
                    <thead><tr><th style="width:90px">时间</th><th>合同 / 客户</th><th style="width:100px">类型</th><th style="width:80px">状态</th></tr></thead>
                    <tbody>${logHtml}</tbody>
                  </table>
                </div>
              </section>
            </div>

            <div class="dash-right">
              <section class="card">
                <div class="card-head"><h3>本期发送进度</h3><span class="sub">${period}</span></div>
                <div class="card-body">
                  <div class="progress-block">
                    <div class="progress-ring" style="--p:${stats.progress};background:conic-gradient(${progressColor} calc(${stats.progress} * 1%), #e9edf4 0)">
                      <div class="ring-inner"><strong>${stats.progress}%</strong><span>已发送</span></div>
                    </div>
                    <div class="progress-legend" style="flex:1">
                      <div class="legend-item"><span class="swatch" style="background:var(--success)"></span>已发送<strong>${stats.sent}</strong></div>
                      <div class="legend-item"><span class="swatch" style="background:var(--primary)"></span>待发送<strong>${stats.pending}</strong></div>
                      <div class="legend-item"><span class="swatch" style="background:var(--warning)"></span>待补发<strong>${stats.supplement}</strong></div>
                      <div class="legend-item"><span class="swatch" style="background:var(--danger)"></span>发送失败<strong>${stats.failed}</strong></div>
                      <div class="legend-item" style="border-top:1px dashed var(--line);padding-top:8px;margin-top:2px"><span class="swatch" style="background:#cbd3df"></span>缺邮箱<strong>${stats.missingEmail}</strong></div>
                    </div>
                  </div>
                </div>
              </section>

              <section class="card">
                <div class="card-head">
                  <h3>最近导入</h3>
                  <div class="spacer"></div>
                  <button class="btn-link" data-go="import-records">导入记录 ${UI.icon('arrow-right', 13)}</button>
                </div>
                <div class="card-body" style="padding-top:6px;padding-bottom:8px">${importHtml}</div>
              </section>
            </div>
          </div>
        </div>`;

      UI.hydrateIcons(view);
      view.querySelectorAll('[data-go]').forEach(el => {
        el.addEventListener('click', () => { location.hash = '#/' + el.dataset.go; });
      });
      view.querySelectorAll('[data-queue]').forEach(el => {
        el.addEventListener('click', () => { location.hash = '#/contracts?no=' + el.dataset.queue; });
      });
      view.querySelector('#dashPeriod').addEventListener('change', (e) => {
        Store.setPeriod(e.target.value);
        window.App.render();
      });
    }
  };
})();
