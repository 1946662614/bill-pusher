/* 月度发送 */
(function () {
  window.Pages = window.Pages || {};

  const TABS = [
    { key: 'pending', label: '待发送' },
    { key: 'supplement', label: '待补发' },
    { key: 'failed', label: '发送失败' },
    { key: 'sent', label: '已发送' }
  ];

  function subjectFor(items) {
    const tpl = Store.defaultTemplate();
    const first = items[0];
    const total = items.reduce((s, i) => s + (i.amount || 0), 0);
    const vars = {
      客户名: first.contract.customer_name,
      合同号: items.map(i => i.contract_no).join('、'),
      账期: first.period,
      账单金额: Store.money(total),
      合同数量: items.length,
      年月日: Store.today()
    };
    return Store.renderTemplate(tpl?.subject || '', vars);
  }

  window.Pages.send = {
    title: '月度发送',
    subtitle: '只发送“所选账期 + 未发送 + 有邮箱 + 有账单”的合同',

    enter() {
      this.period = Store.currentPeriod();
      this.tab = 'pending';
      this.selected = new Set();
      this.mode = 'separate';
      this.items = [];
      this.counts = {};
      this.loading = false;
    },

    async render(view) {
      this.view = view;
      const res = await Api.getSendCandidates(this.period, this.tab);
      if (res.code !== 0) { view.innerHTML = UI.emptyState('alert-circle', '加载失败', res.message); return; }
      const { items, counts } = res.data;
      this.items = items;
      this.counts = counts;
      // 清理已不在当前列表中的选中项
      const ids = new Set(items.map(i => i.id));
      Array.from(this.selected).forEach(id => { if (!ids.has(id)) this.selected.delete(id); });

      const periodOptions = Store.periods().map(p => `<option value="${p}" ${p === this.period ? 'selected' : ''}>${p}</option>`).join('');
      const totalCount = counts['待发送'] + counts['待补发'] + counts['发送失败'] + counts['已发送'];
      const eligibleCount = counts['待发送'] + counts['待补发'] + counts['发送失败'];

      const tabsHtml = TABS.map(t => `<button class="tab ${this.tab === t.key ? 'active' : ''}" data-tab="${t.key}">${t.label}<span class="count">${counts[t.label === '待发送' ? '待发送' : t.label] || 0}</span></button>`).join('');

      const rows = items.map(item => {
        const checked = this.selected.has(item.id);
        const c = item.contract;
        const canSend = !!c.email && item.amount !== null;
        return `<tr style="${checked ? 'background:#f8faff' : ''}">
          <td><label class="checkbox"><input type="checkbox" data-select="${item.id}" ${checked ? 'checked' : ''} ${canSend ? '' : 'disabled'} /></label></td>
          <td><div class="contract-cell"><span class="cno">${item.contract_no}</span><span class="cname">${UI.escape(c.customer_name)}</span></div></td>
          <td><span class="email-text">${UI.escape(c.email || '缺邮箱')}</span></td>
          <td><span class="mono">${item.period}</span></td>
          <td class="text-right num" style="color:var(--accent);font-size:13px">${Store.money(item.amount)}</td>
          <td><span class="attach-chip">${UI.icon('paperclip', 12)}${UI.escape(item.contract_no)}_${item.period}_账单.xlsx</span></td>
          <td><div class="cell-main num">${item.sent_count} 次</div><div class="cell-sub">${UI.escape(item.last_sent_at || '尚未发送')}</div></td>
          <td>${UI.statusTag(item.status)}</td>
          <td>
            <div class="actions">
              <button class="btn-link" data-single="${item.id}">${UI.icon('send', 12)}${item.sent_count ? '再次发送' : '单独发送'}</button>
            </div>
          </td>
        </tr>`;
      }).join('');

      const selectedItems = items.filter(i => this.selected.has(i.id));
      const selectedCount = selectedItems.length;
      const selectedAmount = selectedItems.reduce((sum, i) => sum + (i.amount || 0), 0);
      const groupCount = this.mode === 'merged' ? new Set(selectedItems.map(i => i.contract.email + '|' + i.contract.customer_name)).size : selectedCount;
      const emptyText = {
        pending: ['check-circle', '本期没有待发送账单', '可能已全部发送，或合同缺少邮箱/账单。'],
        supplement: ['check-circle', '没有待补发账单', '重新导入已发送账期的更新账单后，会自动进入这里。'],
        failed: ['check-circle', '没有发送失败的账单', '发送失败的记录会保留在这里，可重试。'],
        sent: ['send', '本期还没有已发送记录', '发送成功后，账单会进入这里。']
      }[this.tab];

      view.innerHTML = `
        <div class="stagger page-fixed">
          <div class="row-between" style="margin-bottom:14px">
            <div class="section-head" style="margin:0">
              <h2>发送队列</h2>
              <span class="sub">账期 ${this.period} · 已发送 ${counts['已发送']} / ${totalCount}</span>
            </div>
            <div class="row">
              <select class="select" id="sendPeriod" style="width:130px">${periodOptions}</select>
              <button class="btn btn-secondary" data-go="import">${UI.icon('upload', 15)}导入本期账单</button>
            </div>
          </div>

          <div class="send-stats">
            <div class="send-stat"><div class="ss-icon">${UI.icon('send', 17)}</div><div><div class="ss-value">${counts['待发送']}</div><div class="ss-label">待发送 · 未发送过</div></div></div>
            <div class="send-stat warn"><div class="ss-icon">${UI.icon('refresh', 17)}</div><div><div class="ss-value">${counts['待补发']}</div><div class="ss-label">待补发 · 账单已更新</div></div></div>
            <div class="send-stat danger"><div class="ss-icon">${UI.icon('alert-triangle', 17)}</div><div><div class="ss-value">${counts['发送失败']}</div><div class="ss-label">失败 · 可重试</div></div></div>
            <div class="send-stat ok"><div class="ss-icon">${UI.icon('check-circle', 17)}</div><div><div class="ss-value">${counts['已发送']}</div><div class="ss-label">已发送 · 不重复发送</div></div></div>
          </div>

          <section class="card">
            <div class="filter-bar" style="padding-top:0;padding-bottom:0;background:#fff;border-bottom:1px solid var(--line)">
              <div class="tabs" style="margin-left:-16px">${tabsHtml}</div>
              <div class="spacer"></div>
              <span class="sub" style="font-size:11px">共 ${eligibleCount} 个可发送合同</span>
            </div>
            <div class="card-body" style="padding-bottom:10px">
              <div class="eligible-banner">
                ${UI.icon('info', 16)}
                <div>
                  <strong>发送资格：</strong>账单金额已补全、合同邮箱不为空、合同处于启用状态。
                  “待发送”仅包含本月从未成功发送过的账单；已发送账单不会进入默认批量队列。
                  ${this.tab === 'supplement' ? '<span style="color:var(--warning)">当前为补发队列：账单版本已更新，请确认后再发送。</span>' : ''}
                </div>
              </div>
            </div>
            <div class="table-wrap">
              <table class="data">
                <thead><tr>
                  <th style="width:40px"><label class="checkbox"><input type="checkbox" id="selectAll" ${selectedCount && selectedCount === items.length ? 'checked' : ''} /></label></th>
                  <th style="min-width:160px">合同 / 客户</th><th style="min-width:170px">收件邮箱</th><th style="width:80px">账期</th>
                  <th class="text-right" style="width:110px">金额</th><th style="min-width:220px">附件</th><th style="width:110px">发送次数</th><th style="width:90px">状态</th><th style="text-align:right;width:100px">操作</th>
                </tr></thead>
                <tbody>${rows || `<tr><td colspan="9" class="table-empty">${UI.emptyState(emptyText[0], emptyText[1], emptyText[2])}</td></tr>`}</tbody>
              </table>
            </div>
            <div class="card-foot">
              <div class="row" style="margin-right:auto">
                <span class="sub" style="font-size:11.5px">已选 <strong style="color:var(--primary)">${selectedCount}</strong> 个合同 · 合计 <strong style="color:var(--accent)">${Store.money(selectedAmount || 0)}</strong></span>
                <span style="width:1px;height:16px;background:var(--line)"></span>
                <label class="checkbox"><input type="radio" name="sendMode" value="separate" ${this.mode === 'separate' ? 'checked' : ''} /> 每合同一封</label>
                <label class="checkbox"><input type="radio" name="sendMode" value="merged" ${this.mode === 'merged' ? 'checked' : ''} /> 同客户合并</label>
              </div>
              <button class="btn btn-primary" id="previewSend" ${selectedCount ? '' : 'disabled'}>
                ${UI.icon('send', 15)}预览并发送（${groupCount} 封）
              </button>
            </div>
          </section>
        </div>`;
      UI.hydrateIcons(view);

      view.querySelector('#sendPeriod').addEventListener('change', (e) => {
        this.period = e.target.value;
        Store.setPeriod(this.period);
        if (window.App) window.App.updateChrome();
        this.selected.clear();
        this.render(view);
      });
      view.querySelectorAll('[data-tab]').forEach(btn => btn.addEventListener('click', () => {
        this.tab = btn.dataset.tab;
        this.selected.clear();
        this.render(view);
      }));
      view.querySelectorAll('[data-go]').forEach(el => el.addEventListener('click', () => { location.hash = '#/' + el.dataset.go; }));
      view.querySelectorAll('[data-select]').forEach(cb => cb.addEventListener('change', () => {
        const id = Number(cb.dataset.select);
        if (cb.checked) this.selected.add(id); else this.selected.delete(id);
        this.render(view);
      }));
      const selectAll = view.querySelector('#selectAll');
      if (selectAll) selectAll.addEventListener('change', () => {
        if (selectAll.checked) items.forEach(i => { if (i.contract.email && i.amount !== null) this.selected.add(i.id); });
        else this.selected.clear();
        this.render(view);
      });
      view.querySelectorAll('input[name="sendMode"]').forEach(r => r.addEventListener('change', () => {
        this.mode = r.value;
        this.render(view);
      }));
      view.querySelectorAll('[data-single]').forEach(btn => btn.addEventListener('click', () => this.singleSend(Number(btn.dataset.single))));
      view.querySelector('#previewSend').addEventListener('click', () => this.previewSend());
    },

    groupItems() {
      const items = this.items.filter(i => this.selected.has(i.id));
      if (this.mode === 'separate') return items.map(i => [i]);
      const map = new Map();
      items.forEach(i => {
        const key = i.contract.email + '|' + i.contract.customer_name;
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(i);
      });
      return Array.from(map.values());
    },

    previewSend() {
      const groups = this.groupItems();
      if (!groups.length) { UI.toast('请先勾选待发送账单', 'warning'); return; }
      const totalAmount = groups.reduce((sum, group) => sum + group.reduce((s, i) => s + (i.amount || 0), 0), 0);
      const cards = groups.map((group, index) => {
        const first = group[0];
        const amount = group.reduce((s, i) => s + (i.amount || 0), 0);
        return `<div class="preview-email">
          <div class="pe-head">
            <span class="tag tag-info no-dot">${group.length > 1 ? '合并' : '单合同'}</span>
            <span class="pe-to">${UI.escape(first.contract.email)}</span>
            <div class="spacer"></div>
            <span class="sub" style="font-size:11px">${UI.escape(first.contract.customer_name)} · ${Store.money(amount)}</span>
          </div>
          <div class="pe-subject">${UI.escape(subjectFor(group))}</div>
          <div class="pe-attach">${group.map(i => `<span class="attach-chip">${UI.icon('paperclip', 11)}${UI.escape(i.contract_no)}_${i.period}_账单.xlsx</span>`).join('')}</div>
        </div>`;
      }).join('');

      const m = UI.modal({
        title: '发送预览',
        subtitle: `共 ${groups.length} 封邮件 · ${this.items.filter(i => this.selected.has(i.id)).length} 个合同 · ${Store.money(totalAmount)}`,
        size: 'wide',
        body: `
          <div class="eligible-banner">${UI.icon('info', 16)}<div>账期与金额均由账单自动带入；确认后按下方收件人发送，成功会累计对应合同本账期的发送次数。</div></div>
          <div style="max-height:420px;overflow-y:auto;padding-right:2px">${cards}</div>`,
        footer: `<button class="btn btn-secondary" data-close>取消</button><button class="btn btn-primary" id="doSend">${UI.icon('send', 15)}确认发送 ${groups.length} 封</button>`
      });
      m.el.querySelector('#doSend').addEventListener('click', () => {
        m.close();
        this.runSend([...this.selected]);
      });
    },

    async runSend(ids) {
      const progress = UI.modal({
        title: '正在发送',
        subtitle: '保持窗口打开，发送完成后会自动汇总结果',
        body: `<div style="padding:8px 0 4px">
          <div class="progress-track"><div class="progress-bar" id="sendBar"></div></div>
          <div class="send-progress-note"><span id="sendStage">正在建立 SMTP 连接…</span><span id="sendPercent">0%</span></div>
          <div class="code-block" style="margin-top:14px" id="sendTicker">[00:00] 准备发送 ${ids.length} 个合同账单</div>
        </div>`
      });
      const bar = progress.el.querySelector('#sendBar');
      const percent = progress.el.querySelector('#sendPercent');
      const stage = progress.el.querySelector('#sendStage');
      const ticker = progress.el.querySelector('#sendTicker');
      let value = 0;
      const stages = ['正在建立 SMTP 连接…', '正在生成账单附件…', '正在投递邮件…', '正在写入发送记录…'];
      const timer = setInterval(() => {
        value = Math.min(92, value + Math.random() * 14);
        bar.style.width = value + '%';
        percent.textContent = Math.round(value) + '%';
        stage.textContent = stages[Math.min(stages.length - 1, Math.floor(value / 26))];
        if (value > 25 && !ticker.dataset.step1) { ticker.dataset.step1 = '1'; ticker.textContent += '\n[00:01] 已生成附件并校验收件人'; }
        if (value > 55 && !ticker.dataset.step2) { ticker.dataset.step2 = '1'; ticker.textContent += '\n[00:02] 邮件已提交 SMTP 服务器'; }
      }, 180);

      const res = await Api.sendBatch(ids, this.mode);
      clearInterval(timer);
      bar.style.width = '100%';
      percent.textContent = '100%';
      stage.textContent = '发送完成';
      ticker.textContent += '\n[00:03] 全部发送完成，已写入发送记录';
      await new Promise(r => setTimeout(r, 550));
      progress.close();

      if (res.code !== 0) { UI.toast(res.message, 'error'); return; }
      this.selected.clear();
      this.render(this.view);
      const m = UI.modal({
        title: '发送完成',
        subtitle: `账期 ${this.period}`,
        body: `<div class="send-result">
          <div class="sr-icon">${UI.icon('check', 28)}</div>
          <h3>${res.data.success} 个合同发送成功</h3>
          <p>共生成 ${res.data.groups} 封邮件，发送记录与本月次数已同步更新</p>
          <div class="sr-stats">
            <div class="sr-stat"><b>${res.data.groups}</b><span>邮件数</span></div>
            <div class="sr-stat"><b>${res.data.success}</b><span>合同数</span></div>
            <div class="sr-stat"><b>0</b><span>失败</span></div>
          </div>
        </div>`,
        footer: `<button class="btn btn-secondary" data-close>留在本页</button><button class="btn btn-primary" id="goLogs">查看发送记录</button>`
      });
      m.el.querySelector('#goLogs').addEventListener('click', () => { m.close(); location.hash = '#/logs'; });
      UI.toast(`已成功发送 ${res.data.success} 个合同账单`, 'success');
    },

    async singleSend(billId) {
      const item = this.items.find(i => i.id === billId);
      if (!item) return;
      const c = item.contract;
      if (!c.email) { UI.toast('合同缺少邮箱，无法发送', 'error'); return; }
      if (item.amount === null) { UI.toast('账单金额待补全，无法发送', 'error'); return; }
      const m = UI.modal({
        title: '单独发送账单',
        subtitle: `${item.contract_no} · ${item.period}`,
        body: `<div class="mail-preview">
          <div class="mail-preview-head">${UI.icon('mail', 14)} 收件人：${UI.escape(c.email)}</div>
          <div class="mail-preview-subject">${UI.escape(subjectFor([item]))}</div>
          <div class="mail-preview-body">账期 ${item.period} · 账单金额 ${Store.money(item.amount)} · 附件 ${UI.escape(item.contract_no)}_${item.period}_账单.xlsx</div>
        </div>
        <div class="result-note" style="margin-top:12px">本次发送将计入该合同 ${item.period} 的发送次数。</div>`,
        footer: `<button class="btn btn-secondary" data-close>取消</button><button class="btn btn-primary" id="singleSendOk">${UI.icon('send', 15)}确认发送</button>`
      });
      m.el.querySelector('#singleSendOk').addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        btn.innerHTML = `<span class="spin" style="display:inline-flex">${UI.icon('refresh', 15)}</span>发送中…`;
        const res = await Api.sendSingle(billId);
        if (res.code !== 0) { UI.toast(res.message, 'error'); btn.disabled = false; btn.innerHTML = '确认发送'; return; }
        m.close();
        UI.toast('发送成功，本月次数已更新', 'success');
        this.render(this.view);
      });
    }
  };
})();
