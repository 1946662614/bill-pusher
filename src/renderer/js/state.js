/* =========================================================
   state.js —— 轻量状态层：从本地数据库加载数据并集中管理派生计算
   ========================================================= */
(function () {
  function pad(n) {
    return String(n).padStart(2, '0');
  }

  function currentMonth() {
    const d = new Date();
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  }

  /** 发送记录附件：优先解析 attachment_names，失败时按“、”拆分 attachment */
  function parseAttachments(row) {
    const raw = row && row.attachment_names;
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.filter(Boolean);
      } catch (e) {
        /* 旧数据可能不是 JSON，继续按分隔符拆 */
      }
    }
    const text = String((row && row.attachment) || '');
    return text ? text.split('、').map(s => s.trim()).filter(Boolean) : [];
  }

  function mapLog(row) {
    if (!row) return row;
    return {
      ...row,
      status: row.status === 'success' ? '成功' : '失败',
      type: row.send_type || '批量发送',
      error: row.error_msg || '',
      attachments: parseAttachments(row)
    };
  }

  function emptyDb() {
    return {
      currentPeriod: '',
      periods: [],
      contracts: [],
      bills: [],
      billVersions: [],
      importBatches: [],
      sendLogs: [],
      templates: [],
      smtpAccounts: [],
      settings: {},
      parseRules: {
        contractCell: 'A4',
        customerCells: ['A7', 'A5'],
        periodKeywords: ['账期', '账单月份', '费用月份'],
        amountKeywords: ['本期合计', '合计', '应收金额', '账单金额']
      },
      counters: {}
    };
  }

  const Store = {
    db: emptyDb(),

    /** 从后端拉取全量数据（启动时调用） */
    async load() {
      if (!window.api || typeof window.api.getBootstrap !== 'function') {
        throw new Error('未检测到本地数据接口，请通过 Electron 客户端启动');
      }
      const raw = await window.api.getBootstrap();
      const prevPeriod = this.db ? this.db.currentPeriod : '';
      this.db = this.mapBootstrap(raw);
      if (prevPeriod && this.db.periods.includes(prevPeriod)) {
        this.db.currentPeriod = prevPeriod;
      }
      return this.db;
    },

    /** 重新拉取数据并替换当前 db */
    async refresh() {
      await this.load();
      if (window.App && window.App.updateChrome) window.App.updateChrome();
      return this.db;
    },

    /** 把后端 bootstrap 响应映射为页面使用的数据形状 */
    mapBootstrap(raw) {
      const data = raw || {};
      const db = emptyDb();
      db.contracts = data.contracts || [];
      db.bills = data.bills || [];
      db.billVersions = data.bill_versions || [];
      db.importBatches = data.import_batches || [];
      db.sendLogs = (data.send_logs || []).map(mapLog);
      db.templates = data.templates || [];
      db.smtpAccounts = (data.smtp_accounts || []).map(account => ({ ...account, status: '可用' }));
      db.settings = data.settings || {};
      db.parseRules = data.parse_rules || db.parseRules;

      const periods = new Set(data.periods || []);
      db.bills.forEach(bill => {
        if (bill.period) periods.add(bill.period);
      });
      db.periods = Array.from(periods).sort().reverse();
      db.currentPeriod = db.periods[0] || currentMonth();
      return db;
    },

    mapLogs(rows) {
      return (rows || []).map(mapLog);
    },

    /** 数据已是真实数据库，这里只刷新壳层展示 */
    save() {
      if (window.App && window.App.updateChrome) window.App.updateChrome();
    },

    periods() {
      const set = new Set(this.db.periods || []);
      (this.db.bills || []).forEach(bill => {
        if (bill.period) set.add(bill.period);
      });
      if (this.db.currentPeriod) set.add(this.db.currentPeriod);
      return Array.from(set).sort().reverse();
    },

    currentPeriod() {
      return this.db.currentPeriod || this.periods()[0] || currentMonth();
    },

    setPeriod(period) {
      this.db.currentPeriod = period;
      this.save();
    },

    nextId(kind) {
      this.db.counters = this.db.counters || {};
      this.db.counters[kind] = (this.db.counters[kind] || 1) + 1;
      this.save();
      return this.db.counters[kind] - 1;
    },

    contract(contractNo) {
      return (this.db.contracts || []).find(c => c.contract_no === contractNo) || null;
    },

    billOf(contractNo, period) {
      return (this.db.bills || []).find(b => b.contract_no === contractNo && b.period === period) || null;
    },

    billsOf(contractNo) {
      return (this.db.bills || [])
        .filter(b => b.contract_no === contractNo)
        .sort((a, b) => String(b.period).localeCompare(String(a.period)));
    },

    billById(id) {
      return (this.db.bills || []).find(b => b.id === Number(id)) || null;
    },

    sentCount(billId) {
      return (this.db.sendLogs || []).filter(l => l.bill_id === Number(billId) && l.status === '成功').length;
    },

    monthSendCount(contractNo, period) {
      return (this.db.sendLogs || []).filter(l => l.contract_no === contractNo && l.period === period && l.status === '成功').length;
    },

    lastSent(contractNo, period) {
      const list = (this.db.sendLogs || [])
        .filter(l => l.contract_no === contractNo && l.period === period && l.status === '成功')
        .sort((a, b) => String(b.sent_at).localeCompare(String(a.sent_at)));
      return list[0] || null;
    },

    defaultTemplate() {
      return (this.db.templates || []).find(t => t.is_default) || (this.db.templates || [])[0] || null;
    },

    renderTemplate(text, vars) {
      if (!text) return '';
      return text.replace(/\{([^}]+)\}/g, (match, key) => {
        const k = String(key).trim();
        return vars[k] !== undefined && vars[k] !== null && vars[k] !== '' ? String(vars[k]) : match;
      });
    },

    now() {
      const d = new Date();
      const p = n => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
    },

    today() {
      const d = new Date();
      const p = n => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    },

    money(value) {
      if (value === null || value === undefined || value === '') return '—';
      return '¥' + Number(value).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    },

    shortTime(str) {
      if (!str) return '—';
      return str.length > 10 ? str.slice(5) : str;
    }
  };

  window.Store = Store;
})();
