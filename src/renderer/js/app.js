/* =========================================================
   app.js —— 路由、App Shell 与页面挂载
   ========================================================= */
(function () {
  const ROUTES = {
    dashboard: { page: 'dashboard', nav: 'dashboard' },
    import: { page: 'import', nav: 'import' },
    'import-records': { page: 'import-records', nav: 'import-records' },
    contracts: { page: 'contracts', nav: 'contracts' },
    'bill-query': { page: 'bill-query', nav: 'bill-query' },
    send: { page: 'send', nav: 'send' },
    logs: { page: 'logs', nav: 'logs' },
    templates: { page: 'templates', nav: 'templates' },
    settings: { page: 'settings', nav: 'settings' }
  };

  function parseHash() {
    const raw = (location.hash || '#/dashboard').replace(/^#\/?/, '');
    const [path, queryString] = raw.split('?');
    const route = path || 'dashboard';
    const query = {};
    new URLSearchParams(queryString || '').forEach((value, key) => { query[key] = value; });
    return { route: ROUTES[route] ? route : 'dashboard', query };
  }

  const App = {
    _token: 0,

    async init() {
      try {
        await Store.load();
      } catch (error) {
        console.error('加载本地数据库失败', error);
      }
      UI.hydrateIcons(document);
      this.updateChrome();
      this.bindShell();
      window.addEventListener('hashchange', () => this.render());
      this.render();
    },

    bindShell() {
      document.getElementById('menuBtn').addEventListener('click', () => {
        document.body.classList.toggle('nav-open');
      });
      document.getElementById('sidebarMask').addEventListener('click', () => {
        document.body.classList.remove('nav-open');
      });
      document.querySelectorAll('.nav-item').forEach(item => {
        item.addEventListener('click', () => document.body.classList.remove('nav-open'));
      });
      document.getElementById('quickImport').addEventListener('click', () => {
        location.hash = '#/import';
      });
      document.getElementById('quickSend').addEventListener('click', () => {
        location.hash = '#/send';
      });
    },

    updateChrome() {
      const period = Store.currentPeriod();
      const chip = document.getElementById('globalPeriodText');
      if (chip) chip.textContent = period;
      const badge = document.getElementById('navSendBadge');
      if (badge) {
        const count = Store.db.bills.filter(b => {
          const c = Store.contract(b.contract_no);
          return b.period === period && b.status === '待发送' && b.amount !== null && c && c.email && c.enabled;
        }).length;
        badge.textContent = count;
        badge.style.display = count ? '' : 'none';
      }
    },

    async render() {
      const token = ++this._token;
      const { route, query } = parseHash();
      const page = window.Pages[ROUTES[route].page];
      const view = document.getElementById('view');
      // 切换页面时关闭上一页遗留的弹窗/抽屉，避免遮挡与错位
      const overlayRoot = document.getElementById('overlayRoot');
      if (overlayRoot) overlayRoot.innerHTML = '';
      document.body.style.overflow = '';
      if (!page) {
        view.innerHTML = UI.emptyState('alert-circle', '页面不存在', '请检查导航链接');
        return;
      }

      this.updateChrome();
      document.getElementById('pageTitle').textContent = page.title;
      document.getElementById('pageSubtitle').textContent = page.subtitle;
      document.title = `${page.title} · 账单推送系统`;
      document.body.dataset.page = route;

      document.querySelectorAll('[data-nav]').forEach(item => {
        const active = item.dataset.nav === ROUTES[route].nav;
        item.classList.toggle('active', active);
        if (active) item.setAttribute('aria-current', 'page');
        else item.removeAttribute('aria-current');
      });

      if (page.enter) page.enter(query);
      try {
        await page.render(view, query);
        if (token !== this._token) return;
        UI.hydrateIcons(view);
        this.updateChrome();
      } catch (error) {
        console.error(error);
        if (token !== this._token) return;
        view.innerHTML = UI.emptyState('alert-circle', '页面加载失败', String(error && error.message ? error.message : error));
      }
    }
  };

  window.App = App;
  App.init().catch(error => console.error('应用初始化失败', error));
})();
