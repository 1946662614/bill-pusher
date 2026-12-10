/* 系统设置 */
(function () {
  window.Pages = window.Pages || {};

  window.Pages.settings = {
    title: '系统设置',
    subtitle: 'SMTP 发件账号、账单解析规则与本地数据管理',

    enter() {
      this.tab = 'smtp';
      this.accounts = [];
      this.rules = null;
    },

    async render(view) {
      this.view = view;
      if (!this.accounts.length) {
        const res = await Api.listSmtp();
        this.accounts = res.data || [];
      }
      if (!this.rules) {
        const res = await Api.getParseRules();
        this.rules = res.data;
      }
      const tabs = [
        { key: 'smtp', label: 'SMTP 发件账号' },
        { key: 'rules', label: '账单解析规则' },
        { key: 'data', label: '数据管理' }
      ];

      let content = '';
      if (this.tab === 'smtp') content = this.renderSmtp();
      if (this.tab === 'rules') content = this.renderRules();
      if (this.tab === 'data') content = this.renderData();

      view.innerHTML = `
        <div class="stagger">
          <div class="row-between" style="margin-bottom:14px">
            <div class="section-head" style="margin:0"><h2>系统配置</h2><span class="sub">配置保存在本地数据库</span></div>
            <span class="tag tag-outline no-dot">${this.tab === 'smtp' ? this.accounts.length + ' 个发件账号' : (this.tab === 'rules' ? '自动识别 + 人工修正' : '本地存储')}</span>
          </div>
          <div class="tabs" style="background:#fff;border:1px solid var(--line);border-radius:var(--radius-md);padding:0 8px;margin-bottom:16px">
            ${tabs.map(t => `<button class="tab ${this.tab === t.key ? 'active' : ''}" data-settings-tab="${t.key}">${t.label}</button>`).join('')}
          </div>
          ${content}
        </div>`;
      UI.hydrateIcons(view);

      view.querySelectorAll('[data-settings-tab]').forEach(btn => btn.addEventListener('click', () => {
        this.tab = btn.dataset.settingsTab;
        this.render(view);
      }));
      if (this.tab === 'smtp') this.bindSmtp(view);
      if (this.tab === 'rules') this.bindRules(view);
      if (this.tab === 'data') this.bindData(view);
    },

    renderSmtp() {
      const cards = this.accounts.map(a => `<div class="smtp-card ${a.is_default ? 'default' : ''}">
        <div class="smtp-icon">${UI.icon('server', 18)}</div>
        <div class="smtp-main">
          <div class="s-name">${UI.escape(a.name)} ${a.is_default ? UI.tag('默认', 'tag-info') : ''} ${UI.tag(a.status || '可用', 'tag-success')}</div>
          <div class="s-meta">${UI.escape(a.host)}:${a.port} · ${a.secure ? 'SSL' : 'STARTTLS'} · ${UI.escape(a.user)}</div>
          <div class="s-meta" style="font-family:var(--font-body)">发件人：${UI.escape(a.sender_name || '—')}</div>
        </div>
        <div class="row">
          <button class="btn btn-secondary btn-sm" data-smtp-test="${a.id}">测试连接</button>
          ${a.is_default ? '' : `<button class="btn-link" data-smtp-default="${a.id}">设为默认</button>`}
          <button class="icon-btn" data-smtp-edit="${a.id}" title="编辑">${UI.icon('edit', 14)}</button>
          <button class="icon-btn danger" data-smtp-del="${a.id}" title="${a.is_default ? '默认账号不能删除' : '删除'}" ${a.is_default ? 'disabled style="opacity:.35;cursor:not-allowed"' : ''}>${UI.icon('trash', 14)}</button>
        </div>
      </div>`).join('');

      return `<div class="settings-grid">
        <section class="card">
          <div class="card-head"><h3>发件账号</h3><span class="sub">批量与单笔发送使用默认账号</span><div class="spacer"></div><button class="btn btn-primary btn-sm" id="addSmtp">${UI.icon('plus', 13)}新增账号</button></div>
          <div class="card-body">${cards || UI.emptyState('server', '还没有 SMTP 账号', '新增一个发件账号后才能发送邮件')}</div>
        </section>
        <div class="stack">
          <section class="card">
            <div class="card-head"><h3>发送策略</h3></div>
            <div class="card-body" style="font-size:12.5px;line-height:2;color:var(--sub)">
              <div class="row-between"><span>批量发送连接复用</span><span class="tag tag-success">已开启</span></div>
              <div class="row-between"><span>连接超时自动重试</span><span class="tag tag-success">2 次</span></div>
              <div class="row-between"><span>已发送账期默认跳过</span><span class="tag tag-success">是</span></div>
              <div class="row-between"><span>发送结果写入流水</span><span class="tag tag-success">是</span></div>
            </div>
          </section>
          <section class="card">
            <div class="card-head"><h3>安全提示</h3></div>
            <div class="card-body" style="font-size:12px;line-height:1.9;color:var(--mute)">
              账号与密码仅保存在本机 SQLite 数据库；建议使用邮箱授权码而非登录密码。连接失败时会自动重试，发送结果全部写入发送记录。
            </div>
          </section>
        </div>
      </div>`;
    },

    bindSmtp(view) {
      view.querySelector('#addSmtp').addEventListener('click', () => this.openSmtpForm(null));
      view.querySelectorAll('[data-smtp-edit]').forEach(b => b.addEventListener('click', () => this.openSmtpForm(this.accounts.find(a => a.id === Number(b.dataset.smtpEdit)))));
      view.querySelectorAll('[data-smtp-test]').forEach(b => b.addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        btn.textContent = '测试中…';
        const res = await Api.testSmtp(b.dataset.smtpTest);
        btn.disabled = false;
        btn.textContent = '测试连接';
        if (res.code !== 0) UI.toast(res.message, 'error');
        else UI.toast(res.data.message, 'success');
      }));
      view.querySelectorAll('[data-smtp-default]').forEach(b => b.addEventListener('click', async () => {
        await Api.setDefaultSmtp(b.dataset.smtpDefault);
        UI.toast('已切换默认发件账号', 'success');
        this.accounts = [];
        this.render(view);
      }));
      view.querySelectorAll('[data-smtp-del]').forEach(b => b.addEventListener('click', async () => {
        const account = this.accounts.find(a => a.id === Number(b.dataset.smtpDel));
        if (!account || account.is_default) return;
        const confirmed = await UI.confirm({ title: '删除发件账号', message: `确定删除 <strong>${UI.escape(account.name)}</strong> 吗？`, confirmText: '删除', tone: 'danger' });
        if (!confirmed) return;
        const res = await Api.deleteSmtp(account.id);
        if (res.code !== 0) { UI.toast(res.message, 'error'); return; }
        UI.toast('账号已删除', 'success');
        this.accounts = [];
        this.render(view);
      }));
    },

    openSmtpForm(account) {
      const isEdit = !!account;
      const data = account || { name: '', host: '', port: 465, secure: 1, user: '', sender_name: '' };
      const m = UI.modal({
        title: isEdit ? '编辑发件账号' : '新增发件账号',
        subtitle: isEdit ? '密码/授权码留空表示不修改' : '密码/授权码仅保存在本机数据库',
        body: `<div class="form-grid">
          <div class="field span-2"><label>账号名称 <span style="color:var(--danger)">*</span></label><input class="input" id="sName" value="${UI.escape(data.name)}" placeholder="例如 主发件账号" /></div>
          <div class="field"><label>SMTP 服务器 <span style="color:var(--danger)">*</span></label><input class="input" id="sHost" value="${UI.escape(data.host)}" placeholder="smtp.example.com" /></div>
          <div class="field"><label>端口</label><input class="input" id="sPort" value="${data.port}" placeholder="465" /></div>
          <div class="field"><label>发件邮箱 <span style="color:var(--danger)">*</span></label><input class="input" id="sUser" value="${UI.escape(data.user)}" placeholder="finance@example.com" /></div>
          <div class="field"><label>密码 / 授权码 ${isEdit ? '' : '<span style="color:var(--danger)">*</span>'}</label><input class="input" type="password" id="sPass" value="" autocomplete="new-password" placeholder="${isEdit ? '留空表示不修改' : '请输入邮箱授权码'}" /></div>
          <div class="field"><label>发件人名称</label><input class="input" id="sSender" value="${UI.escape(data.sender_name || '')}" placeholder="财务中心" /></div>
          <div class="field span-2"><label class="checkbox"><input type="checkbox" id="sSecure" ${data.secure ? 'checked' : ''} /> 使用 SSL/TLS 加密连接</label></div>
        </div>`,
        footer: `<button class="btn btn-secondary" data-close>取消</button><button class="btn btn-primary" id="saveSmtp">${isEdit ? '保存修改' : '添加账号'}</button>`
      });
      m.el.querySelector('#saveSmtp').addEventListener('click', async () => {
        const pass = m.el.querySelector('#sPass').value.trim();
        if (!isEdit && !pass) { UI.toast('请填写密码或授权码', 'warning'); return; }
        const payload = {
          id: isEdit ? account.id : null,
          name: m.el.querySelector('#sName').value.trim(),
          host: m.el.querySelector('#sHost').value.trim(),
          port: m.el.querySelector('#sPort').value.trim(),
          user: m.el.querySelector('#sUser').value.trim(),
          sender_name: m.el.querySelector('#sSender').value.trim(),
          secure: m.el.querySelector('#sSecure').checked
        };
        if (pass) {
          payload.pass = pass;
        } else if (isEdit) {
          const existing = (Store.db.smtpAccounts || []).find(a => a.id === Number(account.id));
          if (existing && existing.pass) payload.pass = existing.pass;
        }
        const res = await Api.saveSmtp(payload);
        if (res.code !== 0) { UI.toast(res.message, 'error'); return; }
        m.close();
        UI.toast(isEdit ? '账号已保存' : '账号已添加', 'success');
        this.accounts = [];
        this.render(this.view);
      });
    },

    renderRules() {
      const r = this.rules;
      const chip = (value, group) => `<span class="rule-chip">${UI.escape(value)}<button data-rule-del="${group}" data-value="${UI.escape(value)}" title="移除">${UI.icon('x', 11)}</button></span>`;
      return `<section class="card">
        <div class="card-head"><h3>解析规则</h3><span class="sub">调整后可适配不同账单模板</span><div class="spacer"></div><button class="btn btn-primary btn-sm" id="saveRules">${UI.icon('check', 13)}保存规则</button></div>
        <div class="card-body">
          <div class="rule-row">
            <div class="rule-key">合同号单元格</div>
            <div class="rule-value"><input class="input" id="ruleContract" value="${UI.escape(r.contractCell)}" style="width:120px" /><span class="field-hint">默认 A4，支持 A4 / B4 等</span></div>
          </div>
          <div class="rule-row">
            <div class="rule-key">客户名单元格</div>
            <div class="rule-value" id="customerChips">${r.customerCells.map(v => chip(v, 'customerCells')).join('')}<input class="input" data-rule-add="customerCells" placeholder="添加单元格，回车" style="width:150px;height:28px" /></div>
          </div>
          <div class="rule-row">
            <div class="rule-key">账期关键词</div>
            <div class="rule-value" id="periodChips">${r.periodKeywords.map(v => chip(v, 'periodKeywords')).join('')}<input class="input" data-rule-add="periodKeywords" placeholder="添加关键词，回车" style="width:150px;height:28px" /></div>
          </div>
          <div class="rule-row">
            <div class="rule-key">金额关键词</div>
            <div class="rule-value" id="amountChips">${r.amountKeywords.map(v => chip(v, 'amountKeywords')).join('')}<input class="input" data-rule-add="amountKeywords" placeholder="添加关键词，回车" style="width:150px;height:28px" /></div>
          </div>
          <div class="result-note" style="margin-top:14px">解析时优先匹配账期/金额标签；识别失败不会阻断导入，会在预览页标记“缺账期/缺金额”，可手工修正。</div>
        </div>
      </section>`;
    },

    bindRules(view) {
      view.querySelectorAll('[data-rule-del]').forEach(btn => btn.addEventListener('click', () => {
        const group = btn.dataset.ruleDel;
        this.rules[group] = this.rules[group].filter(v => v !== btn.dataset.value);
        this.render(view);
      }));
      view.querySelectorAll('[data-rule-add]').forEach(input => input.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        const value = input.value.trim();
        if (!value) return;
        const group = input.dataset.ruleAdd;
        if (!this.rules[group].includes(value)) this.rules[group].push(value);
        this.render(view);
      }));
      view.querySelector('#saveRules').addEventListener('click', async () => {
        this.rules.contractCell = view.querySelector('#ruleContract').value.trim() || 'A4';
        const res = await Api.saveParseRules(this.rules);
        if (res.code !== 0) { UI.toast(res.message, 'error'); return; }
        UI.toast('解析规则已保存', 'success');
      });
    },

    renderData() {
      const contracts = (Store.db.contracts || []).length;
      const bills = (Store.db.bills || []).length;
      const logs = (Store.db.sendLogs || []).length;
      const batches = (Store.db.importBatches || []).length;
      return `<div class="settings-grid">
        <div class="stack">
          <section class="card">
            <div class="card-head"><h3>本地数据库</h3><span class="sub">SQLite · 自动归档</span></div>
            <div class="card-body">
              <div class="log-meta-grid">
                <div><span class="k">合同：</span><span class="v">${contracts} 个</span></div>
                <div><span class="k">账单：</span><span class="v">${bills} 条</span></div>
                <div><span class="k">发送记录：</span><span class="v">${logs} 条</span></div>
                <div><span class="k">导入批次：</span><span class="v">${batches} 次</span></div>
              </div>
              <div class="result-note" style="margin-top:14px">
                数据保存在本机应用数据目录，升级安装不会覆盖。导入的账单文件会复制归档，原文件移动或删除不影响后续发送。
              </div>
              <div class="row" style="margin-top:14px">
                <button class="btn btn-primary" id="openDataDir">${UI.icon('database', 14)}打开数据目录</button>
              </div>
            </div>
          </section>
        </div>
        <section class="card">
          <div class="card-head"><h3>数据说明</h3></div>
          <div class="card-body" style="font-size:12.5px;line-height:1.9;color:var(--sub)">
            合同、账单、账单版本、导入批次与发送记录均写入本地 SQLite 数据库，关闭应用后不会丢失。如需备份，可直接复制数据目录中的数据库文件。
          </div>
        </section>
      </div>`;
    },

    bindData(view) {
      view.querySelector('#openDataDir').addEventListener('click', async () => {
        if (!window.api || typeof window.api.openDataDir !== 'function') {
          UI.toast('当前环境不支持打开数据目录', 'error');
          return;
        }
        const dir = await window.api.openDataDir();
        if (dir) UI.toast('已打开数据目录', 'success');
      });
    }
  };
})();
