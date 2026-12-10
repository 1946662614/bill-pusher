/* =========================================================
   api.js —— 渲染层数据接口
   函数签名与既有页面保持一致，内部通过 preload 暴露的 window.api 调用本地后端
   ========================================================= */
(function () {
  function ok(data) {
    return { code: 0, data };
  }

  function fail(message) {
    return { code: 1, message };
  }

  function errorOf(res) {
    return (res && (res.error || res.message)) || '操作失败';
  }

  function baseName(filePath) {
    const text = String(filePath || '');
    const index = Math.max(text.lastIndexOf('/'), text.lastIndexOf('\\'));
    return index >= 0 ? text.slice(index + 1) : text;
  }

  async function refresh() {
    try {
      await Store.refresh();
    } catch (e) {
      console.error('刷新本地数据失败', e);
    }
  }

  const Api = {
    /* ---------- 文件选择 ---------- */
    async selectImportFiles() {
      const files = await window.api.selectBillFiles();
      return ok(Array.isArray(files) ? files : []);
    },

    /* ---------- 工作台 ---------- */
    async getDashboard(period) {
      const p = period || Store.currentPeriod();
      const data = (await window.api.getDashboard(p)) || {};
      return ok({
        ...data,
        period: data.period || p,
        stats: data.stats || {},
        queue: data.queue || [],
        recentImports: data.recentImports || [],
        recentLogs: Store.mapLogs(data.recentLogs)
      });
    },

    /* ---------- 合同 ---------- */
    async listContracts(filters = {}) {
      const period = filters.period || Store.currentPeriod();
      const list = (await window.api.getContractsSummary(period)) || [];
      let result = list;

      const q = String(filters.q || '').trim().toLowerCase();
      if (q) {
        result = result.filter(c =>
          String(c.contract_no || '').toLowerCase().includes(q) ||
          String(c.customer_name || '').toLowerCase().includes(q) ||
          String(c.email || '').toLowerCase().includes(q)
        );
      }
      if (filters.email === 'empty') result = result.filter(c => !c.email);
      if (filters.email === 'has') result = result.filter(c => !!c.email);
      if (filters.enabled === '0') result = result.filter(c => !c.enabled);
      if (filters.enabled === '1') result = result.filter(c => !!c.enabled);
      return ok(result);
    },

    async getContractDetail(contractNo, period) {
      const currentPeriod = period || Store.currentPeriod();
      const detail = await window.api.getContractDetail(contractNo, currentPeriod);
      if (!detail || !detail.contract) return fail('合同不存在');
      const bills = (detail.bills || []).map(bill => ({
        ...bill,
        sent_count: bill.sent_count || 0,
        versions: bill.versions || []
      }));
      return ok({
        ...detail,
        bills,
        currentBill: detail.currentBill || bills.find(b => b.period === currentPeriod) || null,
        totalSent: detail.totalSent || 0,
        logs: Store.mapLogs(detail.logs)
      });
    },

    async createContract(data) {
      const res = await window.api.createContract(data);
      if (!res || !res.success) return fail(errorOf(res));
      await refresh();
      return ok({ ...data, id: res.id });
    },

    async updateContract(id, data) {
      const res = await window.api.updateContract(id, data);
      if (!res || !res.success) return fail(errorOf(res));
      await refresh();
      return ok(true);
    },

    async deleteContract(id) {
      const res = await window.api.deleteContract(id);
      if (!res || !res.success) return fail(errorOf(res));
      await refresh();
      return ok(true);
    },

    async toggleContract(id) {
      const contract = (Store.db.contracts || []).find(c => c.id === Number(id));
      const enabled = contract && contract.enabled ? 0 : 1;
      const res = await window.api.toggleContract(id, enabled);
      if (!res || !res.success) return fail(errorOf(res));
      await refresh();
      return ok(true);
    },

    /* ---------- 账单 ---------- */
    async updateBill(id, data) {
      const res = await window.api.updateBill(id, data);
      if (!res || !res.success) return fail(errorOf(res));
      await refresh();
      return ok(res.bill);
    },

    async voidBill(id) {
      const res = await window.api.voidBill(id);
      if (!res || !res.success) return fail(errorOf(res));
      await refresh();
      return ok(true);
    },

    async listBillVersions(billId) {
      const versions = await window.api.getBillVersions(billId);
      return ok(versions || []);
    },

    /* ---------- 导入 ---------- */
    async parseImportFiles(filePaths) {
      const paths = Array.isArray(filePaths) ? filePaths : [];
      const data = (await window.api.parseBillFiles(paths)) || {};
      const rows = (data.rows || []).map(row => ({
        ...row,
        file: row.source_file || baseName(row.file_path),
        sheet: row.source_sheet || ''
      }));
      const names = [];
      paths.forEach(p => {
        const name = baseName(p);
        if (name && !names.includes(name)) names.push(name);
      });
      return ok({ rows, fileNames: names });
    },

    async commitImport(rows) {
      const res = await window.api.commitImport(rows);
      if (!res || !res.success) return fail(errorOf(res));
      let batch = null;
      try {
        const batches = (await window.api.getImportBatches()) || [];
        batch = batches.find(b => b.batch_no === res.batch_no) || null;
      } catch (e) {
        console.error('读取导入批次失败', e);
      }
      await refresh();
      if (!batch) {
        batch = { batch_no: res.batch_no, imported_at: Store.now(), rows: [] };
      }
      return ok({
        batch,
        summary: res.summary || { new_contracts: 0, new_bills: 0, updated_bills: 0, failed: 0, created: [] }
      });
    },

    async listImportBatches() {
      const batches = await window.api.getImportBatches();
      return ok(batches || []);
    },

    async undoImportBatch(id) {
      const res = await window.api.undoImportBatch(id);
      if (!res || !res.success) return fail(errorOf(res));
      await refresh();
      return ok(true);
    },

    /* ---------- 发送 ---------- */
    async getSendCandidates(period, tab) {
      const p = period || Store.currentPeriod();
      const data = (await window.api.getSendCandidates(p, tab)) || {};
      const items = (data.items || []).map(item => ({
        ...item,
        contract: item.contract || Store.contract(item.contract_no) || null,
        sent_count: item.sent_count || 0,
        last_sent_at: item.last_sent_at || ''
      }));
      return ok({
        period: data.period || p,
        tab: data.tab || tab,
        status: data.status || '',
        items,
        counts: data.counts || {}
      });
    },

    async sendBatch(billIds, mode = 'separate') {
      const res = await window.api.sendBills({ billIds, mode });
      if (!res || !res.success) return fail(errorOf(res));
      const results = res.results || [];
      const contractSuccess = results
        .filter(item => item.status === 'success')
        .reduce((sum, item) => sum + (item.bills || []).length, 0);
      await refresh();
      return ok({
        success: contractSuccess,
        groups: res.group_count || 0,
        total: res.total || (billIds || []).length
      });
    },

    async sendSingle(billId) {
      const res = await window.api.sendSingle({ billId });
      if (!res || !res.success) return fail(errorOf(res));
      if (!res.success_count) {
        const first = (res.results || [])[0];
        await refresh();
        return fail((first && first.error) || '发送失败，请检查 SMTP 配置与账单附件');
      }
      await refresh();
      return ok(res);
    },

    /* ---------- 发送记录 ---------- */
    async listLogs(filters = {}) {
      const query = { period: filters.period || undefined, q: filters.q || undefined };
      if (filters.status === '成功') query.status = 'success';
      if (filters.status === '失败') query.status = 'failed';
      if (filters.type) query.send_type = filters.type;
      const rows = (await window.api.getLogs(query)) || [];
      return ok(Store.mapLogs(rows));
    },

    async resendLog(id) {
      const source = (Store.db.sendLogs || []).find(l => l.id === Number(id));
      if (!source) return fail('发送记录不存在');
      const res = await window.api.resendEmail({ logEntry: source });
      if (!res || !res.success) return fail(errorOf(res));
      await refresh();
      return ok(true);
    },

    /* ---------- 模板 ---------- */
    async listTemplates() {
      const rows = await window.api.getTemplates();
      return ok(rows || []);
    },

    async saveTemplate(data) {
      const res = await window.api.saveTemplate(data);
      if (!res || !res.success) return fail(errorOf(res));
      await refresh();
      return ok(true);
    },

    async deleteTemplate(id) {
      const res = await window.api.deleteTemplate(id);
      if (!res || !res.success) return fail(errorOf(res));
      await refresh();
      return ok(true);
    },

    async duplicateTemplate(id) {
      const res = await window.api.duplicateTemplate(id);
      if (!res || !res.success) return fail(errorOf(res));
      await refresh();
      return ok(true);
    },

    async setDefaultTemplate(id) {
      const res = await window.api.setDefaultTemplate(id);
      if (!res || !res.success) return fail(errorOf(res));
      await refresh();
      return ok(true);
    },

    /* ---------- SMTP / 设置 ---------- */
    async listSmtp() {
      const rows = (await window.api.getSmtpAccounts()) || [];
      return ok(rows.map(account => ({ ...account, status: '可用' })));
    },

    async saveSmtp(data) {
      const res = await window.api.saveSmtpAccount(data);
      if (!res || !res.success) return fail(errorOf(res));
      await refresh();
      return ok(true);
    },

    async deleteSmtp(id) {
      const res = await window.api.deleteSmtpAccount(id);
      if (!res || !res.success) return fail(errorOf(res));
      await refresh();
      return ok(true);
    },

    async setDefaultSmtp(id) {
      const res = await window.api.setDefaultSmtp(id);
      if (!res || !res.success) return fail(errorOf(res));
      await refresh();
      return ok(true);
    },

    async testSmtp(id) {
      const res = await window.api.testSmtpAccount(id);
      if (!res || !res.success) {
        return fail((res && res.error) || '连接测试失败，请检查服务器、端口与密码/授权码');
      }
      return ok({ message: 'SMTP 连接与认证成功' });
    },

    async getParseRules() {
      const rules = await window.api.getParseRules();
      return ok(rules || {});
    },

    async saveParseRules(rules) {
      const res = await window.api.saveParseRules(rules);
      if (!res || !res.success) return fail(errorOf(res));
      await refresh();
      return ok(true);
    },

    async resetDemo() {
      return fail('数据保存在本地数据库，不支持重置演示数据');
    }
  };

  window.Api = Api;
})();
