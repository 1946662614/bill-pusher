/* 模板配置 */
(function () {
  window.Pages = window.Pages || {};

  const VARS = ['{客户名}', '{合同号}', '{账期}', '{账单金额}', '{合同数量}', '{年月日}'];
  const SAMPLE = { 客户名: '星海科技有限公司', 合同号: 'HT-2026-001', 账期: '2026-12', 账单金额: '¥28,600.00', 合同数量: '2', 年月日: Store.today() };

  window.Pages.templates = {
    title: '模板配置',
    subtitle: '邮件标题与正文支持变量，账期始终读取账单，不再手工填写',

    enter() {
      this.templates = [];
    },

    async render(view) {
      this.view = view;
      const res = await Api.listTemplates();
      this.templates = res.data || [];
      const defaultTpl = this.templates.find(t => t.is_default);

      const cards = this.templates.map(t => `<div class="template-card ${t.is_default ? 'default' : ''}">
        <div class="tc-top">
          <div class="tc-icon">${UI.icon('layout-template', 17)}</div>
          <div style="min-width:0;flex:1">
            <h4>${UI.escape(t.name)}</h4>
            <div class="tc-sub">${t.is_default ? '默认模板 · 批量与单发优先使用' : '自定义模板'}</div>
          </div>
          ${t.is_default ? UI.tag('默认', 'tag-info') : ''}
        </div>
        <div class="tc-subject">${UI.escape(t.subject)}</div>
        <div class="tc-preview">${UI.escape((t.body || '').replace(/\n/g, ' ').slice(0, 68))}…</div>
        <div class="tc-actions">
          <button class="btn-link" data-tpl-edit="${t.id}">${UI.icon('edit', 13)}编辑</button>
          <button class="btn-link" data-tpl-copy="${t.id}">${UI.icon('copy', 13)}复制</button>
          ${t.is_default ? '' : `<button class="btn-link" data-tpl-default="${t.id}">${UI.icon('star', 13)}设为默认</button>`}
          <div class="spacer"></div>
          <button class="icon-btn danger" data-tpl-del="${t.id}" title="${t.is_default ? '默认模板不能删除' : '删除模板'}" ${t.is_default ? 'disabled style="opacity:.35;cursor:not-allowed"' : ''}>${UI.icon('trash', 14)}</button>
        </div>
      </div>`).join('');

      view.innerHTML = `
        <div class="stagger">
          <div class="row-between" style="margin-bottom:14px">
            <div class="section-head" style="margin:0">
              <h2>邮件模板</h2>
              <span class="sub">共 ${this.templates.length} 套 · 默认：${defaultTpl ? UI.escape(defaultTpl.name) : '未设置'}</span>
            </div>
            <button class="btn btn-primary" id="addTemplate">${UI.icon('plus', 15)}新增模板</button>
          </div>
          <div class="eligible-banner">
            ${UI.icon('info', 16)}
            <div><strong>变量规则：</strong>{账期} 强制取账单账期，{账单金额} 自动格式化；单合同发送与同客户合并发送都会按实际账单渲染。模板必须包含 {账期}，避免账期被手工改错。</div>
          </div>
          <div class="template-grid">${cards || UI.emptyState('layout-template', '还没有模板', '新增一套模板，至少包含 {账期} 变量')}</div>
        </div>`;
      UI.hydrateIcons(view);

      view.querySelector('#addTemplate').addEventListener('click', () => this.openEditor(null));
      view.querySelectorAll('[data-tpl-edit]').forEach(b => b.addEventListener('click', () => {
        this.openEditor(this.templates.find(t => t.id === Number(b.dataset.tplEdit)));
      }));
      view.querySelectorAll('[data-tpl-copy]').forEach(b => b.addEventListener('click', async () => {
        const res2 = await Api.duplicateTemplate(b.dataset.tplCopy);
        if (res2.code !== 0) { UI.toast(res2.message, 'error'); return; }
        UI.toast('模板已复制', 'success');
        this.render(view);
      }));
      view.querySelectorAll('[data-tpl-default]').forEach(b => b.addEventListener('click', async () => {
        await Api.setDefaultTemplate(b.dataset.tplDefault);
        UI.toast('已设为默认模板', 'success');
        this.render(view);
      }));
      view.querySelectorAll('[data-tpl-del]').forEach(b => b.addEventListener('click', async () => {
        const tpl = this.templates.find(t => t.id === Number(b.dataset.tplDel));
        if (!tpl || tpl.is_default) return;
        const confirmed = await UI.confirm({ title: '删除模板', message: `确定删除模板 <strong>${UI.escape(tpl.name)}</strong> 吗？删除后不可恢复。`, confirmText: '删除', tone: 'danger' });
        if (!confirmed) return;
        const res2 = await Api.deleteTemplate(tpl.id);
        if (res2.code !== 0) { UI.toast(res2.message, 'error'); return; }
        UI.toast('模板已删除', 'success');
        this.render(view);
      }));
    },

    openEditor(tpl) {
      const isEdit = !!tpl;
      const data = tpl || { name: '', subject: '【账单通知】{客户名} {账期} 账单', body: '{客户名}，您好！\n\n附件为本期（{账期}）账单，账单金额 {账单金额}，请查收。\n\n如有疑问，请回复本邮件。', attachment_name: '{合同号}_{账期}_账单' };
      const renderPreview = (subject, body) => `
        <div class="mail-preview">
          <div class="mail-preview-head">${UI.icon('mail', 14)} 预览 · 收件人 finance@demo.com</div>
          <div class="mail-preview-subject">${UI.escape(Store.renderTemplate(subject, SAMPLE))}</div>
          <div class="mail-preview-body">${UI.escape(Store.renderTemplate(body, SAMPLE))}</div>
          <div class="mail-preview-head" style="border-top:1px solid var(--line);border-bottom:0">${UI.icon('paperclip', 14)} 附件：${UI.escape(Store.renderTemplate(data.attachment_name || '{合同号}_{账期}_账单', SAMPLE))}.xlsx</div>
        </div>`;

      const m = UI.modal({
        title: isEdit ? '编辑模板' : '新增模板',
        subtitle: '左侧编辑，右侧实时预览',
        size: 'xwide',
        body: `<div class="template-editor">
          <div class="stack" style="gap:14px">
            <div class="field"><label>模板名称 <span style="color:var(--danger)">*</span></label><input class="input" id="tplName" value="${UI.escape(data.name)}" placeholder="例如 标准账单通知" /></div>
            <div class="field"><label>邮件标题 <span style="color:var(--danger)">*</span></label><input class="input" id="tplSubject" value="${UI.escape(data.subject)}" /></div>
            <div class="field">
              <label>邮件正文</label>
              <textarea class="textarea" id="tplBody" rows="8">${UI.escape(data.body)}</textarea>
              <span class="field-hint">点击变量插入到当前光标位置；正文必须包含 {账期} 或标题包含 {账期}。</span>
              <div class="variable-chips" id="varChips">${VARS.map(v => `<button type="button" class="variable-chip" data-var="${v}">${v}</button>`).join('')}</div>
            </div>
            <div class="field"><label>附件命名</label><input class="input" id="tplAttach" value="${UI.escape(data.attachment_name || '{合同号}_{账期}_账单')}" /><span class="field-hint">系统会自动补 .xlsx 扩展名。</span></div>
          </div>
          <div>
            <div class="section-head" style="margin-bottom:8px"><h2 style="font-size:13px">实时预览</h2><span class="sub">示例账单</span></div>
            <div id="tplPreview">${renderPreview(data.subject, data.body)}</div>
            <div class="result-note" style="margin-top:12px;font-size:11.5px">账期由账单决定；即使合同上存在旧账期，也不会用于发送。</div>
          </div>
        </div>`,
        footer: `<button class="btn btn-secondary" data-close>取消</button><button class="btn btn-primary" id="saveTpl">${isEdit ? '保存模板' : '创建模板'}</button>`
      });

      const subjectEl = m.el.querySelector('#tplSubject');
      const bodyEl = m.el.querySelector('#tplBody');
      const previewEl = m.el.querySelector('#tplPreview');
      let lastFocused = bodyEl;
      [subjectEl, bodyEl].forEach(el => {
        el.addEventListener('focus', () => { lastFocused = el; });
        el.addEventListener('input', () => {
          previewEl.innerHTML = renderPreview(subjectEl.value, bodyEl.value);
          UI.hydrateIcons(previewEl);
        });
      });
      m.el.querySelectorAll('[data-var]').forEach(btn => btn.addEventListener('click', (e) => {
        e.preventDefault();
        const variable = btn.dataset.var;
        if (lastFocused) {
          const start = lastFocused.selectionStart || 0;
          const end = lastFocused.selectionEnd || 0;
          lastFocused.value = lastFocused.value.slice(0, start) + variable + lastFocused.value.slice(end);
          lastFocused.focus();
          lastFocused.selectionStart = lastFocused.selectionEnd = start + variable.length;
        }
        previewEl.innerHTML = renderPreview(subjectEl.value, bodyEl.value);
        UI.hydrateIcons(previewEl);
      }));
      m.el.querySelector('#saveTpl').addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        const res = await Api.saveTemplate({
          id: isEdit ? tpl.id : null,
          name: m.el.querySelector('#tplName').value.trim(),
          subject: subjectEl.value.trim(),
          body: bodyEl.value,
          attachment_name: m.el.querySelector('#tplAttach').value.trim()
        });
        btn.disabled = false;
        if (res.code !== 0) { UI.toast(res.message, 'error'); return; }
        m.close();
        UI.toast(isEdit ? '模板已保存' : '模板已创建', 'success');
        this.render(this.view);
      });
    }
  };
})();
