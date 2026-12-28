      /* ============================================================================
       * KONFIGURASI BACKEND GOOGLE APPS SCRIPT (HOSTING VERCEL + GAS BACKEND)
       * Di Vercel, permintaan otomatis melewati proxy /api/gas (region sin1)
       * yang membaca env GAS_WEB_APP_URL (dengan fallback URL di bawah).
       * ============================================================================ */
      var GAS_WEB_APP_URL = 'https://script.google.com/macros/s/AKfycbwzAVxWtYZIIseOtEfVsuJ-9316qUehLYPstnp1pD2uwHGVZY6POwbnnbxtPYTuECYBMQ/exec';
      var VERCEL_PROXY_PATH = '/api/gas';
      var STORAGE_API_URL_KEY = 'AUDIT5S_GAS_API_URL';
      var STORAGE_PUBLIC_CFG_KEY = 'AUDIT5S_PUBLIC_CFG_V1';
      var STORAGE_BOOT_CACHE_KEY = 'AUDIT5S_BOOT_CACHE_V1';
      var STORAGE_PAGE_CACHE_KEY = 'AUDIT5S_PAGE_CACHE_V1';
      var USE_VERCEL_PROXY = (typeof window !== 'undefined' && /^https?:$/i.test(window.location.protocol));
      var INFLIGHT_RPC = {};
      var BG_SYNC_COUNT = 0;

      function setBgSyncActive(delta) {
        BG_SYNC_COUNT = Math.max(0, BG_SYNC_COUNT + delta);
        var bar = document.getElementById('bgSyncBar');
        if (bar) bar.classList.toggle('active', BG_SYNC_COUNT > 0);
      }

      function getGasApiUrl() {
        var saved = localStorage.getItem(STORAGE_API_URL_KEY);
        if (saved && /^https:\/\/script\.google\.com\/macros\/s\/.+\/exec/i.test(saved.trim())) {
          return saved.trim();
        }
        if (GAS_WEB_APP_URL && GAS_WEB_APP_URL.indexOf('PASTE_DEPLOYMENT_ID_HERE') === -1) {
          return GAS_WEB_APP_URL.trim();
        }
        return '';
      }

      function applyPublicConfigToUi(cfg) {
        if (!cfg) return;
        var compEl = document.getElementById('loginCompanyName');
        var titleEl = document.getElementById('loginAppTitle');
        var brandEl = document.getElementById('loginBrandMark');
        var devCred = document.getElementById('loginDeveloperCredit');
        if (compEl) compEl.textContent = cfg.companyName || 'PT. Handal Indonesia Motor';
        if (titleEl) titleEl.textContent = cfg.appTitle || '5S Audit Management System';
        document.title = cfg.appTitle || '5S Audit Management System';
        if (cfg.companyLogoUrl && brandEl) {
          brandEl.innerHTML = '<img src="' + esc(cfg.companyLogoUrl) + '" style="width:100%;height:100%;object-fit:contain;border-radius:8px;background:#fff;padding:2px;">';
        }
        if (devCred) devCred.textContent = 'Developer by ' + (cfg.developerName || 'GA-EHS Purwakarta');
      }

      function openBackendConfigModal() {
        var curr = getGasApiUrl();
        openModal('Konfigurasi Koneksi Backend Apps Script',
          '<div class="alert-banner alert-info" style="font-size:12.5px;">Masukkan URL Web App Google Apps Script (berakhiran <code>/exec</code>) yang telah di-deploy dengan akses <b>Anyone</b>.</div>' +
          '<div class="form-group"><label class="form-label">URL Web App Google Apps Script *</label>' +
          '<input id="cfgGasUrl" class="form-control" value="' + esc(curr) + '" placeholder="https://script.google.com/macros/s/.../exec"></div>',
          '<button type="button" class="btn btn-outline" onclick="closeModal()">Batal</button>' +
          '<button type="button" class="btn btn-primary" onclick="saveBackendConfigModal()">Simpan &amp; Tes Koneksi</button>',
          'modal-sm'
        );
      }

      function saveBackendConfigModal() {
        var val = document.getElementById('cfgGasUrl').value.trim();
        if (!/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec/i.test(val)) {
          showToast('URL tidak valid. Harus berawal https://script.google.com/macros/s/... dan berakhiran /exec', 'warning');
          return;
        }
        localStorage.setItem(STORAGE_API_URL_KEY, val);
        closeModal();
        checkBackendConnection();
      }

      function checkBackendConnection() {
        var el = document.getElementById('backendStatusText');
        try {
          var cachedCfg = JSON.parse(localStorage.getItem(STORAGE_PUBLIC_CFG_KEY) || 'null');
          if (cachedCfg) applyPublicConfigToUi(cachedCfg);
        } catch (eCache) { }
        var hasNative = (typeof google !== 'undefined' && google.script && google.script.run);
        var apiUrl = getGasApiUrl();
        if (!hasNative && !apiUrl && !USE_VERCEL_PROXY) {
          if (el) el.innerHTML = '<span style="color:var(--red-600);font-weight:600;">URL Backend GAS belum diatur</span>';
          return;
        }
        if (el) el.textContent = 'Koneksi Backend: Menghubungkan...';
        runGas('getPublicConfig').then(function (cfg) {
          if (el) el.innerHTML = '<span style="color:var(--emerald-600);font-weight:600;">● Terhubung ke Apps Script</span>';
          if (cfg) {
            applyPublicConfigToUi(cfg);
            try { localStorage.setItem(STORAGE_PUBLIC_CFG_KEY, JSON.stringify(cfg)); } catch (eSave) { }
          }
        }).catch(function (err) {
          if (el) el.innerHTML = '<span style="color:var(--red-600);font-weight:600;">● Gagal terhubung</span>';
        });
      }

      function persistPageCache() {
        if (!APP.token) return;
        try {
          var slimData = {};
          var keys = ['saDash', 'dhDash', 'auditorDash', 'assessments', 'scheduledPeriods', 'schedules', 'scheduleAuditors', 'forms', 'docRules', 'areas', 'users', 'reports', 'reportsFilterKey', 'logs', 'logTypes', 'sysSettings', 'gradeSettings', 'auditorHistory'];
          for (var i = 0; i < keys.length; i++) {
            if (APP.pageData[keys[i]] !== undefined) slimData[keys[i]] = APP.pageData[keys[i]];
          }
          sessionStorage.setItem(STORAGE_PAGE_CACHE_KEY, JSON.stringify({
            token: APP.token,
            syncVersion: LIVE_STATE.syncVersion || '',
            pageVersions: APP.pageVersions || {},
            pageData: slimData
          }));
        } catch (e) { }
      }

      function restorePageCache(token) {
        try {
          var raw = sessionStorage.getItem(STORAGE_PAGE_CACHE_KEY);
          if (!raw) return false;
          var parsed = JSON.parse(raw);
          if (!parsed || parsed.token !== token) return false;
          APP.pageData = parsed.pageData || {};
          APP.pageVersions = parsed.pageVersions || {};
          if (parsed.syncVersion && !LIVE_STATE.syncVersion) LIVE_STATE.syncVersion = parsed.syncVersion;
          return true;
        } catch (e) {
          return false;
        }
      }

      function clearSessionCaches() {
        try { sessionStorage.removeItem(STORAGE_BOOT_CACHE_KEY); } catch (e) { }
        try { sessionStorage.removeItem(STORAGE_PAGE_CACHE_KEY); } catch (e2) { }
      }

      function renderPageSkeleton(kind) {
        var host = document.getElementById('pageContent');
        if (!host) return;
        if (kind === 'dashboard') {
          host.innerHTML =
            '<div class="forms-showcase-wrap" style="padding-bottom:26px;">' +
            '<div class="kpi-grid">' +
            '<div class="skel-card"><div class="skel-box" style="height:68px;"></div></div>' +
            '<div class="skel-card"><div class="skel-box" style="height:68px;"></div></div>' +
            '<div class="skel-card"><div class="skel-box" style="height:68px;"></div></div>' +
            '<div class="skel-card"><div class="skel-box" style="height:68px;"></div></div>' +
            '</div>' +
            '<div class="grid-2">' +
            '<div class="skel-card"><div class="skel-box" style="height:220px;"></div></div>' +
            '<div class="skel-card"><div class="skel-box" style="height:220px;"></div></div>' +
            '</div>' +
            '</div>';
          return;
        }
        if (kind === 'cards') {
          host.innerHTML =
            '<div class="forms-showcase-wrap" style="padding-bottom:26px;">' +
            '<div class="skel-card" style="margin-bottom:14px;"><div class="skel-box" style="height:54px;"></div></div>' +
            '<div class="grid-2">' +
            '<div class="skel-card"><div class="skel-box" style="height:130px;"></div></div>' +
            '<div class="skel-card"><div class="skel-box" style="height:130px;"></div></div>' +
            '</div>' +
            '</div>';
          return;
        }
        host.innerHTML =
          '<div class="forms-showcase-wrap" style="padding-bottom:26px;">' +
          '<div class="skel-card" style="margin-bottom:14px;"><div class="skel-box" style="height:48px;"></div></div>' +
          '<div class="skel-card">' +
          '<div class="skel-box" style="height:38px;margin-bottom:12px;"></div>' +
          '<div class="skel-row"><div class="skel-box" style="height:22px;flex:1;"></div><div class="skel-box" style="height:22px;width:90px;"></div></div>' +
          '<div class="skel-row"><div class="skel-box" style="height:22px;flex:1;"></div><div class="skel-box" style="height:22px;width:90px;"></div></div>' +
          '<div class="skel-row"><div class="skel-box" style="height:22px;flex:1;"></div><div class="skel-box" style="height:22px;width:90px;"></div></div>' +
          '<div class="skel-row"><div class="skel-box" style="height:22px;flex:1;"></div><div class="skel-box" style="height:22px;width:90px;"></div></div>' +
          '</div>' +
          '</div>';
      }

      var PREFETCH_DONE_VERSION = '';
      function scheduleBackgroundPrefetch() {
        if (!APP.token || !APP.user) return;
        var ver = LIVE_STATE.syncVersion || 'init';
        if (PREFETCH_DONE_VERSION === ver) return;
        PREFETCH_DONE_VERSION = ver;

        var queue = [];
        if (APP.user.Role === 'Super Admin') {
          if (!isPageCacheFresh('assessments')) {
            queue.push(function () {
              return runGas('getAssessmentsList', APP.token, {}).then(function (r) {
                APP.pageData.assessments = r.assessments || [];
                if (r.scheduledPeriods) APP.pageData.scheduledPeriods = r.scheduledPeriods;
                markPageCacheFresh('assessments');
              });
            });
          }
          if (!isPageCacheFresh('schedules')) {
            queue.push(function () {
              return runGas('getSchedules', APP.token, {}).then(function (r) {
                APP.pageData.schedules = r.schedules || [];
                if (r.auditors) APP.pageData.scheduleAuditors = r.auditors;
                markPageCacheFresh('schedules');
              });
            });
          }
          if (!isPageCacheFresh('forms')) {
            queue.push(function () {
              return runGas('getForms', APP.token).then(function (r) {
                APP.pageData.forms = r.forms || [];
                markPageCacheFresh('forms');
              });
            });
          }
          if (isPrimarySuperAdmin() && !isPageCacheFresh('users')) {
            queue.push(function () {
              return runGas('getUsers', APP.token).then(function (r) {
                APP.pageData.users = r.users || [];
                markPageCacheFresh('users');
              });
            });
          }
        } else if (APP.user.Role === 'Dept Head') {
          if (!isPageCacheFresh('assessments')) {
            queue.push(function () {
              return runGas('getAssessmentsList', APP.token, {}).then(function (r) {
                APP.pageData.assessments = r.assessments || [];
                if (r.scheduledPeriods) APP.pageData.scheduledPeriods = r.scheduledPeriods;
                markPageCacheFresh('assessments');
              });
            });
          }
          if (!isPageCacheFresh('schedules')) {
            queue.push(function () {
              return runGas('getSchedules', APP.token, {}).then(function (r) {
                APP.pageData.schedules = r.schedules || [];
                markPageCacheFresh('schedules');
              });
            });
          }
        } else {
          if (!isPageCacheFresh('auditorHistory')) {
            queue.push(function () {
              return runGas('getAssessmentsList', APP.token, {}).then(function (r) {
                APP.pageData.auditorHistory = (r.assessments || []).filter(function (a) { return a.Status !== 'Belum Dinilai'; });
                markPageCacheFresh('auditorHistory');
              });
            });
          }
        }

        function runNext(idx) {
          if (idx >= queue.length || !APP.token) return;
          setTimeout(function () {
            if (!APP.token || document.hidden) return;
            queue[idx]().catch(function () { }).then(function () {
              runNext(idx + 1);
            });
          }, idx === 0 ? 450 : 250);
        }
        runNext(0);
      }

      /* ============================================================================
       * GLOBAL STATE & API RPC WRAPPER (BLOGGER FETCH + GAS FALLBACK)
       * ============================================================================ */
      var APP = {
        token: null,
        user: null,
        settings: {},
        categories: [],
        grades: [],
        docSettings: [],
        areas: [],
        notifications: [],
        currentPage: 'dashboard',
        pageData: {},
        pageVersions: {},
        detailCache: {},
        detailImagesCache: {},
        wizard: {
          assessment: null,
          categories: [],
          questions: [],
          docRules: [],
          answers: {},
          evidence: [],
          evidenceImages: {},
          verificationHistory: [],
          stepIndex: 0, // 0: Task, 1..5: Categories, 6: Review, 7: Submit
          subStep: 'questions', // 'questions' | 'docs'
          dirty: false,
          savePromise: null,
          submitting: false
        }
      };

      var STORAGE_TOKEN_KEY = 'AUDIT5S_SESSION_TOKEN';

      function normalizeBackendError(msg) {
        var clean = String(msg || 'Terjadi kesalahan server.');
        if (clean.indexOf('AUTH_EXPIRED') !== -1 || clean.indexOf('AUTH_INVALID') !== -1) {
          handleSessionExpired(clean.replace(/^AUTH_[A-Z]+:\s*/, ''));
        }
        return new Error(clean.replace(/^(AUTH_[A-Z]+|FORBIDDEN):\s*/, ''));
      }

      var LIVE_READ_ACTIONS = {
        getPublicConfig: 1, getSessionUser: 1, getBootstrapData: 1, getSyncPulse: 1,
        getSuperAdminDashboard: 1, getDeptHeadDashboard: 1, getAuditorDashboard: 1, getAssessmentsList: 1,
        getAssessmentDetail: 1, getEvidenceImages: 1, getSchedules: 1, getForms: 1,
        getFormDetail: 1, getDocumentationSettings: 1, getAreas: 1,
        getUsers: 1, getAuditorHistory: 1, getReportsData: 1, getActivityLogs: 1,
        getSystemSettings: 1, runSystemDiagnostics: 1, getAssessmentForWizard: 1,
        exportAssessmentPdf: 1, exportSummaryPdf: 1, exportReportsExcel: 1
      };

      function notifyLiveDataChanged(fnName) {
        if (LIVE_READ_ACTIONS[fnName]) return;
        APP.pageVersions = {};
        PREFETCH_DONE_VERSION = '';
        if (fnName === 'submitAssessment' || fnName === 'verifyAssessment' || fnName === 'saveAssessmentDraft' || fnName === 'uploadEvidencePhoto' || fnName === 'deleteEvidencePhoto' || fnName === 'updateEvidenceCaption') {
          APP.detailCache = {};
          APP.detailImagesCache = {};
          APP.pdfCache = {};
        }
        persistPageCache();
        try { localStorage.setItem('him_5s_sync_ping', String(Date.now())); } catch (e) { }
        try {
          if (LIVE_STATE && LIVE_STATE.bc) {
            LIVE_STATE.bc.postMessage({ type: 'changed', action: fnName, ts: Date.now() });
          }
        } catch (e2) { }
      }

      function isPageCacheFresh(key) {
        return !!(APP.pageVersions && APP.pageVersions[key] && LIVE_STATE.syncVersion && APP.pageVersions[key] === LIVE_STATE.syncVersion);
      }

      function markPageCacheFresh(key) {
        if (!APP.pageVersions) APP.pageVersions = {};
        APP.pageVersions[key] = LIVE_STATE.syncVersion || ('v_' + Date.now());
        persistPageCache();
      }

      function executeGasFetch(targetUrl, bodyStr) {
        return fetch(targetUrl, {
          method: 'POST',
          redirect: 'follow',
          headers: {
            'Content-Type': 'text/plain;charset=utf-8'
          },
          body: bodyStr
        });
      }

      function runGas(fnName) {
        var args = Array.prototype.slice.call(arguments, 1);

        // Mode 1: Jika dibuka langsung dari Apps Script HtmlService (?preview=1)
        if (typeof google !== 'undefined' && google.script && google.script.run) {
          return new Promise(function (resolve, reject) {
            google.script.run
              .withSuccessHandler(function (res) {
                notifyLiveDataChanged(fnName);
                resolve(res);
              })
              .withFailureHandler(function (err) {
                reject(normalizeBackendError((err && err.message) ? err.message : err));
              })[fnName].apply(google.script.run, args);
          });
        }

        // Deduplikasi panggilan READ yang identik agar tidak menumpuk request ke Apps Script
        var isRead = !!LIVE_READ_ACTIONS[fnName] && fnName !== 'exportAssessmentPdf' && fnName !== 'exportSummaryPdf' && fnName !== 'exportReportsExcel';
        var dedupKey = '';
        if (isRead) {
          try { dedupKey = fnName + ':' + JSON.stringify(args); } catch (eK) { dedupKey = ''; }
          if (dedupKey && INFLIGHT_RPC[dedupKey]) {
            return INFLIGHT_RPC[dedupKey];
          }
        }

        var customSaved = '';
        try { customSaved = String(localStorage.getItem(STORAGE_API_URL_KEY) || '').trim(); } catch (eLs) { }
        var directUrl = getGasApiUrl();
        var useProxyNow = USE_VERCEL_PROXY && !customSaved;

        if (!useProxyNow && !directUrl) {
          return Promise.reject(new Error('URL Backend Google Apps Script belum diatur.'));
        }

        var bodyStr = JSON.stringify({
          action: fnName,
          args: args
        });

        var showBgBar = isRead && fnName !== 'getSyncPulse' && fnName !== 'getPublicConfig';
        if (showBgBar) setBgSyncActive(1);

        var primaryUrl = useProxyNow ? VERCEL_PROXY_PATH : directUrl;
        var reqProm = executeGasFetch(primaryUrl, bodyStr)
          .then(function (resp) {
            // Fallback otomatis ke URL GAS langsung jika /api/gas tidak tersedia (misal dibuka lokal tanpa vercel dev)
            if (useProxyNow && (resp.status === 404 || resp.status === 405) && directUrl) {
              USE_VERCEL_PROXY = false;
              return executeGasFetch(directUrl, bodyStr);
            }
            return resp;
          })
          .then(function (resp) {
            if (!resp.ok) {
              return resp.text().then(function (errTxt) {
                try {
                  var pErr = JSON.parse(errTxt);
                  if (pErr && pErr.error) throw normalizeBackendError(pErr.error);
                } catch (inner) {
                  if (inner && inner.message && inner.message.indexOf('Unexpected') === -1) throw inner;
                }
                throw new Error('HTTP ' + resp.status + ' dari server Google Apps Script.');
              });
            }
            return resp.text();
          })
          .then(function (text) {
            var parsed = null;
            try {
              parsed = JSON.parse(text);
            } catch (e) {
              throw new Error('Respons server bukan JSON valid. Pastikan Apps Script di-deploy dengan akses "Anyone" dan URL berakhiran /exec.');
            }
            if (!parsed || !parsed.ok) {
              throw normalizeBackendError(parsed && parsed.error ? parsed.error : 'Permintaan gagal diproses.');
            }
            notifyLiveDataChanged(fnName);
            return parsed.result;
          })
          .catch(function (err) {
            if (err && err.name === 'TypeError') {
              throw new Error('Gagal menghubungi server Apps Script. Periksa koneksi internet atau izin deployment Web App ("Anyone").');
            }
            throw err;
          })
          .finally(function () {
            if (showBgBar) setBgSyncActive(-1);
            if (dedupKey) delete INFLIGHT_RPC[dedupKey];
          });

        if (dedupKey) INFLIGHT_RPC[dedupKey] = reqProm;
        return reqProm;
      }

      function setLoading(show, text) {
        var el = document.getElementById('loadingOverlay');
        document.getElementById('loadingText').textContent = text || 'Memproses data...';
        el.classList.toggle('hidden', !show);
      }

      function showToast(message, type, opts) {
        if (type === 'success' && !(opts && opts.toastOnly) && !/disinkronkan secara realtime|dari cache|Caption foto disimpan/i.test(String(message || ''))) {
          showSubmitSuccessCheckmark('Berhasil!', message, 1100);
          return;
        }
        var stack = document.getElementById('toastStack');
        var div = document.createElement('div');
        div.className = 'toast ' + (type || 'info');
        div.innerHTML = '<div style="flex:1;">' + esc(message) + '</div>' +
          '<button onclick="this.parentElement.remove()" style="background:none;border:none;color:#fff;cursor:pointer;font-weight:700;">✕</button>';
        stack.appendChild(div);
        setTimeout(function () { if (div.parentNode) div.remove(); }, 4500);
      }

      function esc(str) {
        return String(str === null || str === undefined ? '' : str)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#39;');
      }

      function fmtNum(n, dec) {
        var v = Number(n || 0);
        return isNaN(v) ? '0' : v.toFixed(dec !== undefined ? dec : 2);
      }

      function fmtDate(iso) {
        if (!iso) return '-';
        var s = String(iso);
        return s.length >= 10 ? s.substring(0, 10) : s;
      }

      function fmtDateTime(iso) {
        if (!iso) return '-';
        var s = String(iso);
        return s.replace('T', ' ').substring(0, 16);
      }

      var ID_MONTH_NAMES = [
        'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
        'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
      ];

      function formatPeriodLabel(val) {
        if (val === null || val === undefined || val === '') return '-';
        var s = String(val).trim();
        if (!s) return '-';
        if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
          var d = new Date(s);
          if (!isNaN(d.getTime())) {
            var jkt = new Date(d.getTime() + 7 * 60 * 60 * 1000);
            var m = jkt.getUTCMonth();
            var y = jkt.getUTCFullYear();
            if (m >= 0 && m < 12) return ID_MONTH_NAMES[m] + ' ' + y;
          }
        }
        var ymMatch = s.match(/^(\d{4})-(\d{2})$/);
        if (ymMatch) {
          var idx = parseInt(ymMatch[2], 10) - 1;
          if (idx >= 0 && idx < 12) return ID_MONTH_NAMES[idx] + ' ' + ymMatch[1];
        }
        return s;
      }

      function parsePeriodMonthYear(periodVal, fallbackMonth, fallbackYear) {
        var now = new Date();
        var m = Number(fallbackMonth || 0);
        var y = Number(fallbackYear || 0);
        var label = formatPeriodLabel(periodVal);
        if (label && label !== '-') {
          var lower = label.toLowerCase();
          for (var i = 0; i < ID_MONTH_NAMES.length; i++) {
            if (lower.indexOf(ID_MONTH_NAMES[i].toLowerCase()) !== -1) {
              m = i + 1;
              break;
            }
          }
          var yrMatch = label.match(/\b(20\d{2})\b/);
          if (yrMatch) y = parseInt(yrMatch[1], 10);
        }
        if (m < 1 || m > 12) m = now.getMonth() + 1;
        if (y < 2000 || y > 2100) y = now.getFullYear();
        return { month: m, year: y };
      }

      function renderPeriodSelectRowHtml(monthId, yearId, monthNum, yearNum) {
        var curYear = new Date().getFullYear();
        var startYr = Math.min(curYear - 1, yearNum || curYear);
        var endYr = Math.max(curYear + 4, yearNum || curYear);
        var monthOpts = ID_MONTH_NAMES.map(function (name, idx) {
          var val = idx + 1;
          return '<option value="' + val + '"' + (val === monthNum ? ' selected' : '') + '>' + esc(name) + '</option>';
        }).join('');
        var yearOpts = '';
        for (var y = startYr; y <= endYr; y++) {
          yearOpts += '<option value="' + y + '"' + (y === yearNum ? ' selected' : '') + '>' + y + '</option>';
        }
        return '<div class="form-row">' +
          '<div class="form-group"><label class="form-label">Bulan Periode Audit *</label><select id="' + esc(monthId) + '" class="form-control">' + monthOpts + '</select></div>' +
          '<div class="form-group"><label class="form-label">Tahun Periode Audit *</label><select id="' + esc(yearId) + '" class="form-control">' + yearOpts + '</select></div>' +
          '</div>';
      }

      function statusBadge(status) {
        var map = {
          'Belum Dinilai': 'badge-gray',
          'Draft': 'badge-blue',
          'Menunggu Verifikasi': 'badge-amber',
          'Disetujui': 'badge-green',
          'Perlu Revisi': 'badge-red',
          'Active': 'badge-green',
          'Inactive': 'badge-gray',
          'Published': 'badge-green',
          'Archived': 'badge-gray',
          'Scheduled': 'badge-blue',
          'Submitted': 'badge-amber',
          'Completed': 'badge-green',
          'Revision': 'badge-red'
        };
        var cls = map[status] || 'badge-gray';
        return '<span class="badge ' + cls + '">' + esc(status || '-') + '</span>';
      }

      function gradeBadge(grade) {
        if (!grade || grade === '-') return '<span class="badge badge-gray">-</span>';
        var gObj = (APP.grades || []).filter(function (g) { return g.Grade_Name === grade; })[0];
        var color = gObj ? gObj.Color_Hex : '#1E293B';
        return '<span class="badge" style="background:' + esc(color) + '1A;color:' + esc(color) + ';border:1px solid ' + esc(color) + '40;">' + esc(grade) + '</span>';
      }

      function scoreLabel(s) {
        var n = parseInt(s, 10);
        if (n === 4) return '4 - Sangat Baik';
        if (n === 3) return '3 - Baik';
        if (n === 2) return '2 - Kurang';
        if (n === 1) return '1 - Sangat Kurang';
        return 'Belum Dinilai';
      }

      /* ============================================================================
       * INITIALIZATION & AUTHENTICATION
       * ============================================================================ */
      function mountAudit5sFullscreen() {
        var root = document.getElementById('audit5sRoot');
        if (!root) return;
        // Pindahkan langsung ke body agar bebas dari pembungkus sempit/overflow template Blogger
        if (root.parentElement !== document.body) {
          document.body.appendChild(root);
        }
        document.documentElement.classList.add('audit5s-lock');
        document.body.classList.add('audit5s-lock');
      }

      var LIVE_STATE = {
        clockTimer: null,
        syncTimer: null,
        autoSyncEnabled: true,
        syncVersion: '',
        pulseInFlight: false,
        inFlight: false,
        bc: null,
        listenersBound: false,
        lastSyncText: ''
      };

      function startLiveClock() {
        var days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
        var months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
        function tick() {
          var now = new Date();
          var dEl = document.getElementById('liveClockDate');
          var tEl = document.getElementById('liveClockTime');
          if (dEl) {
            dEl.textContent = days[now.getDay()] + ', ' + ('0' + now.getDate()).slice(-2) + ' ' + months[now.getMonth()] + ' ' + now.getFullYear();
          }
          if (tEl) {
            tEl.textContent = ('0' + now.getHours()).slice(-2) + ':' + ('0' + now.getMinutes()).slice(-2) + ':' + ('0' + now.getSeconds()).slice(-2);
          }
        }
        tick();
        if (LIVE_STATE.clockTimer) clearInterval(LIVE_STATE.clockTimer);
        LIVE_STATE.clockTimer = setInterval(tick, 1000);
      }

      function updateLiveSyncBadge() {
        var btn = document.getElementById('liveSyncBtn');
        var lbl = document.getElementById('liveSyncLabel');
        if (!btn || !lbl) return;
        btn.classList.toggle('paused', !LIVE_STATE.autoSyncEnabled);
        lbl.textContent = 'LIVE';
      }

      function bindLiveSyncEvents() {
        if (LIVE_STATE.listenersBound) return;
        LIVE_STATE.listenersBound = true;
        try {
          if (typeof BroadcastChannel !== 'undefined') {
            LIVE_STATE.bc = new BroadcastChannel('him_5s_live_sync');
            LIVE_STATE.bc.onmessage = function () {
              checkLivePulse(true);
            };
          }
        } catch (e) { }
        window.addEventListener('storage', function (ev) {
          if (ev && ev.key === 'him_5s_sync_ping') checkLivePulse(true);
        });
        document.addEventListener('visibilitychange', function () {
          if (!document.hidden && APP.token && APP.user) checkLivePulse(false);
        });
        window.addEventListener('focus', function () {
          if (APP.token && APP.user) checkLivePulse(false);
        });
      }

      function startLiveSync() {
        bindLiveSyncEvents();
        if (LIVE_STATE.syncTimer) clearInterval(LIVE_STATE.syncTimer);
        LIVE_STATE.syncTimer = setInterval(function () {
          if (LIVE_STATE.autoSyncEnabled) checkLivePulse(false);
        }, 4000);
      }

      function checkLivePulse(forceRefresh) {
        if (!APP.token || !APP.user || document.hidden) return;
        if (LIVE_STATE.pulseInFlight || LIVE_STATE.inFlight) return;
        var modalOpen = document.getElementById('modalRoot') && document.getElementById('modalRoot').innerHTML.trim() !== '';
        var loadingOpen = document.getElementById('loadingOverlay') && !document.getElementById('loadingOverlay').classList.contains('hidden');
        if (modalOpen || loadingOpen) return;

        LIVE_STATE.pulseInFlight = true;
        runGas('getSyncPulse', APP.token)
          .then(function (pulse) {
            LIVE_STATE.pulseInFlight = false;
            var nextVer = (pulse && pulse.version) ? String(pulse.version) : '';
            if (!LIVE_STATE.syncVersion && nextVer && !forceRefresh) {
              LIVE_STATE.syncVersion = nextVer;
              return;
            }
            if (forceRefresh || (nextVer && nextVer !== LIVE_STATE.syncVersion)) {
              if (nextVer) LIVE_STATE.syncVersion = nextVer;
              silentLiveRefresh(false);
            }
          })
          .catch(function (err) {
            LIVE_STATE.pulseInFlight = false;
            if (err && /sesi|login|berakhir/i.test(String(err.message || ''))) {
              handleSessionExpired(err.message);
            }
          });
      }

      function handleLiveBadgeClick() {
        silentLiveRefresh(true);
      }

      function silentLiveRefresh(manualToast) {
        if (!APP.token || !APP.user || LIVE_STATE.inFlight) return;
        var modalOpen = document.getElementById('modalRoot') && document.getElementById('modalRoot').innerHTML.trim() !== '';
        var loadingOpen = document.getElementById('loadingOverlay') && !document.getElementById('loadingOverlay').classList.contains('hidden');
        if (modalOpen || loadingOpen) return;
        if (APP.currentPage === 'assessment-wizard' && !manualToast) return;

        var activeEl = document.activeElement;
        var contentEl = document.getElementById('pageContent');
        var isTypingInPage = !manualToast && activeEl && contentEl && contentEl.contains(activeEl) &&
          /^(INPUT|TEXTAREA|SELECT)$/i.test(activeEl.tagName);
        if (isTypingInPage) return;

        var mainArea = document.querySelector('.main-area');
        var prevScroll = mainArea ? mainArea.scrollTop : 0;
        LIVE_STATE.inFlight = true;

        runGas('getBootstrapData', APP.token).then(function (boot) {
          APP.notifications = boot.notifications || [];
          APP.areas = boot.areas || [];
          if (boot.settings) APP.settings = boot.settings;
          if (boot.syncVersion) LIVE_STATE.syncVersion = String(boot.syncVersion);
          APP.pageData.areas = APP.areas;
          markPageCacheFresh('areas');
          renderNotifications();
          var devFt = document.getElementById('appDeveloperFooter');
          if (devFt) devFt.textContent = 'Developer by ' + ((APP.settings && APP.settings.DEVELOPER_NAME) || 'GA-EHS Purwakarta');
          if (usesDesktopSidebar()) renderSidebarMenu();
          else renderAuditorBottomNav();

          var p = APP.currentPage;
          var prom = null;
          if (p === 'dashboard') {
            if (isSuperAdmin()) {
              prom = runGas('getSuperAdminDashboard', APP.token, SA_DASH_FILTERS).then(function (r) { APP.pageData.saDash = r; markPageCacheFresh('saDash'); renderSuperAdminDashboard(); });
            } else if (isDeptHead()) {
              prom = runGas('getDeptHeadDashboard', APP.token, SA_DASH_FILTERS).then(function (r) { APP.pageData.dhDash = r; APP.pageData.saDash = r; markPageCacheFresh('dhDash'); renderDeptHeadDashboard(); });
            } else {
              prom = runGas('getAuditorDashboard', APP.token).then(function (r) { APP.pageData.auditorDash = r; markPageCacheFresh('auditorDash'); renderAuditorDashboard(); });
            }
          } else if (p === 'tasks') {
            prom = runGas('getAuditorDashboard', APP.token).then(function (r) { APP.pageData.auditorDash = r; markPageCacheFresh('auditorDash'); renderAuditorTasksPage(); });
          } else if (p === 'history') {
            prom = runGas('getAssessmentsList', APP.token, {}).then(function (r) {
              APP.pageData.auditorHistory = (r.assessments || []).filter(function (a) { return a.Status !== 'Belum Dinilai'; });
              markPageCacheFresh('auditorHistory');
              renderAuditorHistoryPage();
            });
          } else if (p === 'results' || p === 'verification') {
            prom = runGas('getAssessmentsList', APP.token, {}).then(function (r) {
              APP.pageData.assessments = r.assessments || [];
              if (r.scheduledPeriods) APP.pageData.scheduledPeriods = r.scheduledPeriods;
              markPageCacheFresh('assessments');
              renderResultsPage();
            });
          } else if (p === 'schedules') {
            prom = runGas('getSchedules', APP.token, {}).then(function (r) {
              APP.pageData.schedules = r.schedules || [];
              if (r.auditors) APP.pageData.scheduleAuditors = r.auditors;
              markPageCacheFresh('schedules');
              renderSchedulesPage();
            });
          } else if (p === 'forms') {
            prom = runGas('getForms', APP.token).then(function (r) { APP.pageData.forms = r.forms || []; markPageCacheFresh('forms'); renderFormsPage(); });
          } else if (p === 'doc-settings') {
            prom = runGas('getDocumentationSettings', APP.token).then(function (r) { APP.pageData.docRules = r.rules || []; markPageCacheFresh('docRules'); renderDocSettingsPage(); });
          } else if (p === 'areas') {
            renderAreasPage();
            prom = Promise.resolve();
          } else if (p === 'users') {
            if (!isPrimarySuperAdmin()) {
              prom = Promise.resolve();
            } else {
              prom = runGas('getUsers', APP.token).then(function (r) { APP.pageData.users = r.users || []; markPageCacheFresh('users'); renderUsersPage(); });
            }
          } else if (p === 'reports') {
            prom = runGas('getReportsData', APP.token, REPORT_FILTERS).then(function (r) { APP.pageData.reports = r.analytics; markPageCacheFresh('reports'); renderReportsPage(); });
          } else if (p === 'activity-log') {
            prom = runGas('getActivityLogs', APP.token, {}).then(function (r) { APP.pageData.logs = r.logs || []; markPageCacheFresh('logs'); renderActivityLogPage(); });
          } else {
            prom = Promise.resolve();
          }
          return prom;
        }).then(function () {
          LIVE_STATE.inFlight = false;
          if (mainArea) mainArea.scrollTop = prevScroll;
          var now = new Date();
          LIVE_STATE.lastSyncText = ('0' + now.getHours()).slice(-2) + ':' + ('0' + now.getMinutes()).slice(-2);
          updateLiveSyncBadge();
          if (manualToast) showToast('Data berhasil disinkronkan secara realtime.', 'success');
        }).catch(function () {
          LIVE_STATE.inFlight = false;
          updateLiveSyncBadge();
        });
      }

      window.addEventListener('DOMContentLoaded', function () {
        mountAudit5sFullscreen();
        startLiveClock();
        document.addEventListener('click', function (e) {
          if (!e.target.closest('.topbar-right')) closeAllDropdowns();
        });

        checkBackendConnection();

        var savedToken = localStorage.getItem(STORAGE_TOKEN_KEY);
        var hasNative = (typeof google !== 'undefined' && google.script && google.script.run);
        if (savedToken && (hasNative || getGasApiUrl() || USE_VERCEL_PROXY)) {
          APP.token = savedToken;
          bootstrapSession();
        }
      });

      function togglePasswordInput(id, btn) {
        var inp = document.getElementById(id);
        var eyeOpen = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
        var eyeOff = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';
        if (inp.type === 'password') {
          inp.type = 'text';
          btn.innerHTML = eyeOff;
        } else {
          inp.type = 'password';
          btn.innerHTML = eyeOpen;
        }
      }

      function handleLoginSubmit(e) {
        e.preventDefault();
        var username = document.getElementById('loginUsername').value.trim();
        var password = document.getElementById('loginPassword').value;
        var errBox = document.getElementById('loginErrorBox');
        errBox.classList.add('hidden');

        setLoading(true, 'Memverifikasi akun...');
        runGas('login', username, password)
          .then(function (res) {
            if (!res || !res.success) {
              errBox.textContent = (res && res.message) || 'Login gagal.';
              errBox.classList.remove('hidden');
              setLoading(false);
              return;
            }
            APP.token = res.token;
            localStorage.setItem(STORAGE_TOKEN_KEY, res.token);
            document.getElementById('loginPassword').value = '';
            bootstrapSession();
          })
          .catch(function (err) {
            setLoading(false);
            errBox.textContent = err.message;
            errBox.classList.remove('hidden');
          });
      }

      function resetToLoginView() {
        if (LIVE_STATE.syncTimer) { clearInterval(LIVE_STATE.syncTimer); LIVE_STATE.syncTimer = null; }
        localStorage.removeItem(STORAGE_TOKEN_KEY);
        clearSessionCaches();
        PREFETCH_DONE_VERSION = '';
        APP.token = null;
        APP.user = null;
        APP.pageData = {};
        APP.pageVersions = {};
        APP.detailCache = {};
        APP.detailImagesCache = {};
        APP.pdfCache = {};
        LIVE_STATE.syncVersion = '';
        var shell = document.getElementById('appShell');
        if (shell) {
          shell.classList.add('hidden');
          shell.classList.remove('role-auditor');
        }
        var bottomNav = document.getElementById('auditorBottomNav');
        if (bottomNav) bottomNav.innerHTML = '';
        var loginView = document.getElementById('loginView');
        if (loginView) loginView.classList.remove('hidden');
      }

      function applyBootstrapData(res, isHydrated) {
        APP.user = res.user;
        APP.settings = res.settings || {};
        APP.categories = res.categories || [];
        APP.grades = res.grades || [];
        APP.docSettings = res.docSettings || [];
        APP.areas = res.areas || [];
        APP.notifications = res.notifications || [];
        LIVE_STATE.syncVersion = String(res.syncVersion || '');

        document.getElementById('loginView').classList.add('hidden');
        document.getElementById('appShell').classList.remove('hidden');
        renderShellChrome();
        if (!isHydrated) {
          try {
            sessionStorage.setItem(STORAGE_BOOT_CACHE_KEY, JSON.stringify({
              token: APP.token,
              data: res
            }));
          } catch (eB) { }
        }
      }

      function bootstrapSession() {
        var hydrated = false;
        try {
          var cachedBootRaw = sessionStorage.getItem(STORAGE_BOOT_CACHE_KEY);
          if (cachedBootRaw) {
            var cachedBoot = JSON.parse(cachedBootRaw);
            if (cachedBoot && cachedBoot.token === APP.token && cachedBoot.data && cachedBoot.data.user) {
              restorePageCache(APP.token);
              applyBootstrapData(cachedBoot.data, true);
              startLiveSync();
              navigateTo(APP.currentPage || 'dashboard');
              hydrated = true;
            }
          }
        } catch (eHyd) { }

        if (!hydrated) {
          setLoading(true, 'Memuat data sistem...');
        }

        runGas('getBootstrapData', APP.token)
          .then(function (res) {
            if (!hydrated) setLoading(false);
            var prevVer = LIVE_STATE.syncVersion;
            applyBootstrapData(res, false);
            if (!hydrated) {
              startLiveSync();
              navigateTo('dashboard');
            } else if (prevVer && String(res.syncVersion || '') && prevVer !== String(res.syncVersion || '')) {
              APP.pageVersions = {};
              navigateTo(APP.currentPage || 'dashboard');
            }
            scheduleBackgroundPrefetch();
          })
          .catch(function (err) {
            if (!hydrated) setLoading(false);
            resetToLoginView();
            showToast(err.message, 'error');
          });
      }

      function handleSessionExpired(msg) {
        resetToLoginView();
        showToast(msg || 'Sesi berakhir. Silakan login ulang.', 'warning');
      }

      function confirmLogout() {
        openConfirmModal('Konfirmasi Logout', 'Apakah Anda yakin ingin keluar dari sistem?', 'Ya, Logout', 'btn-danger', function () {
          setLoading(true, 'Mengakhiri sesi...');
          var t = APP.token;
          resetToLoginView();
          runGas('logout', t).finally(function () {
            setLoading(false);
            showToast('Anda telah keluar dari sistem.', 'info');
          });
        });
      }

      /* ============================================================================
       * SIDEBAR, TOPBAR & ROUTER
       * ============================================================================ */
      var MENU_ICONS = {
        dashboard: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>',
        forms: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>',
        docs: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>',
        dept: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 21h18"/><path d="M5 21V7l8-4v18"/><path d="M19 21V11l-6-4"/></svg>',
        area: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>',
        users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
        schedule: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>',
        results: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>',
        verify: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><polyline points="9 12 11 14 15 10"/></svg>',
        reports: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>',
        log: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>',
        settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
        profile: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
        logout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>'
      };

      function isSuperAdmin() {
        return !!(APP.user && APP.user.Role === 'Super Admin');
      }

      function isDeptHead() {
        return !!(APP.user && APP.user.Role === 'Dept Head');
      }

      function isVerifier() {
        return isSuperAdmin() || isDeptHead();
      }

      function usesDesktopSidebar() {
        return isSuperAdmin() || isDeptHead();
      }

      function isPrimarySuperAdmin() {
        return !!(APP.user && APP.user.Role === 'Super Admin' && APP.user.Is_Primary_Super_Admin === true);
      }

      function getUnreadNotifCount() {
        return (APP.notifications || []).filter(function (n) { return !n.isRead; }).length;
      }

      function getPendingVerifyCount() {
        return (APP.notifications || []).filter(function (n) { return !n.isRead && n.type === 'verification'; }).length;
      }

      function getMenuDefinition() {
        if (isSuperAdmin()) {
          var adminMenu = [
            { section: 'Utama' },
            { id: 'dashboard', label: 'Dashboard', icon: 'dashboard' },
            { section: 'Master & Konfigurasi' },
            { id: 'forms', label: 'Manajemen Form Penilaian', icon: 'forms' },
            { id: 'doc-settings', label: 'Pengaturan Dokumentasi 5S', icon: 'docs' },
            { id: 'areas', label: 'Manajemen Area', icon: 'area' }
          ];
          if (isPrimarySuperAdmin()) {
            adminMenu.push({ id: 'users', label: 'Manajemen Penilai', icon: 'users' });
          }
          adminMenu.push(
            { section: 'Operasional Audit' },
            { id: 'schedules', label: 'Jadwal Penilaian', icon: 'schedule' },
            { id: 'results', label: 'Hasil Penilaian', icon: 'results' },
            { id: 'verification', label: 'Verifikasi Penilaian', icon: 'verify', badge: getPendingVerifyCount() },
            { id: 'reports', label: 'Laporan dan Rekap', icon: 'reports' },
            { section: 'Sistem & Akun' },
            { id: 'activity-log', label: 'Activity Log', icon: 'log' },
            { id: 'settings', label: 'Pengaturan Sistem', icon: 'settings' },
            { id: 'profile', label: 'Profil Akun', icon: 'profile' }
          );
          return adminMenu;
        }
        if (isDeptHead()) {
          return [
            { section: 'Utama' },
            { id: 'dashboard', label: 'Dashboard', icon: 'dashboard' },
            { section: 'Operasional Audit' },
            { id: 'schedules', label: 'Jadwal Penilaian', icon: 'schedule' },
            { id: 'results', label: 'Hasil Penilaian', icon: 'results' },
            { id: 'verification', label: 'Verifikasi Penilaian', icon: 'verify', badge: getPendingVerifyCount() },
            { id: 'reports', label: 'Laporan dan Rekap', icon: 'reports' },
            { section: 'Sistem & Akun' },
            { id: 'activity-log', label: 'Activity Log', icon: 'log' },
            { id: 'profile', label: 'Profil Akun', icon: 'profile' }
          ];
        }
        return [
          { section: 'Menu Penilai' },
          { id: 'dashboard', label: 'Dashboard', icon: 'dashboard' },
          { id: 'tasks', label: 'Tugas Penilaian', icon: 'schedule', badge: getUnreadNotifCount() },
          { id: 'assessment-wizard', label: 'Form Penilaian 5S', icon: 'forms' },
          { id: 'history', label: 'Riwayat Penilaian', icon: 'results' },
          { section: 'Akun' },
          { id: 'profile', label: 'Profil Akun', icon: 'profile' },
          { id: 'logout', label: 'Logout', icon: 'logout' }
        ];
      }

      var UI_ICONS = {
        dept: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 21h18"/><path d="M5 21V7l8-4v18"/><path d="M19 21V11l-6-4"/></svg>',
        area: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>',
        users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
        clipboard: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1"/><path d="M9 12h6"/><path d="M9 16h6"/></svg>',
        clipboardCheck: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1"/><path d="M9 14l2 2 4-4"/></svg>',
        checkCircle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>',
        clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>',
        award: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="8" r="7"/><polyline points="8.21 13.89 7 23 12 20 17 23 15.79 13.88"/></svg>',
        alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
        edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>',
        camera: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>',
        image: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>',
        home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>',
        history: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>',
        barChart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>',
        calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>',
        star: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.5"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
        trendUp: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/></svg>',
        pie: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21.21 15.89A10 10 0 1 1 8 2.83"/><path d="M22 12A10 10 0 0 0 12 2v10z"/></svg>',
        exclamation: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6"><line x1="12" y1="6" x2="12" y2="14"/><circle cx="12" cy="18" r="1" fill="currentColor"/></svg>',
        hourglass: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 22h14"/><path d="M5 2h14"/><path d="M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22"/><path d="M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2"/></svg>',
        fileDoc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>'
      };

      var AVATAR_SVG_SEQ = 0;
      function getDefaultAvatarSvg() {
        var gid = 'avDefBg_' + (++AVATAR_SVG_SEQ);
        return '<svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true">' +
          '<defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#DBEAFE"/><stop offset="100%" stop-color="#93C5FD"/></linearGradient></defs>' +
          '<rect width="64" height="64" rx="32" fill="url(#' + gid + ')"/>' +
          '<circle cx="32" cy="24" r="11" fill="#1D4ED8"/>' +
          '<path d="M12 56c3-11 12-16 20-16s17 5 20 16" fill="#2563EB"/>' +
          '</svg>';
      }

      function getAvatarSrcFromUser(u) {
        if (!u) return '';
        return u.Avatar_Preview || (u.Avatar_URL && u.Avatar_URL.indexOf('gdrive://') !== 0 ? u.Avatar_URL : '');
      }

      function renderProfilePhotoPickerHtml(opts) {
        var size = opts.size || 74;
        var camSize = size >= 70 ? 28 : 24;
        var src = opts.src || '';
        var inputId = esc(opts.inputId);
        var previewId = esc(opts.previewId);
        var statusId = opts.statusId ? ' id="' + esc(opts.statusId) + '"' : '';
        return '<div class="avatar-upload-card">' +
          '<div style="display:flex;align-items:center;gap:14px;min-width:0;flex:1;">' +
          '<label for="' + inputId + '" class="avatar-picker-wrap" title="Pilih atau ganti foto profil">' +
          '<div id="' + previewId + '" class="avatar-picker-frame" style="width:' + size + 'px;height:' + size + 'px;">' +
          (src ? '<img src="' + esc(src) + '" alt="Foto Profil">' : getDefaultAvatarSvg()) +
          '</div>' +
          '<span class="avatar-cam-badge" style="width:' + camSize + 'px;height:' + camSize + 'px;">' +
          UI_ICONS.camera.replace('width="16" height="16"', 'width="14" height="14"') +
          '</span>' +
          '</label>' +
          '<div style="min-width:0;">' +
          '<div style="font-weight:700;font-size:13.5px;color:#0F172A;">' + esc(opts.title || 'Foto Profil Akun') + '</div>' +
          '<div' + statusId + ' style="font-size:12px;color:#64748B;margin-top:2px;">' + (opts.subtitleHtml || 'Format JPG, PNG, WEBP • Maks 5 MB') + '</div>' +
          '</div>' +
          '</div>' +
          '<label for="' + inputId + '" class="avatar-cam-btn">' + UI_ICONS.camera + '<span>' + esc(opts.btnText || 'Pilih Foto') + '</span></label>' +
          '<input type="file" id="' + inputId + '" accept="image/*" style="display:none;" onchange="' + opts.onChange + '">' +
          '</div>';
      }

      function readAvatarImageCompressed(file, callback) {
        if (!file) return;
        if (file.size > 5 * 1024 * 1024) {
          showToast('Ukuran foto profil maksimal 5 MB.', 'warning');
          return;
        }
        var reader = new FileReader();
        reader.onload = function (ev) {
          var rawDataUrl = ev.target.result;
          var rawMime = file.type || 'image/jpeg';
          if (file.size <= 90 * 1024) {
            callback({ File_Name: file.name, Mime_Type: rawMime, Base64_Data: rawDataUrl });
            return;
          }
          var img = new Image();
          img.onload = function () {
            try {
              var maxDim = 420;
              var w = img.width || maxDim;
              var h = img.height || maxDim;
              if (w > maxDim || h > maxDim) {
                var ratio = Math.min(maxDim / w, maxDim / h);
                w = Math.max(1, Math.round(w * ratio));
                h = Math.max(1, Math.round(h * ratio));
              }
              var canvas = document.createElement('canvas');
              canvas.width = w;
              canvas.height = h;
              var ctx = canvas.getContext('2d');
              ctx.drawImage(img, 0, 0, w, h);
              var outMime = rawMime === 'image/png' ? 'image/png' : 'image/jpeg';
              var outUrl = canvas.toDataURL(outMime, 0.85);
              if (outUrl.length > 85000 && outMime === 'image/png') {
                outMime = 'image/jpeg';
                outUrl = canvas.toDataURL(outMime, 0.84);
              }
              callback({ File_Name: file.name, Mime_Type: outMime, Base64_Data: outUrl });
            } catch (e) {
              callback({ File_Name: file.name, Mime_Type: rawMime, Base64_Data: rawDataUrl });
            }
          };
          img.onerror = function () {
            callback({ File_Name: file.name, Mime_Type: rawMime, Base64_Data: rawDataUrl });
          };
          img.src = rawDataUrl;
        };
        reader.readAsDataURL(file);
      }

      var WAVE_PALETTES = {
        blue: ['#38BDF8', '#0284C7'],
        purple: ['#C084FC', '#7C3AED'],
        green: ['#34D399', '#059669'],
        orange: ['#FDBA74', '#EA580C'],
        emerald: ['#4ADE80', '#16A34A'],
        amber: ['#FCD34D', '#D97706'],
        cyan: ['#67E8F9', '#06B6D4'],
        red: ['#FCA5A5', '#DC2626'],
        teal: ['#2DD4BF', '#0D9488'],
        indigo: ['#A5B4FC', '#4F46E5']
      };

      var WAVE_UID_SEQ = 0;
      function renderWaveSvg(cls, theme) {
        WAVE_UID_SEQ++;
        var pal = WAVE_PALETTES[theme] || WAVE_PALETTES.blue;
        var gid = 'wg_' + WAVE_UID_SEQ;
        return '<svg class="' + cls + '" viewBox="0 0 320 30" preserveAspectRatio="none">' +
          '<defs><linearGradient id="' + gid + '" x1="0%" y1="0%" x2="100%" y2="0%">' +
          '<stop offset="0%" stop-color="' + pal[0] + '" stop-opacity="0.35"/>' +
          '<stop offset="55%" stop-color="' + pal[1] + '" stop-opacity="0.72"/>' +
          '<stop offset="100%" stop-color="' + pal[1] + '" stop-opacity="0.95"/>' +
          '</linearGradient></defs>' +
          '<path d="M0,18 C75,30 155,4 235,16 C275,22 300,12 320,8 L320,30 L0,30 Z" fill="url(#' + gid + ')"/>' +
          '</svg>';
      }

      function renderWaveKpiCard(theme, label, value, subHtml, circleIcon, wmIcon) {
        return '<div class="kpi-wave-card th-' + theme + '">' +
          '<div class="kpi-circle-icon">' + circleIcon + '</div>' +
          '<div class="kpi-wave-content">' +
          '<div class="kpi-label">' + esc(label) + '</div>' +
          '<div class="kpi-value">' + value + '</div>' +
          '<div class="kpi-sub">' + subHtml + '</div>' +
          '</div>' +
          '<div class="kpi-wm">' + (wmIcon || circleIcon) + '</div>' +
          renderWaveSvg('kpi-wave-svg', theme) +
          '</div>';
      }

      function renderFancyCard(title, iconSvg, bodyHtml, waveTheme, rightActionHtml) {
        return '<div class="card fancy-card">' +
          '<div class="fancy-card-header">' +
          '<div class="fancy-card-title">' + (iconSvg || '') + '<span>' + esc(title) + '</span></div>' +
          (rightActionHtml || '<div class="fancy-card-dots"><span></span><span></span><span></span></div>') +
          '</div>' +
          '<div class="fancy-card-body">' + bodyHtml + '</div>' +
          renderWaveSvg('chart-wave-svg', waveTheme || 'blue') +
          '</div>';
      }

      function renderShellChrome() {
        var useSidebar = usesDesktopSidebar();
        var shell = document.getElementById('appShell');
        shell.classList.toggle('role-auditor', !useSidebar);

        var displayRole = isPrimarySuperAdmin()
          ? 'Super Admin Utama'
          : (isDeptHead() && APP.user.Department_Name ? ('Dept Head • ' + APP.user.Department_Name) : APP.user.Role);
        document.getElementById('sidebarAppTitle').textContent = APP.settings.APP_TITLE || '5S Audit System';
        document.getElementById('sidebarCompanyName').textContent = APP.settings.COMPANY_NAME || '';
        document.getElementById('sidebarRoleLabel').textContent = displayRole;
        document.getElementById('topbarUserName').textContent = APP.user.Name;
        document.getElementById('topbarUserRole').textContent = displayRole;

        var avatarEl = document.getElementById('topbarAvatar');
        var avatarSrc = APP.user.Avatar_Preview || (APP.user.Avatar_URL && APP.user.Avatar_URL.indexOf('gdrive://') !== 0 ? APP.user.Avatar_URL : '');
        if (avatarSrc) {
          avatarEl.innerHTML = '<img src="' + esc(avatarSrc) + '" alt="Avatar">';
        } else {
          avatarEl.textContent = (APP.user.Name || 'U').substring(0, 2).toUpperCase();
        }

        if (APP.settings.COMPANY_LOGO_URL) {
          document.getElementById('sidebarLogo').innerHTML = '<img src="' + esc(APP.settings.COMPANY_LOGO_URL) + '" style="width:100%;height:100%;object-fit:contain;border-radius:6px;background:#fff;padding:2px;">';
          document.getElementById('auditorBrandMark').innerHTML = '<img src="' + esc(APP.settings.COMPANY_LOGO_URL) + '" style="width:100%;height:100%;object-fit:contain;border-radius:8px;background:#fff;padding:2px;">';
        }

        if (useSidebar) {
          renderSidebarMenu();
          var bn = document.getElementById('auditorBottomNav');
          if (bn) bn.innerHTML = '';
        } else {
          renderAuditorBottomNav();
        }
        renderNotifications();
        updateLiveSyncBadge();
        var devFt = document.getElementById('appDeveloperFooter');
        if (devFt) devFt.textContent = 'Developer by ' + (APP.settings.DEVELOPER_NAME || 'GA-EHS Purwakarta');
        var loginDev = document.getElementById('loginDeveloperCredit');
        if (loginDev) loginDev.textContent = 'Developer by ' + (APP.settings.DEVELOPER_NAME || 'GA-EHS Purwakarta');
      }

      function renderAuditorBottomNav() {
        var nav = document.getElementById('auditorBottomNav');
        if (!nav) return;
        if (!APP.user || usesDesktopSidebar()) {
          nav.innerHTML = '';
          return;
        }
        var taskBadge = getUnreadNotifCount();
        var items = [
          { id: 'dashboard', label: 'Beranda', icon: UI_ICONS.home },
          { id: 'tasks', label: 'Tugas', icon: UI_ICONS.clipboard, badge: taskBadge },
          { id: 'history', label: 'Riwayat', icon: UI_ICONS.history },
          { id: 'profile', label: 'Profil', icon: MENU_ICONS.profile }
        ];
        nav.innerHTML = items.map(function (it) {
          var cls = 'bottom-nav-btn' + (APP.currentPage === it.id ? ' active' : '');
          var bHtml = (it.badge && it.badge > 0) ? '<span class="bottom-nav-badge">' + it.badge + '</span>' : '';
          return '<button type="button" class="' + cls + '" onclick="onMenuClick(\'' + it.id + '\')">' +
            it.icon + bHtml + '<span>' + esc(it.label) + '</span></button>';
        }).join('');
      }

      function renderSidebarMenu() {
        var nav = document.getElementById('sidebarNav');
        var items = getMenuDefinition();
        var html = '';
        items.forEach(function (it) {
          if (it.section) {
            html += '<div class="nav-section-label">' + esc(it.section) + '</div>';
            return;
          }
          var active = APP.currentPage === it.id ? ' active' : '';
          var badgeHtml = (it.badge && it.badge > 0) ? '<span class="nav-badge">' + it.badge + '</span>' : '';
          html += '<button type="button" class="nav-item' + active + '" onclick="onMenuClick(\'' + it.id + '\')">' +
            (MENU_ICONS[it.icon] || '') +
            '<span>' + esc(it.label) + '</span>' + badgeHtml + '</button>';
        });
        nav.innerHTML = html;
      }

      function renderNotifications() {
        var list = APP.notifications || [];
        var unreadCount = getUnreadNotifCount();
        var badge = document.getElementById('notifBadge');
        document.getElementById('notifCountText').textContent = unreadCount;
        var markAllBtn = document.getElementById('markAllNotifBtn');
        if (markAllBtn) markAllBtn.classList.toggle('hidden', unreadCount === 0);

        if (unreadCount > 0) {
          badge.textContent = unreadCount > 99 ? '99+' : unreadCount;
          badge.classList.remove('hidden');
        } else {
          badge.classList.add('hidden');
        }
        var listEl = document.getElementById('notifList');
        if (list.length === 0) {
          listEl.innerHTML = '<div style="padding:18px;text-align:center;color:var(--gray-500);font-size:12.5px;">Tidak ada notifikasi baru.</div>';
          return;
        }
        listEl.innerHTML = list.map(function (n) {
          var cls = n.isRead ? 'dropdown-item notif-item-read' : 'dropdown-item notif-item-unread';
          var stTxt = n.isRead ? 'Dibaca' : '<span style="color:#2563EB;font-weight:700;">● Baru</span>';
          return '<button type="button" class="' + cls + '" onclick="handleNotifClick(\'' + esc(n.id) + '\',\'' + esc(n.targetPage) + '\',\'' + esc(n.assessmentId) + '\')">' +
            '<div style="font-weight:700;font-size:12.5px;color:var(--navy-900);">' + esc(n.title) + '</div>' +
            '<div style="font-size:11.5px;color:var(--gray-500);margin-top:2px;">' + esc(n.subtitle) + '</div>' +
            '<div class="notif-time-meta"><span>' + esc(n.createdAt ? fmtDateTime(n.createdAt) : 'Baru saja') + '</span><span>' + stTxt + '</span></div>' +
            '</button>';
        }).join('');
      }

      function handleNotifClick(notifId, page, assessmentId) {
        closeAllDropdowns();
        var target = (APP.notifications || []).filter(function (n) { return String(n.id) === String(notifId); })[0];
        if (target && !target.isRead) {
          target.isRead = true;
          renderNotifications();
          if (usesDesktopSidebar()) renderSidebarMenu();
          else renderAuditorBottomNav();
          if (target.persisted) {
            runGas('markNotificationRead', APP.token, notifId).catch(function () { });
          }
        }
        if (page === 'assessment-wizard' && assessmentId) {
          startWizard(assessmentId);
        } else if (page === 'history' && assessmentId && !usesDesktopSidebar()) {
          navigateTo('history');
          setTimeout(function () { openAssessmentDetailModal(assessmentId, false); }, 180);
        } else {
          navigateTo(page || 'dashboard', { focusAssessmentId: assessmentId });
        }
      }

      function markAllNotifsReadNow(e) {
        if (e) e.stopPropagation();
        (APP.notifications || []).forEach(function (n) { n.isRead = true; });
        renderNotifications();
        if (usesDesktopSidebar()) renderSidebarMenu();
        else renderAuditorBottomNav();
        runGas('markAllNotificationsRead', APP.token).catch(function () { });
      }

      function toggleNotifDropdown(e) {
        e.stopPropagation();
        document.getElementById('userDropdown').classList.add('hidden');
        document.getElementById('notifDropdown').classList.toggle('hidden');
      }

      function toggleUserDropdown(e) {
        e.stopPropagation();
        document.getElementById('notifDropdown').classList.add('hidden');
        document.getElementById('userDropdown').classList.toggle('hidden');
      }

      function closeAllDropdowns() {
        document.getElementById('notifDropdown').classList.add('hidden');
        document.getElementById('userDropdown').classList.add('hidden');
      }

      function toggleSidebar() {
        var sb = document.getElementById('sidebar');
        var bd = document.getElementById('sidebarBackdrop');
        if (window.innerWidth <= 860) {
          var willOpen = !sb.classList.contains('open');
          sb.classList.toggle('open', willOpen);
          bd.classList.toggle('hidden', !willOpen);
        } else {
          sb.classList.toggle('collapsed');
        }
      }

      function toggleMobileSidebar(open) {
        document.getElementById('sidebar').classList.toggle('open', open);
        document.getElementById('sidebarBackdrop').classList.toggle('hidden', !open);
      }

      function onMenuClick(id) {
        toggleMobileSidebar(false);
        if (id === 'logout') { confirmLogout(); return; }
        navigateTo(id);
      }

      var PAGE_META = {
        'dashboard': ['Dashboard', 'Ringkasan metrik dan aktivitas audit 5S'],
        'forms': ['Manajemen Form Penilaian', 'Kelola instrumen form, versi, dan pertanyaan 5S secara dinamis'],
        'doc-settings': ['Pengaturan Dokumentasi 5S', 'Konfigurasi aturan foto dokumentasi per kategori 5S'],
        'areas': ['Manajemen Area', 'Kelola area kerja, lokasi, dan PIC area'],
        'users': ['Manajemen Penilai', 'Kelola akun Super Admin, Penilai, dan penugasan area'],
        'schedules': ['Jadwal Penilaian', 'Buat periode audit dan tugaskan penilai ke area'],
        'results': ['Hasil Penilaian', 'Daftar seluruh hasil penilaian audit 5S'],
        'verification': ['Verifikasi Penilaian', 'Tinjau, setujui, atau minta revisi hasil audit'],
        'reports': ['Laporan dan Rekap', 'Analisis rekap nilai, ranking area, tren, dan ekspor PDF/Excel'],
        'activity-log': ['Activity Log', 'Riwayat aktivitas sistem secara kronologis'],
        'settings': ['Pengaturan Sistem', 'Konfigurasi grade nilai, identitas perusahaan, dan diagnostik database'],
        'tasks': ['Tugas Penilaian', 'Daftar tugas audit 5S yang ditugaskan kepada Anda'],
        'assessment-wizard': ['Form Penilaian 5S', 'Pengisian nilai dan dokumentasi audit 5S bertahap'],
        'history': ['Riwayat Penilaian', 'Daftar penilaian yang telah Anda kerjakan'],
        'profile': ['Profil Akun', 'Kelola informasi akun dan keamanan password']
      };

      function navigateTo(page, opts) {
        if (page === 'users' && !isPrimarySuperAdmin()) {
          showToast('Akses ditolak: menu Manajemen Penilai hanya untuk Super Admin Utama.', 'warning');
          page = 'dashboard';
        }
        if (isDeptHead() && ['forms', 'doc-settings', 'areas', 'users', 'settings', 'tasks', 'assessment-wizard', 'history'].indexOf(page) !== -1) {
          showToast('Akses ditolak: menu tersebut tidak tersedia untuk role Dept Head.', 'warning');
          page = 'dashboard';
        }
        if (!isVerifier() && ['forms', 'doc-settings', 'areas', 'users', 'schedules', 'results', 'verification', 'reports', 'activity-log', 'settings'].indexOf(page) !== -1) {
          showToast('Akses ditolak: Anda tidak memiliki izin membuka halaman ini.', 'warning');
          page = 'dashboard';
        }
        APP.currentPage = page;
        toggleMobileSidebar(false);
        var mainArea = document.querySelector('.main-area');
        if (mainArea) mainArea.scrollTop = 0;
        var meta = PAGE_META[page] || ['5S Audit', ''];
        document.getElementById('topbarTitle').textContent = meta[0];
        if (usesDesktopSidebar()) {
          renderSidebarMenu();
        } else {
          renderAuditorBottomNav();
        }

        if (page === 'dashboard') {
          if (isSuperAdmin()) loadSuperAdminDashboard();
          else if (isDeptHead()) loadDeptHeadDashboard();
          else loadAuditorDashboard();
        } else if (page === 'forms') loadFormsPage();
        else if (page === 'doc-settings') loadDocSettingsPage();
        else if (page === 'areas') loadAreasPage();
        else if (page === 'users') loadUsersPage();
        else if (page === 'schedules') loadSchedulesPage();
        else if (page === 'results') loadResultsPage('all');
        else if (page === 'verification') loadResultsPage('verification', opts);
        else if (page === 'reports') loadReportsPage();
        else if (page === 'activity-log') loadActivityLogPage();
        else if (page === 'settings') loadSettingsPage();
        else if (page === 'tasks') loadAuditorTasksPage();
        else if (page === 'assessment-wizard') loadWizardEntryPage();
        else if (page === 'history') loadAuditorHistoryPage();
        else if (page === 'profile') renderProfilePage();
      }

      /* ============================================================================
       * REUSABLE MODALS, CONFIRM, LIGHTBOX & PAGINATION
       * ============================================================================ */
      function setPageBackgroundBlur(isBlur) {
        var shell = document.getElementById('appShell');
        var loginV = document.getElementById('loginView');
        if (shell) shell.classList.toggle('modal-bg-blur', !!isBlur);
        if (loginV) loginV.classList.toggle('modal-bg-blur', !!isBlur);
      }

      function openModal(title, bodyHtml, footerHtml, sizeClass) {
        setPageBackgroundBlur(true);
        var root = document.getElementById('modalRoot');
        root.innerHTML = '<div class="modal-backdrop" onclick="if(event.target===this) closeModal()">' +
          '<div class="modal-box ' + (sizeClass || '') + '">' +
          '<div class="modal-header">' +
          '<div class="modal-title-wrap">' +
          '<span class="modal-title-badge">' + UI_ICONS.fileDoc.replace('viewBox', 'width="16" height="16" viewBox') + '</span>' +
          '<h3>' + esc(title) + '</h3>' +
          '</div>' +
          '<button type="button" class="modal-close" aria-label="Tutup" onclick="closeModal()">✕</button>' +
          '</div>' +
          '<div class="modal-body">' + bodyHtml + '</div>' +
          (footerHtml ? '<div class="modal-footer">' + footerHtml + '</div>' : '') +
          '</div></div>';
      }

      function closeModal() {
        setPageBackgroundBlur(false);
        document.getElementById('modalRoot').innerHTML = '';
      }

      function openConfirmModal(title, message, confirmLabel, btnClass, onConfirm) {
        openModal(title,
          '<p style="color:var(--navy-700);font-size:13.5px;">' + esc(message) + '</p>',
          '<button type="button" class="btn btn-outline" onclick="closeModal()">Batal</button>' +
          '<button type="button" id="confirmModalBtn" class="btn ' + (btnClass || 'btn-primary') + '">' + esc(confirmLabel || 'Konfirmasi') + '</button>',
          'modal-sm'
        );
        document.getElementById('confirmModalBtn').onclick = function () {
          closeModal();
          if (onConfirm) onConfirm();
        };
      }

      function openEvidenceLightboxById(source, evidenceId, caption, meta) {
        var map = source === 'wizard' ? (APP.wizard.evidenceImages || {}) : (APP.pageData.detailImages || {});
        var src = map[evidenceId] || '';
        if (!src) {
          showToast('Gambar pratinjau tidak tersedia.', 'warning');
          return;
        }
        openImageLightbox(src, caption, meta);
      }

      function openImageLightbox(src, caption, meta) {
        openModal(caption || 'Pratinjau Dokumentasi Foto',
          '<div style="text-align:center;background:#0F172A;border-radius:8px;padding:10px;">' +
          '<img src="' + esc(src) + '" style="max-width:100%;max-height:65vh;object-fit:contain;border-radius:6px;">' +
          '</div>' +
          (meta ? '<div style="margin-top:10px;font-size:12px;color:var(--gray-500);">' + esc(meta) + '</div>' : ''),
          '<button type="button" class="btn btn-primary" onclick="closeModal()">Tutup</button>',
          'modal-lg'
        );
      }

      function paginateArray(arr, page, pageSize) {
        var total = arr.length;
        var pages = Math.max(1, Math.ceil(total / pageSize));
        var cur = Math.min(Math.max(1, page || 1), pages);
        var start = (cur - 1) * pageSize;
        return {
          items: arr.slice(start, start + pageSize),
          page: cur,
          pages: pages,
          total: total,
          startNum: total === 0 ? 0 : start + 1,
          endNum: Math.min(total, start + pageSize)
        };
      }

      function renderPaginationFooter(pg, onPageFnName) {
        return '<div class="table-footer" style="background:#FFFFFF;">' +
          '<div style="display:flex;align-items:center;gap:8px;color:#334155;">' +
          '<svg width="17" height="17" viewBox="0 0 24 24" fill="#1D4ED8"><circle cx="12" cy="12" r="10"/><line x1="12" y1="11" x2="12" y2="16" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="7.5" r="1.2" fill="#fff"/></svg>' +
          '<span>Menampilkan <b>' + pg.startNum + '-' + pg.endNum + '</b> dari <b>' + pg.total + '</b> data</span>' +
          '</div>' +
          '<div class="pagination">' +
          '<button type="button" class="page-btn" ' + (pg.page <= 1 ? 'disabled' : '') + ' onclick="' + onPageFnName + '(' + (pg.page - 1) + ')">‹</button>' +
          '<button type="button" class="page-btn active" style="background:#1D4ED8;border-color:#1D4ED8;">' + pg.page + '</button>' +
          '<button type="button" class="page-btn" ' + (pg.page >= pg.pages ? 'disabled' : '') + ' onclick="' + onPageFnName + '(' + (pg.page + 1) + ')">›</button>' +
          '<span style="font-size:12px;padding-left:6px;font-weight:600;color:#334155;">Hal ' + pg.page + ' / ' + pg.pages + '</span>' +
          '</div></div>';
      }

      function downloadBase64File(fileName, mimeType, base64) {
        var link = document.createElement('a');
        link.href = 'data:' + mimeType + ';base64,' + base64;
        link.download = fileName;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      }

      /* ============================================================================
       * INTERACTIVE SVG CHARTS MODULE
       * ============================================================================ */
      var CHART_CLICK_DATA = { dept: [], month: [], reportsMonth: [] };

      function renderBarChartSvg(items, labelKey, valueKey, color, clickType) {
        var bucket = clickType || 'dept';
        CHART_CLICK_DATA[bucket] = items ? items.slice(0, 8) : [];
        if (!items || items.length === 0) {
          return '<div style="padding:36px;text-align:center;color:var(--gray-400);font-size:13px;">Belum ada data penilaian sesuai filter grafik.</div>';
        }
        var maxItems = CHART_CLICK_DATA[bucket];
        var w = 520, h = 232, padL = 36, padB = 40, padT = 26, padR = 14;
        var plotW = w - padL - padR;
        var plotH = h - padT - padB;
        var barW = Math.min(28, Math.max(14, (plotW / maxItems.length) * 0.36));
        var step = plotW / maxItems.length;

        var hGrid = [0, 25, 50, 75, 100].map(function (v) {
          var y = padT + plotH - (v / 100) * plotH;
          var strokeCol = v === 0 ? '#94A3B8' : '#CBD5E1';
          var dash = v === 0 ? '' : ' stroke-dasharray="3,3"';
          return '<line x1="' + padL + '" y1="' + y + '" x2="' + (w - padR) + '" y2="' + y + '" stroke="' + strokeCol + '" stroke-width="' + (v === 0 ? '0.9' : '0.75') + '"' + dash + '/>' +
            '<text x="' + (padL - 6) + '" y="' + (y + 3) + '" text-anchor="end" font-size="10" fill="#64748B">' + v + '</text>';
        }).join('');

        var vGrid = '<line x1="' + padL + '" y1="' + padT + '" x2="' + padL + '" y2="' + (padT + plotH) + '" stroke="#94A3B8" stroke-width="0.9"/>' +
          maxItems.map(function (_, idx) {
            var cx = padL + idx * step + step / 2;
            return '<line x1="' + cx + '" y1="' + padT + '" x2="' + cx + '" y2="' + (padT + plotH) + '" stroke="#E2E8F0" stroke-width="0.75"/>';
          }).join('');

        var bars = maxItems.map(function (it, idx) {
          var val = Math.min(100, Math.max(0, Number(it[valueKey] || 0)));
          var bh = (val / 100) * plotH;
          var cx = padL + idx * step + step / 2;
          var x = cx - barW / 2;
          var y = padT + plotH - bh;
          var lbl = String(it[labelKey] || '');
          if (lbl.length > 13) lbl = lbl.substring(0, 12) + '...';
          var fill = val >= 90 ? '#059669' : (val >= 80 ? '#2563EB' : (val >= 70 ? '#D97706' : '#DC2626'));
          var pillY = Math.max(2, y - 22);
          var valTxt = val.toFixed(1);
          return '<g class="chart-hit" onclick="onChartValueClick(\'' + esc(bucket) + '\',' + idx + ')">' +
            '<title>Klik untuk detail ' + esc(it[labelKey]) + ': ' + val.toFixed(2) + '</title>' +
            '<rect class="chart-bar-rect" x="' + x + '" y="' + y + '" width="' + barW + '" height="' + bh + '" rx="4" fill="' + fill + '"/>' +
            '<rect class="chart-val-pill" x="' + (cx - 21) + '" y="' + pillY + '" width="42" height="17" rx="5" fill="#EFF6FF" stroke="#93C5FD" stroke-width="0.8"/>' +
            '<text x="' + cx + '" y="' + (pillY + 12) + '" text-anchor="middle" font-size="10" font-weight="700" fill="#1D4ED8">' + valTxt + '</text>' +
            '<text x="' + cx + '" y="' + (h - 20) + '" text-anchor="middle" font-size="10" font-weight="600" fill="#334155">' + esc(lbl) + '</text>' +
            '</g>';
        }).join('');

        return '<svg viewBox="0 0 ' + w + ' ' + h + '" style="width:100%;height:auto;display:block;">' + hGrid + vGrid + bars + '</svg>' +
          '<div class="chart-hint-row"><span>Klik angka atau batang grafik untuk melihat rincian nilai</span><span>Skala 0 – 100</span></div>';
      }

      function renderLineChartSvg(items, clickType) {
        var bucket = clickType || 'month';
        CHART_CLICK_DATA[bucket] = items ? items.slice() : [];
        if (!items || items.length === 0) {
          return '<div style="padding:36px;text-align:center;color:var(--gray-400);font-size:13px;">Belum ada data tren bulanan sesuai filter grafik.</div>';
        }
        var w = 520, h = 232, padL = 36, padB = 36, padT = 26, padR = 24;
        var plotW = w - padL - padR;
        var plotH = h - padT - padB;
        var hGrid = [0, 25, 50, 75, 100].map(function (v) {
          var y = padT + plotH - (v / 100) * plotH;
          var strokeCol = v === 0 ? '#94A3B8' : '#CBD5E1';
          var dash = v === 0 ? '' : ' stroke-dasharray="3,3"';
          return '<line x1="' + padL + '" y1="' + y + '" x2="' + (w - padR) + '" y2="' + y + '" stroke="' + strokeCol + '" stroke-width="' + (v === 0 ? '0.9' : '0.75') + '"' + dash + '/>' +
            '<text x="' + (padL - 6) + '" y="' + (y + 3) + '" text-anchor="end" font-size="10" fill="#64748B">' + v + '</text>';
        }).join('');

        var pts = items.map(function (it, idx) {
          var x = items.length === 1 ? (padL + plotW / 2) : (padL + (idx / (items.length - 1)) * plotW);
          var val = Math.min(100, Math.max(0, Number(it.avgScore || 0)));
          var y = padT + plotH - (val / 100) * plotH;
          return { x: x, y: y, val: val, label: it.label, idx: idx };
        });

        var vGrid = '<line x1="' + padL + '" y1="' + padT + '" x2="' + padL + '" y2="' + (padT + plotH) + '" stroke="#94A3B8" stroke-width="0.9"/>' +
          pts.map(function (p) {
            return '<line x1="' + p.x + '" y1="' + padT + '" x2="' + p.x + '" y2="' + (padT + plotH) + '" stroke="#E2E8F0" stroke-width="0.75"/>';
          }).join('');

        var pathD = pts.map(function (p, i) { return (i === 0 ? 'M' : 'L') + p.x + ' ' + p.y; }).join(' ');
        var areaD = pathD + ' L' + pts[pts.length - 1].x + ' ' + (padT + plotH) + ' L' + pts[0].x + ' ' + (padT + plotH) + ' Z';
        var dots = pts.map(function (p) {
          var pillY = Math.max(2, p.y - 25);
          return '<g class="chart-hit" onclick="onChartValueClick(\'' + esc(bucket) + '\',' + p.idx + ')">' +
            '<title>Klik untuk detail ' + esc(p.label) + ': ' + p.val.toFixed(2) + '</title>' +
            '<circle class="chart-dot" cx="' + p.x + '" cy="' + p.y + '" r="4" fill="#DC2626" stroke="#fff" stroke-width="1.5"/>' +
            '<rect class="chart-val-pill" x="' + (p.x - 21) + '" y="' + pillY + '" width="42" height="17" rx="5" fill="#EFF6FF" stroke="#93C5FD" stroke-width="0.8"/>' +
            '<text x="' + p.x + '" y="' + (pillY + 12) + '" text-anchor="middle" font-size="10" font-weight="700" fill="#1D4ED8">' + p.val.toFixed(1) + '</text>' +
            '<text x="' + p.x + '" y="' + (h - 14) + '" text-anchor="middle" font-size="10" font-weight="600" fill="#334155">' + esc(p.label) + '</text>' +
            '</g>';
        }).join('');

        return '<svg viewBox="0 0 ' + w + ' ' + h + '" style="width:100%;height:auto;display:block;">' +
          hGrid + vGrid +
          (pts.length > 1 ? '<path d="' + areaD + '" fill="rgba(37,99,235,0.08)"/><path d="' + pathD + '" fill="none" stroke="#1E3A8A" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>' : '') +
          dots + '</svg>' +
          '<div class="chart-hint-row"><span>Klik angka atau titik grafik untuk melihat rincian bulanan</span><span>Skala 0 – 100</span></div>';
      }

      function renderCategoryProgressBars(catList, useGridTable) {
        if (!catList || catList.length === 0) return '<div style="color:var(--gray-400);font-size:12.5px;">Belum ada data kategori.</div>';
        if (useGridTable) {
          var rows = catList.map(function (c) {
            var val = Number(c.Avg_Score || 0);
            var color = val >= 90 ? '#059669' : (val >= 80 ? '#1D4ED8' : (val >= 70 ? '#D97706' : '#DC2626'));
            return '<tr>' +
              '<td><b>' + esc(c.Category_Name) + '</b><div style="font-size:11px;color:#64748B;">' + esc(c.Indonesian_Name) + '</div></td>' +
              '<td style="min-width:95px;"><div style="height:8px;background:#E2E8F0;border-radius:999px;overflow:hidden;"><div style="width:' + Math.min(100, val) + '%;height:100%;background:' + color + ';border-radius:999px;"></div></div></td>' +
              '<td style="text-align:right;font-weight:800;color:' + color + ';white-space:nowrap;">' + val.toFixed(2) + '%</td>' +
              '</tr>';
          }).join('');
          return '<div class="dash-grid-table-wrap"><table class="dash-grid-table"><thead><tr><th>Kategori 5S</th><th>Progres</th><th style="text-align:right;">Skor</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
        }
        return catList.map(function (c) {
          var val = Number(c.Avg_Score || 0);
          var color = val >= 90 ? '#059669' : (val >= 80 ? '#1D4ED8' : (val >= 70 ? '#D97706' : '#DC2626'));
          return '<div style="margin-bottom:12px;">' +
            '<div style="display:flex;justify-content:space-between;font-size:12.5px;margin-bottom:4px;">' +
            '<span><b>' + esc(c.Category_Name) + '</b> <span style="color:var(--gray-500);">(' + esc(c.Indonesian_Name) + ')</span></span>' +
            '<strong style="color:' + color + ';">' + val.toFixed(2) + '%</strong>' +
            '</div>' +
            '<div style="height:10px;background:var(--gray-100);border-radius:999px;overflow:hidden;">' +
            '<div style="width:' + Math.min(100, val) + '%;height:100%;background:' + color + ';border-radius:999px;transition:width .3s;"></div>' +
            '</div>' +
            '</div>';
        }).join('');
      }

      function renderDonutChartSvg(rate, completed, total) {
        var pct = Math.min(100, Math.max(0, Number(rate || 0)));
        var r = 52, c = 2 * Math.PI * r;
        var offset = c - (pct / 100) * c;
        return '<div style="display:flex;align-items:center;gap:20px;flex-wrap:wrap;justify-content:center;">' +
          '<svg width="136" height="136" viewBox="0 0 136 136">' +
          '<circle cx="68" cy="68" r="' + r + '" fill="none" stroke="#E2E8F0" stroke-width="14"/>' +
          '<circle cx="68" cy="68" r="' + r + '" fill="none" stroke="#059669" stroke-width="14" stroke-linecap="round" ' +
          'stroke-dasharray="' + c + '" stroke-dashoffset="' + offset + '" transform="rotate(-90 68 68)"/>' +
          '<text x="68" y="65" text-anchor="middle" font-size="20" font-weight="800" fill="#0F172A">' + pct.toFixed(0) + '%</text>' +
          '<text x="68" y="83" text-anchor="middle" font-size="10.5" fill="#64748B">Selesai</text>' +
          '</svg>' +
          '<div style="font-size:12.5px;line-height:1.8;">' +
          '<div>Audit Disetujui: <b>' + (completed || 0) + '</b></div>' +
          '<div>Total Jadwal Audit: <b>' + (total || 0) + '</b></div>' +
          '</div>' +
          '</div>';
      }

      /* ============================================================================
       * SUPER ADMIN DASHBOARD
       * ============================================================================ */
      var SA_DASH_FILTERS = { year: '', month: '', period: '', areaId: '', status: '' };
      var SA_CHART_FILTERS = {
        area: { year: '', period: '', metric: 'Avg_Score', areaId: '' },
        trend: { year: '', areaId: '' },
        topAreas: { areaId: '', month: '', year: '' },
        bottomAreas: { areaId: '', month: '', year: '' }
      };

      function getDashScoredRows(filtersObj) {
        var d = APP.pageData.saDash || {};
        var targetPeriod = filtersObj.period ? formatPeriodLabel(filtersObj.period) : '';
        var rows = (d.chartAssessments || []).filter(function (a) {
          var rowYear = String(a.Audit_Year || parsePeriodMonthYear(a.Period_Name, a.Audit_Month, a.Audit_Year).year);
          var rowMonth = String(Number(a.Audit_Month || 0) || parsePeriodMonthYear(a.Period_Name, a.Audit_Month, a.Audit_Year).month);
          if (filtersObj.year && rowYear !== String(filtersObj.year)) return false;
          if (filtersObj.month && rowMonth !== String(filtersObj.month)) return false;
          if (targetPeriod && formatPeriodLabel(a.Period_Name) !== targetPeriod) return false;
          if (filtersObj.areaId && String(a.Area_ID) !== String(filtersObj.areaId)) return false;
          return true;
        });
        var approved = rows.filter(function (a) { return a.Status === 'Disetujui'; });
        if (approved.length > 0) return approved;
        return rows.filter(function (a) { return a.Status === 'Menunggu Verifikasi' || a.Status === 'Disetujui'; });
      }

      function buildAreaChartData() {
        var d = APP.pageData.saDash || {};
        var f = SA_CHART_FILTERS.area;
        var metric = f.metric || 'Avg_Score';
        if (!d.chartAssessments) {
          var fallback = (d.areaRecap || []).filter(function (x) {
            return !f.areaId || String(x.Area_ID) === String(f.areaId);
          });
          return { items: fallback, metricKey: metric === 'Avg_Score' ? 'Avg_Score' : metric };
        }
        var pool = getDashScoredRows(f);
        var agg = {};
        pool.forEach(function (a) {
          var arId = a.Area_ID || a.Area_Name;
          if (!agg[arId]) {
            agg[arId] = {
              Area_ID: a.Area_ID,
              Area_Name: a.Area_Name,
              Audit_Count: 0,
              sumScore: 0, sumSeiri: 0, sumSeiton: 0, sumSeiso: 0, sumSeiketsu: 0, sumShitsuke: 0,
              assessments: []
            };
          }
          var g = agg[arId];
          g.Audit_Count++;
          g.sumScore += Number(a.Total_Score || 0);
          g.sumSeiri += Number(a.Seiri || 0);
          g.sumSeiton += Number(a.Seiton || 0);
          g.sumSeiso += Number(a.Seiso || 0);
          g.sumSeiketsu += Number(a.Seiketsu || 0);
          g.sumShitsuke += Number(a.Shitsuke || 0);
          g.assessments.push(a);
        });
        var list = Object.keys(agg).map(function (k) {
          var g = agg[k];
          var cnt = g.Audit_Count || 1;
          return {
            Area_ID: g.Area_ID,
            Area_Name: g.Area_Name,
            Audit_Count: g.Audit_Count,
            Avg_Score: Math.round((g.sumScore / cnt) * 100) / 100,
            Seiri: Math.round((g.sumSeiri / cnt) * 100) / 100,
            Seiton: Math.round((g.sumSeiton / cnt) * 100) / 100,
            Seiso: Math.round((g.sumSeiso / cnt) * 100) / 100,
            Seiketsu: Math.round((g.sumSeiketsu / cnt) * 100) / 100,
            Shitsuke: Math.round((g.sumShitsuke / cnt) * 100) / 100,
            assessments: g.assessments
          };
        });
        list.sort(function (a, b) { return Number(b[metric] || 0) - Number(a[metric] || 0); });
        return { items: list, metricKey: metric };
      }

      function buildTrendChartData() {
        var d = APP.pageData.saDash || {};
        var f = SA_CHART_FILTERS.trend;
        if (!d.chartAssessments) return d.monthlyTrend || [];
        var monthNames = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
        var pool = getDashScoredRows(f);
        var agg = {};
        pool.forEach(function (a) {
          var yr = Number(a.Audit_Year || new Date().getFullYear());
          var mo = Number(a.Audit_Month || 1);
          var key = yr + '-' + ('0' + mo).slice(-2);
          if (!agg[key]) {
            agg[key] = { key: key, label: (monthNames[mo] || mo) + ' ' + yr, count: 0, sum: 0, assessments: [] };
          }
          agg[key].count++;
          agg[key].sum += Number(a.Total_Score || 0);
          agg[key].assessments.push(a);
        });
        return Object.keys(agg).sort().map(function (k) {
          return {
            key: k,
            label: agg[k].label,
            count: agg[k].count,
            avgScore: Math.round((agg[k].sum / agg[k].count) * 100) / 100,
            assessments: agg[k].assessments
          };
        });
      }

      function renderAreaChartSection() {
        var d = APP.pageData.saDash || {};
        var opts = d.filterOptions || {};
        var f = SA_CHART_FILTERS.area;
        var dataObj = buildAreaChartData();
        var hasFilter = !!(f.year || f.period || f.areaId || f.metric !== 'Avg_Score');
        var filterHtml = '<div class="chart-filter-bar">' +
          '<select class="chart-filter-select" onchange="SA_CHART_FILTERS.area.year=this.value;refreshDashAreaChart()">' +
          '<option value="">Semua Tahun</option>' +
          (opts.years || []).map(function (y) { return '<option value="' + esc(y) + '" ' + (String(f.year) === String(y) ? 'selected' : '') + '>' + esc(y) + '</option>'; }).join('') +
          '</select>' +
          '<select class="chart-filter-select" onchange="SA_CHART_FILTERS.area.period=this.value;refreshDashAreaChart()">' +
          '<option value="">Semua Periode</option>' +
          (opts.periods || []).map(function (p) { return '<option value="' + esc(p) + '" ' + (f.period === p ? 'selected' : '') + '>' + esc(p) + '</option>'; }).join('') +
          '</select>' +
          '<select class="chart-filter-select" onchange="SA_CHART_FILTERS.area.areaId=this.value;refreshDashAreaChart()">' +
          '<option value="">Semua Area</option>' +
          (APP.areas || []).map(function (ar) { return '<option value="' + esc(ar.Area_ID) + '" ' + (String(f.areaId) === String(ar.Area_ID) ? 'selected' : '') + '>' + esc(ar.Area_Name) + '</option>'; }).join('') +
          '</select>' +
          '<select class="chart-filter-select" onchange="SA_CHART_FILTERS.area.metric=this.value;refreshDashAreaChart()">' +
          '<option value="Avg_Score" ' + (f.metric === 'Avg_Score' ? 'selected' : '') + '>Nilai Total 5S</option>' +
          '<option value="Seiri" ' + (f.metric === 'Seiri' ? 'selected' : '') + '>Seiri (Ringkas)</option>' +
          '<option value="Seiton" ' + (f.metric === 'Seiton' ? 'selected' : '') + '>Seiton (Rapi)</option>' +
          '<option value="Seiso" ' + (f.metric === 'Seiso' ? 'selected' : '') + '>Seiso (Resik)</option>' +
          '<option value="Seiketsu" ' + (f.metric === 'Seiketsu' ? 'selected' : '') + '>Seiketsu (Rawat)</option>' +
          '<option value="Shitsuke" ' + (f.metric === 'Shitsuke' ? 'selected' : '') + '>Shitsuke (Rajin)</option>' +
          '</select>' +
          (hasFilter ? '<button type="button" class="chart-filter-reset" onclick="SA_CHART_FILTERS.area={year:\'\',period:\'\',metric:\'Avg_Score\',areaId:\'\'};refreshDashAreaChart()">Reset</button>' : '') +
          '</div>';
        return filterHtml + renderBarChartSvg(dataObj.items, 'Area_Name', dataObj.metricKey, '#2563EB', 'area');
      }

      function renderTrendChartSection() {
        var d = APP.pageData.saDash || {};
        var opts = d.filterOptions || {};
        var f = SA_CHART_FILTERS.trend;
        var areaList = APP.areas || [];
        var hasFilter = !!(f.year || f.areaId);
        var filterHtml = '<div class="chart-filter-bar">' +
          '<select class="chart-filter-select" onchange="SA_CHART_FILTERS.trend.year=this.value;refreshDashTrendChart()">' +
          '<option value="">Semua Tahun</option>' +
          (opts.years || []).map(function (y) { return '<option value="' + esc(y) + '" ' + (String(f.year) === String(y) ? 'selected' : '') + '>' + esc(y) + '</option>'; }).join('') +
          '</select>' +
          '<select class="chart-filter-select" onchange="SA_CHART_FILTERS.trend.areaId=this.value;refreshDashTrendChart()">' +
          '<option value="">Semua Area</option>' +
          areaList.map(function (ar) { return '<option value="' + esc(ar.Area_ID) + '" ' + (String(f.areaId) === String(ar.Area_ID) ? 'selected' : '') + '>' + esc(ar.Area_Name) + '</option>'; }).join('') +
          '</select>' +
          (hasFilter ? '<button type="button" class="chart-filter-reset" onclick="SA_CHART_FILTERS.trend={year:\'\',areaId:\'\'};refreshDashTrendChart()">Reset</button>' : '') +
          '</div>';
        return filterHtml + renderLineChartSvg(buildTrendChartData(), 'month');
      }

      function refreshDashAreaChart() {
        var el = document.getElementById('dashAreaChartHost');
        if (el) el.innerHTML = renderAreaChartSection();
      }

      function refreshDashTrendChart() {
        var el = document.getElementById('dashTrendChartHost');
        if (el) el.innerHTML = renderTrendChartSection();
      }

      function resolveClientGrade(score) {
        var grades = (APP.grades || []).filter(function (g) { return g.Is_Active !== false; });
        for (var i = 0; i < grades.length; i++) {
          if (score >= Number(grades[i].Min_Score || 0) && score <= Number(grades[i].Max_Score || 100)) {
            return grades[i].Grade_Name;
          }
        }
        return grades.length ? grades[grades.length - 1].Grade_Name : '-';
      }

      function buildAreaRankingData(mode) {
        var d = APP.pageData.saDash || {};
        var f = SA_CHART_FILTERS[mode] || { areaId: '', month: '', year: '' };
        if (!d.chartAssessments) {
          return mode === 'topAreas' ? (d.topAreas || []) : (d.bottomAreas || []);
        }
        var pool = getDashScoredRows(f);
        var agg = {};
        pool.forEach(function (a) {
          var arId = a.Area_ID || a.Area_Name;
          if (!agg[arId]) {
            agg[arId] = {
              Area_ID: a.Area_ID,
              Area_Name: a.Area_Name,
              Location: a.Location || '',
              count: 0,
              sumScore: 0
            };
          }
          agg[arId].count++;
          agg[arId].sumScore += Number(a.Total_Score || 0);
        });
        var list = Object.keys(agg).map(function (k) {
          var g = agg[k];
          var avg = Math.round((g.sumScore / (g.count || 1)) * 100) / 100;
          return {
            Area_ID: g.Area_ID,
            Area_Name: g.Area_Name,
            Location: g.Location,
            Audit_Count: g.count,
            Avg_Score: avg,
            Grade: resolveClientGrade(avg)
          };
        });
        list.sort(function (a, b) {
          return mode === 'topAreas' ? (b.Avg_Score - a.Avg_Score) : (a.Avg_Score - b.Avg_Score);
        });
        return list.slice(0, 5);
      }

      function getScheduledPeriodOptions() {
        var d = APP.pageData.saDash || {};
        var opts = d.filterOptions || {};
        var sources = [];
        if (Array.isArray(APP.pageData.scheduledPeriods)) sources = sources.concat(APP.pageData.scheduledPeriods);
        if (Array.isArray(opts.scheduledPeriods)) sources = sources.concat(opts.scheduledPeriods);
        else if (Array.isArray(opts.periods)) sources = sources.concat(opts.periods);
        if (Array.isArray(APP.pageData.schedules)) {
          sources = sources.concat(APP.pageData.schedules.map(function (s) { return s.Period_Name; }));
        }
        if (Array.isArray(APP.pageData.assessments)) {
          sources = sources.concat(APP.pageData.assessments.map(function (a) { return a.Period_Name; }));
        }
        var seen = {};
        var out = [];
        sources.forEach(function (p) {
          var lbl = formatPeriodLabel(p);
          if (lbl && lbl !== '-' && !seen[lbl]) {
            seen[lbl] = true;
            out.push(lbl);
          }
        });
        return out;
      }

      function renderAreaRankingSection(mode) {
        var d = APP.pageData.saDash || {};
        var opts = d.filterOptions || {};
        var f = SA_CHART_FILTERS[mode] || { areaId: '', month: '', year: '' };
        var isTop = mode === 'topAreas';
        var refreshFn = isTop ? 'refreshDashTopAreas()' : 'refreshDashBottomAreas()';
        var filterRef = 'SA_CHART_FILTERS.' + mode;

        var areaList = APP.areas || [];
        var yearMap = {};
        (opts.years || []).forEach(function (y) {
          var ys = String(y || '').trim();
          if (ys) yearMap[ys] = true;
        });
        getScheduledPeriodOptions().forEach(function (p) {
          var ym = String(p || '').match(/\b(20\d{2})\b/);
          if (ym) yearMap[ym[1]] = true;
        });
        var yearList = Object.keys(yearMap).sort(function (a, b) { return Number(b) - Number(a); });
        if (yearList.length === 0) yearList = [String(new Date().getFullYear())];

        var hasFilter = !!(f.areaId || f.month || f.year);
        var filterHtml = '<div class="chart-filter-bar">' +
          '<select class="chart-filter-select" onchange="' + filterRef + '.areaId=this.value;' + refreshFn + '">' +
          '<option value="">Semua Area</option>' +
          areaList.map(function (ar) { return '<option value="' + esc(ar.Area_ID) + '" ' + (String(f.areaId) === String(ar.Area_ID) ? 'selected' : '') + '>' + esc(ar.Area_Name) + '</option>'; }).join('') +
          '</select>' +
          '<select class="chart-filter-select" onchange="' + filterRef + '.month=this.value;' + refreshFn + '">' +
          '<option value="">Semua Bulan</option>' +
          ID_MONTH_NAMES.map(function (mName, idx) {
            var mVal = String(idx + 1);
            return '<option value="' + mVal + '" ' + (String(f.month) === mVal ? 'selected' : '') + '>' + esc(mName) + '</option>';
          }).join('') +
          '</select>' +
          '<select class="chart-filter-select" onchange="' + filterRef + '.year=this.value;' + refreshFn + '">' +
          '<option value="">Semua Tahun</option>' +
          yearList.map(function (yr) { return '<option value="' + esc(yr) + '" ' + (String(f.year) === String(yr) ? 'selected' : '') + '>' + esc(yr) + '</option>'; }).join('') +
          '</select>' +
          (hasFilter ? '<button type="button" class="chart-filter-reset" onclick="' + filterRef + '={areaId:\'\',month:\'\',year:\'\'};' + refreshFn + '">Reset</button>' : '') +
          '</div>';

        var items = buildAreaRankingData(mode);
        var tblHtml = items.length === 0
          ? '<div style="color:var(--gray-400);font-size:12.5px;padding:12px 4px;">Belum ada data area ternilai untuk filter yang dipilih.</div>'
          : '<div class="dash-grid-table-wrap"><table class="dash-grid-table"><thead><tr><th style="width:42px;text-align:center;">No</th><th>Area</th><th style="text-align:right;">Nilai</th><th>Grade</th></tr></thead><tbody>' +
          items.map(function (a, i) {
            return '<tr><td style="text-align:center;"><span class="rank-num ' + (isTop ? 'top' : 'low') + '" style="margin-right:0;">' + (i + 1) + '</span></td>' +
              '<td><b>' + esc(a.Area_Name) + '</b>' + (a.Location ? '<div style="font-size:11px;color:#64748B;">' + esc(a.Location) + '</div>' : '') + '</td>' +
              '<td style="text-align:right;font-weight:800;color:' + (isTop ? '#059669' : '#DC2626') + ';">' + fmtNum(a.Avg_Score, 1) + '</td>' +
              '<td>' + gradeBadge(a.Grade) + '</td></tr>';
          }).join('') + '</tbody></table></div>';

        return filterHtml + tblHtml;
      }

      function refreshDashTopAreas() {
        var el = document.getElementById('dashTopAreasHost');
        if (el) el.innerHTML = renderAreaRankingSection('topAreas');
      }

      function refreshDashBottomAreas() {
        var el = document.getElementById('dashBottomAreasHost');
        if (el) el.innerHTML = renderAreaRankingSection('bottomAreas');
      }

      function onChartValueClick(chartType, idx) {
        var list = CHART_CLICK_DATA[chartType] || [];
        var item = list[idx];
        if (!item) return;
        var assessments = item.assessments || [];
        if (assessments.length === 0) {
          var sourceRows = chartType === 'reportsMonth'
            ? ((APP.pageData.reports && APP.pageData.reports.analytics && APP.pageData.reports.analytics.filteredAssessments) || [])
            : ((APP.pageData.saDash && APP.pageData.saDash.chartAssessments) || []);
          assessments = sourceRows.filter(function (a) {
            if (chartType === 'area') return a.Area_Name === item.Area_Name;
            if (item.key) return (String(a.Audit_Year || '') + '-' + ('0' + Number(a.Audit_Month || 1)).slice(-2)) === item.key;
            return true;
          });
        }
        var title = chartType === 'area'
          ? ('Detail Grafik Area: ' + item.Area_Name)
          : ('Detail Grafik Bulan: ' + item.label);
        var mainScore = chartType === 'area'
          ? Number(item[SA_CHART_FILTERS.area.metric || 'Avg_Score'] || item.Avg_Score || 0)
          : Number(item.avgScore || 0);
        var auditCnt = chartType === 'area' ? (item.Audit_Count || assessments.length || 0) : (item.count || assessments.length || 0);

        var catGridHtml = '';
        if (chartType === 'area') {
          catGridHtml = '<div style="margin-bottom:14px;"><div style="font-size:12px;font-weight:700;color:#0F172A;margin-bottom:6px;">Rata-rata Skor per Kategori 5S</div>' +
            '<div class="dash-grid-table-wrap"><table class="dash-grid-table"><thead><tr><th>Seiri</th><th>Seiton</th><th>Seiso</th><th>Seiketsu</th><th>Shitsuke</th><th>Total</th></tr></thead><tbody><tr>' +
            '<td><b>' + fmtNum(item.Seiri, 2) + '</b></td>' +
            '<td><b>' + fmtNum(item.Seiton, 2) + '</b></td>' +
            '<td><b>' + fmtNum(item.Seiso, 2) + '</b></td>' +
            '<td><b>' + fmtNum(item.Seiketsu, 2) + '</b></td>' +
            '<td><b>' + fmtNum(item.Shitsuke, 2) + '</b></td>' +
            '<td style="color:#1D4ED8;"><b>' + fmtNum(item.Avg_Score, 2) + '</b></td>' +
            '</tr></tbody></table></div></div>';
        }

        var rowsHtml = assessments.map(function (a) {
          return '<tr>' +
            '<td><b>' + esc(a.Area_Name) + '</b></td>' +
            '<td>' + esc(formatPeriodLabel(a.Period_Name)) + '<div style="font-size:11px;color:#64748B;">' + esc(a.Assessment_Date || '-') + '</div></td>' +
            '<td>' + esc(a.Auditor_Name || '-') + '</td>' +
            '<td style="text-align:right;font-weight:700;">' + fmtNum(a.Total_Score, 2) + '</td>' +
            '<td>' + gradeBadge(a.Grade) + '</td>' +
            '<td><button type="button" class="pill-btn pill-btn-blue" onclick="closeModal();openAssessmentDetailModal(\'' + esc(a.Assessment_ID) + '\')">Detail</button></td>' +
            '</tr>';
        }).join('');

        openModal(title,
          '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin-bottom:14px;">' +
          '<div style="background:#EFF6FF;border:1px solid #BFDBFE;border-radius:10px;padding:10px 12px;"><div style="font-size:11px;color:#1E40AF;font-weight:700;">NILAI RATA-RATA</div><div style="font-size:22px;font-weight:800;color:#0F172A;">' + fmtNum(mainScore, 2) + '</div></div>' +
          '<div style="background:#F0FDF4;border:1px solid #BBF7D0;border-radius:10px;padding:10px 12px;"><div style="font-size:11px;color:#166534;font-weight:700;">JUMLAH AUDIT</div><div style="font-size:22px;font-weight:800;color:#0F172A;">' + auditCnt + '</div></div>' +
          '</div>' +
          catGridHtml +
          '<div style="font-size:12px;font-weight:700;color:#0F172A;margin-bottom:6px;">Daftar Penilaian Terkait</div>' +
          '<div class="dash-grid-table-wrap"><table class="dash-grid-table"><thead><tr><th>Area</th><th>Periode &amp; Tanggal</th><th>Penilai</th><th style="text-align:right;">Skor</th><th>Grade</th><th>Aksi</th></tr></thead><tbody>' +
          (rowsHtml || '<tr><td colspan="6" style="text-align:center;color:#64748B;">Rincian item tersedia di menu Hasil Penilaian.</td></tr>') +
          '</tbody></table></div>',
          '<button type="button" class="btn btn-primary" onclick="closeModal()">Tutup</button>',
          'modal-lg'
        );
      }

      function loadSuperAdminDashboard() {
        var hasCached = !!APP.pageData.saDash;
        if (hasCached) {
          renderSuperAdminDashboard();
          if (isPageCacheFresh('saDash')) return;
        } else {
          renderPageSkeleton('dashboard');
        }
        runGas('getSuperAdminDashboard', APP.token, SA_DASH_FILTERS)
          .then(function (res) {
            APP.pageData.saDash = res;
            markPageCacheFresh('saDash');
            if (APP.currentPage === 'dashboard') renderSuperAdminDashboard();
            scheduleBackgroundPrefetch();
          })
          .catch(function (err) {
            if (!hasCached) showToast(err.message, 'error');
          });
      }

      function renderSuperAdminDashboard() {
        var d = APP.pageData.saDash;
        var k = d.kpis;

        var hasComplianceDue = Number(k.auditComplianceDueCount || 0) > 0 && k.auditComplianceRate !== null && k.auditComplianceRate !== undefined;
        var complianceValueHtml = hasComplianceDue
          ? '<span style="color:#0F766E;">' + fmtNum(k.auditComplianceRate, 1) + '%</span>'
          : '<span style="color:#0F766E;">--</span>';
        var complianceSubHtml = hasComplianceDue
          ? 'Persentase audit yang selesai tepat waktu'
          : 'Belum ada data audit jatuh tempo';

        var kpiHtml = '<div class="kpi-grid">' +
          renderWaveKpiCard('purple', 'Total Area', k.totalAreas, 'Area kerja terdaftar', UI_ICONS.area, UI_ICONS.area) +
          renderWaveKpiCard('green', 'Total Penilai', k.totalAuditors, 'Auditor aktif', UI_ICONS.checkCircle, UI_ICONS.users) +
          renderWaveKpiCard('orange', 'Total Audit', k.totalAudits, 'Semua periode', UI_ICONS.barChart, UI_ICONS.calendar) +
          renderWaveKpiCard('emerald', 'Audit Selesai', k.completedAudits, 'Berstatus Disetujui', UI_ICONS.checkCircle, UI_ICONS.award) +
          renderWaveKpiCard('amber', 'Menunggu Verifikasi', k.waitingVerification, '<a href="javascript:void(0)" onclick="navigateTo(\'verification\')" style="color:#1D4ED8;font-weight:700;text-decoration:underline;">Tinjau sekarang →</a>', UI_ICONS.exclamation, UI_ICONS.hourglass) +
          renderWaveKpiCard('cyan', 'Rata-rata Nilai 5S', fmtNum(k.avgScore, 2), 'Skala 0 – 100', UI_ICONS.star, UI_ICONS.trendUp) +
          renderWaveKpiCard('red', 'Area Perlu Improvement', '<span style="color:#DC2626;">' + k.areasNeedImprovement + '</span>', 'Nilai di bawah ' + k.improvementThreshold, UI_ICONS.alert, UI_ICONS.alert) +
          renderWaveKpiCard('teal', 'Kepatuhan Audit', complianceValueHtml, complianceSubHtml, UI_ICONS.clipboardCheck, UI_ICONS.clipboardCheck) +
          '</div>';

        var topHtml = '<div id="dashTopAreasHost">' + renderAreaRankingSection('topAreas') + '</div>';
        var botHtml = '<div id="dashBottomAreasHost">' + renderAreaRankingSection('bottomAreas') + '</div>';

        var actHtml = (d.recentActivities || []).length === 0
          ? '<div style="color:var(--gray-400);font-size:12.5px;">Belum ada aktivitas tercatat.</div>'
          : '<div class="dash-grid-table-wrap"><table class="dash-grid-table"><thead><tr><th>Aktivitas</th><th>Pengguna &amp; Keterangan</th><th>Waktu</th></tr></thead><tbody>' +
          d.recentActivities.map(function (l) {
            return '<tr><td><span class="badge badge-gray">' + esc(l.Activity_Type) + '</span></td>' +
              '<td><b>' + esc(l.User_Name) + '</b>: ' + esc(l.Details) + '</td>' +
              '<td style="font-size:11px;color:#64748B;white-space:nowrap;">' + fmtDateTime(l.Timestamp) + '</td></tr>';
          }).join('') + '</tbody></table></div>';

        var completionBody = renderDonutChartSvg(k.completionRate, k.completedAudits, k.totalAudits) +
          '<div class="dash-grid-table-wrap" style="margin-top:12px;"><table class="dash-grid-table"><thead><tr><th>Status Audit</th><th style="text-align:right;">Jumlah</th></tr></thead><tbody>' +
          '<tr><td>Belum Dinilai</td><td style="text-align:right;font-weight:700;">' + d.statusBreakdown.belumDinilai + '</td></tr>' +
          '<tr><td>Draft</td><td style="text-align:right;font-weight:700;color:#2563EB;">' + d.statusBreakdown.draft + '</td></tr>' +
          '<tr><td>Menunggu Verifikasi</td><td style="text-align:right;font-weight:700;color:#D97706;">' + d.statusBreakdown.menungguVerifikasi + '</td></tr>' +
          '<tr><td>Perlu Revisi</td><td style="text-align:right;font-weight:700;color:#DC2626;">' + d.statusBreakdown.perluRevisi + '</td></tr>' +
          '</tbody></table></div>';

        document.getElementById('pageContent').innerHTML =
          kpiHtml +
          '<div class="grid-2">' +
          renderFancyCard('Rata-rata Nilai 5S per Area', UI_ICONS.barChart, '<div id="dashAreaChartHost">' + renderAreaChartSection() + '</div>', 'blue') +
          renderFancyCard('Tren Nilai Audit Bulanan', UI_ICONS.pie, '<div id="dashTrendChartHost">' + renderTrendChartSection() + '</div>', 'red') +
          '</div>' +
          '<div class="grid-3">' +
          renderFancyCard('Perbandingan 5 Kategori 5S', UI_ICONS.trendUp, renderCategoryProgressBars(d.categoryComparison, true), 'indigo') +
          renderFancyCard('Persentase Penyelesaian Audit', UI_ICONS.checkCircle, completionBody, 'emerald') +
          renderFancyCard('Ranking Area Tertinggi', UI_ICONS.award, topHtml, 'green') +
          '</div>' +
          '<div class="grid-2">' +
          renderFancyCard('Ranking Area Nilai Terendah', UI_ICONS.alert, botHtml, 'red') +
          renderFancyCard('Aktivitas Terbaru', UI_ICONS.clock, actHtml, 'amber', '<button class="btn btn-outline btn-sm" style="background:rgba(255,255,255,0.14);color:#fff;border-color:rgba(255,255,255,0.3);padding:4px 10px;" onclick="navigateTo(\'activity-log\')">Lihat Semua</button>') +
          '</div>';
      }

      /* ============================================================================
       * DEPT HEAD (VERIFIKATOR) DASHBOARD
       * ============================================================================ */
      function loadDeptHeadDashboard() {
        var hasCached = !!APP.pageData.dhDash;
        if (hasCached) {
          APP.pageData.saDash = APP.pageData.dhDash;
          renderDeptHeadDashboard();
          if (isPageCacheFresh('dhDash')) return;
        } else {
          renderPageSkeleton('dashboard');
        }
        runGas('getDeptHeadDashboard', APP.token, SA_DASH_FILTERS)
          .then(function (res) {
            APP.pageData.dhDash = res;
            APP.pageData.saDash = res;
            markPageCacheFresh('dhDash');
            if (APP.currentPage === 'dashboard') renderDeptHeadDashboard();
            scheduleBackgroundPrefetch();
          })
          .catch(function (err) {
            if (!hasCached) showToast(err.message, 'error');
          });
      }

      function renderDeptHeadDashboard() {
        var d = APP.pageData.dhDash;
        var k = d.kpis;
        var sb = d.statusBreakdown || {};
        var deptLabel = APP.user.Department_Name ? ('Departemen: ' + esc(APP.user.Department_Name)) : 'Wilayah Area Tanggung Jawab Anda';

        var kpiHtml = '<div class="kpi-grid">' +
          renderWaveKpiCard('blue', 'Total Penilaian', k.totalAudits, deptLabel, UI_ICONS.barChart, UI_ICONS.calendar) +
          renderWaveKpiCard('amber', 'Menunggu Verifikasi', k.waitingVerification, '<a href="javascript:void(0)" onclick="navigateTo(\'verification\')" style="color:#1D4ED8;font-weight:700;text-decoration:underline;">Verifikasi sekarang →</a>', UI_ICONS.exclamation, UI_ICONS.hourglass) +
          renderWaveKpiCard('emerald', 'Telah Disetujui', k.completedAudits, 'Masuk rekap resmi', UI_ICONS.checkCircle, UI_ICONS.award) +
          renderWaveKpiCard('red', 'Perlu Revisi', '<span style="color:#DC2626;">' + (sb.perluRevisi || 0) + '</span>', 'Dikembalikan ke auditor', UI_ICONS.alert, UI_ICONS.alert) +
          renderWaveKpiCard('cyan', 'Rata-rata Nilai 5S', fmtNum(k.avgScore, 2), 'Dari audit disetujui', UI_ICONS.star, UI_ICONS.trendUp) +
          renderWaveKpiCard('purple', 'Area Tanggung Jawab', (d.assignedAreas || []).length, 'Area kerja terverifikasi', UI_ICONS.area, UI_ICONS.area) +
          '</div>';

        var pendingRows = (d.pendingAssessments || []).map(function (p) {
          return '<tr>' +
            '<td><b>' + esc(p.Area_Name) + '</b>' + (p.Location ? '<div style="font-size:11px;color:#64748B;">' + esc(p.Location) + '</div>' : '') + '</td>' +
            '<td>' + esc(p.Department_Name || '-') + '</td>' +
            '<td>' + esc(p.Auditor_Name) + '</td>' +
            '<td style="white-space:nowrap;">' + esc(p.Assessment_Date || '-') + '<div style="font-size:11px;color:#64748B;">' + esc(formatPeriodLabel(p.Period_Name)) + '</div></td>' +
            '<td style="font-weight:800;color:#0F172A;">' + fmtNum(p.Total_Score, 2) + ' ' + gradeBadge(p.Grade) + '</td>' +
            '<td>' + statusPillWithIcon(p.Status) + '</td>' +
            '<td><button type="button" class="pill-btn pill-btn-rose" style="background:#DC2626;color:#fff;border-color:#DC2626;" onclick="openAssessmentDetailModal(\'' + esc(p.Assessment_ID) + '\',true)">Lihat Detail</button></td>' +
            '</tr>';
        }).join('');

        var pendingCard = renderFancyCard(
          'Penilaian Menunggu Verifikasi (' + (d.pendingAssessments || []).length + ')',
          MENU_ICONS.verify,
          '<div class="table-wrap"><table class="dash-grid-table"><thead><tr><th>Area</th><th>Departemen</th><th>Auditor</th><th>Tanggal</th><th>Nilai Akhir</th><th>Status</th><th>Aksi</th></tr></thead><tbody>' +
          (pendingRows || '<tr><td colspan="7" style="text-align:center;padding:22px;color:#64748B;">Tidak ada penilaian yang menunggu verifikasi saat ini.</td></tr>') +
          '</tbody></table></div>',
          'amber',
          '<button class="btn btn-outline btn-sm" style="background:rgba(255,255,255,0.14);color:#fff;border-color:rgba(255,255,255,0.3);padding:4px 10px;" onclick="navigateTo(\'verification\')">Buka Menu Verifikasi</button>'
        );

        var areaListRows = (d.assignedAreas || []).map(function (ar, idx) {
          return '<tr>' +
            '<td style="text-align:center;font-weight:700;">' + (idx + 1) + '</td>' +
            '<td><b>' + esc(ar.Area_Name) + '</b></td>' +
            '<td>' + esc(ar.Department_Name || APP.user.Department_Name || '-') + '</td>' +
            '<td>' + esc(ar.Location || '-') + '</td>' +
            '<td>' + esc(ar.PIC_Area || '-') + '</td>' +
            '</tr>';
        }).join('');

        var assignedAreasCard = renderFancyCard(
          'Daftar Area Tanggung Jawab Anda',
          UI_ICONS.area,
          '<div class="dash-grid-table-wrap"><table class="dash-grid-table"><thead><tr><th style="width:42px;text-align:center;">No</th><th>Nama Area</th><th>Departemen</th><th>Lokasi</th><th>PIC Area</th></tr></thead><tbody>' +
          (areaListRows || '<tr><td colspan="5" style="text-align:center;padding:20px;color:#64748B;">Belum ada area yang ditugaskan. Hubungi Super Admin Utama.</td></tr>') +
          '</tbody></table></div>',
          'purple'
        );

        document.getElementById('pageContent').innerHTML =
          kpiHtml +
          '<div style="margin-bottom:16px;">' + pendingCard + '</div>' +
          '<div class="grid-2">' +
          renderFancyCard('Rata-rata Nilai 5S per Area', UI_ICONS.barChart, '<div id="dashAreaChartHost">' + renderAreaChartSection() + '</div>', 'blue') +
          renderFancyCard('Tren Nilai Audit Bulanan', UI_ICONS.pie, '<div id="dashTrendChartHost">' + renderTrendChartSection() + '</div>', 'red') +
          '</div>' +
          '<div class="grid-2">' +
          renderFancyCard('Perbandingan 5 Kategori 5S', UI_ICONS.trendUp, renderCategoryProgressBars(d.categoryComparison, true), 'indigo') +
          assignedAreasCard +
          '</div>';
      }

      /* ============================================================================
       * PENILAI DASHBOARD, TASKS & HISTORY
       * ============================================================================ */
      function loadAuditorDashboard() {
        var hasCached = !!APP.pageData.auditorDash;
        if (hasCached) {
          renderAuditorDashboard();
          if (isPageCacheFresh('auditorDash')) return;
        } else {
          renderPageSkeleton('cards');
        }
        runGas('getAuditorDashboard', APP.token)
          .then(function (res) {
            APP.pageData.auditorDash = res;
            markPageCacheFresh('auditorDash');
            if (APP.currentPage === 'dashboard') renderAuditorDashboard();
            scheduleBackgroundPrefetch();
          })
          .catch(function (err) {
            if (!hasCached) showToast(err.message, 'error');
          });
      }

      function renderAuditorTaskCardHtml(t, showFormName) {
        var editable = t.Status === 'Belum Dinilai' || t.Status === 'Draft' || t.Status === 'Perlu Revisi';
        var stCls = t.Status === 'Perlu Revisi' ? 'st-revisi'
          : (t.Status === 'Draft' ? 'st-draft'
            : (t.Status === 'Belum Dinilai' ? 'st-belum'
              : (t.Status === 'Menunggu Verifikasi' ? 'st-wait' : 'st-ok')));

        var btnHtml = editable
          ? '<button type="button" class="pill-btn" style="background:' + (t.Status === 'Perlu Revisi' ? 'linear-gradient(135deg,#DC2626,#EF4444)' : (t.Status === 'Draft' ? 'linear-gradient(135deg,#1D4ED8,#2563EB)' : 'linear-gradient(135deg,#0B2559,#1D4ED8)')) + ';color:#FFFFFF;border:none;padding:8px 14px;font-weight:700;" onclick="startWizard(\'' + esc(t.Assessment_ID) + '\')">' +
          (t.Status === 'Belum Dinilai' ? 'Mulai Penilaian →' : (t.Status === 'Perlu Revisi' ? 'Perbaiki Revisi →' : 'Lanjutkan Draft →')) + '</button>'
          : '<button type="button" class="pill-btn pill-btn-blue" style="padding:7px 14px;" onclick="openAssessmentDetailModal(\'' + esc(t.Assessment_ID) + '\')">Lihat Detail</button>';

        return '<div class="auditor-task-card ' + stCls + '">' +
          '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">' +
          '<div style="min-width:0;">' +
          '<div style="font-size:16px;font-weight:800;color:#0B214E;margin-top:1px;">' + esc(t.Area_Name) + '</div>' +
          '</div>' +
          statusPillWithIcon(t.Status) +
          '</div>' +
          '<div class="task-meta-grid">' +
          '<div class="task-meta-item"><span>Lokasi</span><b title="' + esc(t.Location || '-') + '">' + esc(t.Location || '-') + '</b></div>' +
          '<div class="task-meta-item"><span>Periode</span><b title="' + esc(formatPeriodLabel(t.Period_Name)) + '">' + esc(formatPeriodLabel(t.Period_Name)) + '</b></div>' +
          '<div class="task-meta-item" style="' + (showFormName ? '' : 'grid-column:1/-1;') + '"><span>Jadwal Audit</span><b>' + esc(t.Start_Date || '-') + ' s/d ' + esc(t.End_Date || '-') + '</b></div>' +
          (showFormName ? '<div class="task-meta-item"><span>Form</span><b title="' + esc(t.Form_Name || '-') + '">' + esc(t.Form_Name || '-') + '</b></div>' : '') +
          '</div>' +
          (t.Revision_Reason && t.Status === 'Perlu Revisi' ? '<div class="alert-banner alert-danger" style="padding:8px 10px;margin:0;font-size:12px;"><b>Alasan Revisi:</b> ' + esc(t.Revision_Reason) + '</div>' : '') +
          '<div style="display:flex;justify-content:space-between;align-items:center;padding-top:8px;border-top:1px solid #E2E8F0;gap:8px;flex-wrap:wrap;">' +
          '<span style="font-size:12px;color:#475569;">' + (t.Total_Score > 0 ? 'Skor: <b style="color:#0F172A;font-size:13.5px;">' + fmtNum(t.Total_Score, 1) + '</b> ' + gradeBadge(t.Grade) : '<span style="color:#2563EB;font-weight:600;">Siap dinilai</span>') + '</span>' +
          btnHtml +
          '</div>' +
          '</div>';
      }

      function renderAuditorDashboard() {
        var d = APP.pageData.auditorDash;
        var s = d.stats;
        var uAvSrc = getAvatarSrcFromUser(APP.user);
        var nextTask = (d.tasks || []).filter(function (t) {
          return t.Status === 'Perlu Revisi' || t.Status === 'Draft' || t.Status === 'Belum Dinilai';
        })[0];

        var welcomeHtml = '<div class="auditor-welcome-card">' +
          '<div style="display:flex;align-items:center;gap:12px;min-width:0;position:relative;z-index:2;">' +
          '<div class="avatar-circle" style="width:48px;height:48px;border:2.5px solid rgba(255,255,255,0.65);background:#1E3A8A;">' +
          (uAvSrc ? '<img src="' + esc(uAvSrc) + '" alt="Avatar">' : getDefaultAvatarSvg()) +
          '</div>' +
          '<div style="min-width:0;">' +
          '<div style="font-size:16.5px;font-weight:800;line-height:1.25;">Halo, ' + esc(APP.user.Name) + '</div>' +
          '<div style="font-size:12px;color:#DBEAFE;margin-top:2px;">' +
          (nextTask ? 'Ada ' + (s.belumDinilai + s.draft + s.perluRevisi) + ' tugas audit aktif yang perlu diselesaikan' : 'Semua tugas penilaian 5S Anda sudah terkirim!') +
          '</div>' +
          '</div>' +
          '</div>' +
          '<div style="position:relative;z-index:2;">' +
          (nextTask
            ? '<button type="button" class="btn" style="background:#FFFFFF;color:#0D47A1;font-weight:800;border-radius:11px;padding:9px 14px;box-shadow:0 4px 12px rgba(0,0,0,0.16);" onclick="startWizard(\'' + esc(nextTask.Assessment_ID) + '\')">' +
            UI_ICONS.edit.replace('viewBox', 'width="15" height="15" viewBox') + ' ' + (nextTask.Status === 'Perlu Revisi' ? 'Perbaiki Revisi' : (nextTask.Status === 'Draft' ? 'Lanjutkan Audit' : 'Mulai Nilai 5S')) + '</button>'
            : '<button type="button" class="btn" style="background:rgba(255,255,255,0.18);color:#FFFFFF;border:1px solid rgba(255,255,255,0.35);font-weight:700;border-radius:11px;padding:8px 14px;" onclick="navigateTo(\'history\')">Lihat Riwayat →</button>') +
          '</div>' +
          '</div>';

        var kpiHtml = '<div class="kpi-grid-3">' +
          renderWaveKpiCard('blue', 'Total Tugas', s.totalTasks, 'Semua jadwal Anda', UI_ICONS.clipboard, UI_ICONS.calendar) +
          renderWaveKpiCard('purple', 'Belum Dinilai', s.belumDinilai, 'Menunggu dikerjakan', UI_ICONS.edit, UI_ICONS.area) +
          renderWaveKpiCard('cyan', 'Draft', s.draft, 'Tersimpan sementara', UI_ICONS.fileDoc, UI_ICONS.edit) +
          renderWaveKpiCard('amber', 'Menunggu Verifikasi', s.menungguVerifikasi, 'Ditinjau Super Admin', UI_ICONS.clock, UI_ICONS.hourglass) +
          renderWaveKpiCard('emerald', 'Disetujui', s.disetujui, 'Audit selesai', UI_ICONS.checkCircle, UI_ICONS.award) +
          renderWaveKpiCard('red', 'Perlu Revisi', '<span style="color:#DC2626;">' + s.perluRevisi + '</span>', 'Segera perbaiki', UI_ICONS.alert, UI_ICONS.alert) +
          '</div>';

        var taskCards = (d.tasks || []).map(function (t) { return renderAuditorTaskCardHtml(t, false); }).join('');

        var tasksGridHtml = '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,265px),1fr));gap:12px;">' +
          (taskCards || '<div style="grid-column:1/-1;text-align:center;padding:30px;color:#64748B;">Belum ada tugas audit yang dijadwalkan untuk Anda.</div>') +
          '</div>';

        document.getElementById('pageContent').innerHTML =
          '<div class="forms-showcase-wrap" style="padding-bottom:26px;">' +
          welcomeHtml +
          kpiHtml +
          renderFancyCard('Daftar Tugas Audit 5S Anda', UI_ICONS.clipboard, tasksGridHtml, 'blue',
            '<button class="btn btn-outline btn-sm" style="background:rgba(255,255,255,0.16);color:#fff;border-color:rgba(255,255,255,0.35);padding:5px 11px;border-radius:8px;" onclick="navigateTo(\'tasks\')">Semua Tugas</button>') +
          '</div>';
      }

      var TASKS_UI = { search: '', status: '', page: 1 };
      function loadAuditorTasksPage() {
        var hasCached = !!APP.pageData.auditorDash;
        if (hasCached) {
          renderAuditorTasksPage();
          if (isPageCacheFresh('auditorDash')) return;
        } else {
          renderPageSkeleton('cards');
        }
        runGas('getAuditorDashboard', APP.token)
          .then(function (res) {
            APP.pageData.auditorDash = res;
            markPageCacheFresh('auditorDash');
            if (APP.currentPage === 'tasks') renderAuditorTasksPage();
          })
          .catch(function (err) {
            if (!hasCached) showToast(err.message, 'error');
          });
      }

      function renderAuditorTasksPage() {
        var tasks = (APP.pageData.auditorDash && APP.pageData.auditorDash.tasks) || [];
        var filtered = tasks.filter(function (t) {
          if (TASKS_UI.status && t.Status !== TASKS_UI.status) return false;
          if (TASKS_UI.search) {
            var q = TASKS_UI.search.toLowerCase();
            if ((t.Area_Name + ' ' + formatPeriodLabel(t.Period_Name) + ' ' + t.Location).toLowerCase().indexOf(q) === -1) return false;
          }
          return true;
        });
        var pg = paginateArray(filtered, TASKS_UI.page, 8);
        var taskCards = pg.items.map(function (t) { return renderAuditorTaskCardHtml(t, true); }).join('');

        document.getElementById('pageContent').innerHTML =
          '<div class="forms-showcase-wrap" style="padding-bottom:28px;">' +
          '<div class="blue-filter-card">' +
          '<div class="bfc-field" style="flex:1.6;">' +
          '<div class="bfc-icon">' + UI_ICONS.clipboard.replace('viewBox', 'width="17" height="17" viewBox') + '</div>' +
          '<div class="bfc-input-wrap"><label class="bfc-label">Cari Tugas Penilaian</label>' +
          '<input type="text" class="bfc-control" value="' + esc(TASKS_UI.search) + '" placeholder="Cari area, lokasi, periode..." oninput="TASKS_UI.search=this.value;TASKS_UI.page=1;renderAuditorTasksPage()"></div>' +
          '</div>' +
          '<div class="bfc-divider"></div>' +
          '<div class="bfc-field">' +
          '<div class="bfc-icon" style="background:#EFF6FF;color:#1D4ED8;box-shadow:none;border:1px solid #BFDBFE;">' + UI_ICONS.checkCircle.replace('viewBox', 'width="17" height="17" viewBox') + '</div>' +
          '<div class="bfc-input-wrap"><label class="bfc-label">Status Tugas</label>' +
          '<select class="bfc-control" onchange="TASKS_UI.status=this.value;TASKS_UI.page=1;renderAuditorTasksPage()">' +
          '<option value="">Semua Status</option>' +
          ['Belum Dinilai', 'Draft', 'Perlu Revisi', 'Menunggu Verifikasi', 'Disetujui'].map(function (st) { return '<option value="' + st + '" ' + (TASKS_UI.status === st ? 'selected' : '') + '>' + st + '</option>'; }).join('') +
          '</select></div>' +
          '</div>' +
          '</div>' +
          '<div class="forms-table-card">' +
          '<div class="fancy-card-header"><div class="fancy-card-title">' + UI_ICONS.clipboard + '<span>Daftar Tugas Penilaian Anda</span></div><span class="badge" style="background:rgba(255,255,255,0.2);color:#fff;">' + filtered.length + ' Tugas</span></div>' +
          '<div class="card-body"><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,265px),1fr));gap:12px;">' +
          (taskCards || '<div style="grid-column:1/-1;text-align:center;padding:28px;color:#64748B;">Tidak ada tugas ditemukan.</div>') +
          '</div></div>' + renderPaginationFooter(pg, 'gotoTasksPage') +
          '</div>' +
          '</div>';
      }
      function gotoTasksPage(p) { TASKS_UI.page = p; renderAuditorTasksPage(); }

      var AUD_HIST_UI = { search: '', status: '', page: 1 };
      function gotoAudHistPage(p) { AUD_HIST_UI.page = p; renderAuditorHistoryPage(); }

      function loadAuditorHistoryPage() {
        var hasCached = !!APP.pageData.auditorHistory;
        if (hasCached) {
          renderAuditorHistoryPage();
          if (isPageCacheFresh('auditorHistory')) return;
        } else {
          renderPageSkeleton('cards');
        }
        runGas('getAssessmentsList', APP.token, {})
          .then(function (res) {
            APP.pageData.auditorHistory = (res.assessments || []).filter(function (a) {
              return a.Status !== 'Belum Dinilai';
            });
            markPageCacheFresh('auditorHistory');
            if (APP.currentPage === 'history') renderAuditorHistoryPage();
          })
          .catch(function (err) {
            if (!hasCached) showToast(err.message, 'error');
          });
      }

      function renderAuditorHistoryPage() {
        var list = (APP.pageData.auditorHistory || []).filter(function (a) {
          if (AUD_HIST_UI.status && a.Status !== AUD_HIST_UI.status) return false;
          if (AUD_HIST_UI.search) {
            var q = AUD_HIST_UI.search.toLowerCase();
            if ((a.Area_Name + ' ' + formatPeriodLabel(a.Period_Name)).toLowerCase().indexOf(q) === -1) return false;
          }
          return true;
        });
        var pg = paginateArray(list, AUD_HIST_UI.page, 8);
        var cards = pg.items.map(function (a) {
          var stCls = a.Status === 'Perlu Revisi' ? 'st-revisi'
            : (a.Status === 'Draft' ? 'st-draft'
              : (a.Status === 'Menunggu Verifikasi' ? 'st-wait' : 'st-ok'));
          return '<div class="auditor-task-card ' + stCls + '">' +
            '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">' +
            '<div style="min-width:0;">' +
            '<div style="font-size:16px;font-weight:800;color:#0B214E;margin-top:1px;">' + esc(a.Area_Name) + '</div>' +
            '</div>' +
            statusPillWithIcon(a.Status) +
            '</div>' +
            '<div class="task-meta-grid">' +
            '<div class="task-meta-item"><span>Periode</span><b>' + esc(formatPeriodLabel(a.Period_Name)) + '</b></div>' +
            '<div class="task-meta-item"><span>Tanggal Nilai</span><b>' + esc(a.Assessment_Date || '-') + '</b></div>' +
            '<div class="task-meta-item"><span>Nilai Akhir</span><b style="font-size:14px;color:#0D47A1;">' + fmtNum(a.Total_Score, 2) + ' ' + gradeBadge(a.Grade) + '</b></div>' +
            '<div class="task-meta-item"><span>Dokumentasi</span><b>' + a.Evidence_Count + ' foto</b></div>' +
            '</div>' +
            '<div style="display:flex;gap:8px;padding-top:4px;">' +
            '<button type="button" class="pill-btn pill-btn-blue" style="flex:1;justify-content:center;padding:8px 10px;" onclick="openAssessmentDetailModal(\'' + esc(a.Assessment_ID) + '\')">Lihat Detail</button>' +
            '<button type="button" class="pill-btn" style="flex:1;justify-content:center;padding:8px 10px;background:linear-gradient(135deg,#0B2559,#1D4ED8);color:#fff;border:none;" onclick="triggerExportAssessmentPdf(\'' + esc(a.Assessment_ID) + '\')">' + UI_ICONS.fileDoc.replace('viewBox', 'width="13" height="13" viewBox') + ' Unduh PDF</button>' +
            '</div>' +
            '</div>';
        }).join('');

        document.getElementById('pageContent').innerHTML =
          '<div class="forms-showcase-wrap" style="padding-bottom:28px;">' +
          '<div class="blue-filter-card">' +
          '<div class="bfc-field" style="flex:1.6;">' +
          '<div class="bfc-icon">' + UI_ICONS.history.replace('viewBox', 'width="17" height="17" viewBox') + '</div>' +
          '<div class="bfc-input-wrap"><label class="bfc-label">Cari Riwayat Audit</label>' +
          '<input type="text" class="bfc-control" value="' + esc(AUD_HIST_UI.search) + '" placeholder="Cari area, periode..." oninput="AUD_HIST_UI.search=this.value;AUD_HIST_UI.page=1;renderAuditorHistoryPage()"></div>' +
          '</div>' +
          '<div class="bfc-divider"></div>' +
          '<div class="bfc-field">' +
          '<div class="bfc-icon" style="background:#EFF6FF;color:#1D4ED8;box-shadow:none;border:1px solid #BFDBFE;">' + UI_ICONS.checkCircle.replace('viewBox', 'width="17" height="17" viewBox') + '</div>' +
          '<div class="bfc-input-wrap"><label class="bfc-label">Status</label>' +
          '<select class="bfc-control" onchange="AUD_HIST_UI.status=this.value;AUD_HIST_UI.page=1;renderAuditorHistoryPage()">' +
          '<option value="">Semua Status</option>' +
          ['Draft', 'Menunggu Verifikasi', 'Perlu Revisi', 'Disetujui'].map(function (st) { return '<option value="' + st + '" ' + (AUD_HIST_UI.status === st ? 'selected' : '') + '>' + st + '</option>'; }).join('') +
          '</select></div>' +
          '</div>' +
          '</div>' +
          '<div class="forms-table-card">' +
          '<div class="fancy-card-header"><div class="fancy-card-title">' + UI_ICONS.history + '<span>Riwayat Penilaian 5S Anda</span></div><span class="badge" style="background:rgba(255,255,255,0.2);color:#fff;">' + list.length + ' Riwayat</span></div>' +
          '<div class="card-body"><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,265px),1fr));gap:12px;">' +
          (cards || '<div style="grid-column:1/-1;text-align:center;padding:28px;color:#64748B;">Belum ada riwayat penilaian.</div>') +
          '</div></div>' + renderPaginationFooter(pg, 'gotoAudHistPage') +
          '</div>' +
          '</div>';
      }

      /* ============================================================================
       * ASSESSMENT WIZARD (8 STAGES)
       * ============================================================================ */
      function loadWizardEntryPage() {
        if (APP.wizard.assessment) {
          renderWizard();
          return;
        }
        setLoading(true, 'Memuat tugas aktif...');
        runGas('getAuditorDashboard', APP.token)
          .then(function (res) {
            setLoading(false);
            APP.pageData.auditorDash = res;
            var editable = (res.tasks || []).filter(function (t) {
              return t.Status === 'Belum Dinilai' || t.Status === 'Draft' || t.Status === 'Perlu Revisi';
            });
            var cards = editable.map(function (t) {
              return renderAuditorTaskCardHtml(t, true);
            }).join('');

            document.getElementById('pageContent').innerHTML =
              '<div class="forms-showcase-wrap" style="padding-bottom:28px;">' +
              '<div class="forms-info-strip">' +
              '<span style="color:#2563EB;display:inline-flex;">' + UI_ICONS.clipboard + '</span>' +
              '<span><b>Tahap 1 — Pilih Tugas Penilaian:</b> Pilih tugas audit aktif di bawah ini untuk memulai atau melanjutkan penilaian 5S.</span>' +
              '</div>' +
              '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,265px),1fr));gap:12px;">' +
              (cards || '<div class="forms-table-card" style="grid-column:1/-1;padding:34px;text-align:center;color:#64748B;">Tidak ada tugas penilaian aktif yang perlu diisi saat ini.</div>') +
              '</div>' +
              '</div>';
          })
          .catch(function (err) { setLoading(false); showToast(err.message, 'error'); });
      }

      function startWizard(assessmentId) {
        setLoading(true, 'Membuka instrumen penilaian 5S...');
        Promise.all([
          runGas('getAssessmentForWizard', APP.token, assessmentId),
          runGas('getEvidenceImages', APP.token, assessmentId)
        ]).then(function (results) {
          setLoading(false);
          var wiz = results[0];
          var imgs = results[1] || {};
          APP.wizard = {
            assessment: wiz.assessment,
            categories: wiz.categories || [],
            questions: wiz.questions || [],
            docRules: wiz.docRules || [],
            answers: wiz.answers || {},
            evidence: wiz.evidence || [],
            evidenceImages: imgs.images || {},
            verificationHistory: wiz.verificationHistory || [],
            stepIndex: 0,
            subStep: 'questions',
            dirty: false,
            savePromise: null,
            submitting: false
          };
          APP.currentPage = 'assessment-wizard';
          document.getElementById('topbarTitle').textContent = 'Form Penilaian 5S';
          if (APP.user && APP.user.Role === 'Super Admin') {
            renderSidebarMenu();
          } else {
            renderAuditorBottomNav();
          }
          renderWizard();
        }).catch(function (err) { setLoading(false); showToast(err.message, 'error'); });
      }

      function computeWizardPreviewScores() {
        var w = APP.wizard;
        var catResults = [];
        var sumPct = 0;
        w.categories.forEach(function (cat) {
          var qs = w.questions.filter(function (q) { return q.Category_ID === cat.Category_ID; });
          var actual = 0, answered = 0;
          qs.forEach(function (q) {
            var a = w.answers[q.Question_ID];
            var sc = a ? parseInt(a.Score, 10) : 0;
            if (sc >= 1 && sc <= 4) { actual += sc; answered++; }
          });
          var max = qs.length * 4;
          var pct = max > 0 ? Math.round(((actual / max) * 100) * 100) / 100 : 0;
          sumPct += pct;
          catResults.push({
            Category_ID: cat.Category_ID,
            Category_Name: cat.Category_Name,
            Indonesian_Name: cat.Indonesian_Name,
            totalQ: qs.length,
            answeredQ: answered,
            actualScore: actual,
            maxScore: max,
            pct: pct
          });
        });
        var finalScore = w.categories.length > 0 ? Math.round((sumPct / w.categories.length) * 100) / 100 : 0;
        var grade = '-';
        var activeGrades = (APP.grades || []).filter(function (g) { return g.Is_Active; }).sort(function (a, b) { return b.Min_Score - a.Min_Score; });
        for (var i = 0; i < activeGrades.length; i++) {
          if (finalScore >= activeGrades[i].Min_Score) { grade = activeGrades[i].Grade_Name; break; }
        }
        return { catResults: catResults, finalScore: finalScore, grade: grade };
      }

      function renderWizard() {
        var w = APP.wizard;
        if (!w.assessment) { loadWizardEntryPage(); return; }
        var a = w.assessment;
        var preview = computeWizardPreviewScores();

        var steps = [
          '1. Pilih Tugas',
          '2. Seiri',
          '3. Seiton',
          '4. Seiso',
          '5. Seiketsu',
          '6. Shitsuke',
          '7. Review',
          '8. Submit'
        ];

        var stepperHtml = '<div class="wizard-stepper">' + steps.map(function (lbl, idx) {
          var cls = 'step-pill';
          if (w.stepIndex === idx) cls += ' active';
          else if (idx >= 1 && idx <= 5) {
            var cr = preview.catResults[idx - 1];
            var catId = w.categories[idx - 1] ? w.categories[idx - 1].Category_ID : '';
            var rule = w.docRules.filter(function (r) { return r.Category_ID === catId; })[0] || {};
            var evCount = w.evidence.filter(function (e) { return e.Category_ID === catId; }).length;
            var docOk = !rule.Is_Required || evCount >= Number(rule.Min_Photos || 0);
            if (cr && cr.answeredQ === cr.totalQ && cr.totalQ > 0 && docOk) cls += ' done';
          }
          return '<button type="button" class="' + cls + '" onclick="wizardGoToStep(' + idx + ')">' +
            '<span class="step-num">' + (idx + 1) + '</span>' + esc(lbl.replace(/^\d+\.\s*/, '')) + '</button>';
        }).join('') + '</div>';

        var revisionBanner = (a.Status === 'Perlu Revisi' && a.Revision_Reason)
          ? '<div class="alert-banner alert-danger"><div><b>Permintaan Revisi Super Admin:</b> ' + esc(a.Revision_Reason) + '</div></div>'
          : '';

        var headerBar = '<div class="blue-filter-card wizard-header-bar" style="justify-content:space-between;margin-bottom:12px;">' +
          '<div style="display:flex;align-items:center;gap:10px;min-width:0;flex:1;">' +
          '<div class="form-doc-icon">' + UI_ICONS.clipboard + '</div>' +
          '<div style="min-width:0;">' +
          '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">' +
          '<span style="font-weight:800;font-size:15.5px;color:#0B214E;">' + esc(a.Area_Name) + '</span>' + statusPillWithIcon(a.Status) +
          '</div>' +
          '<div style="font-size:12px;color:#64748B;margin-top:2px;">' + (a.Location ? esc(a.Location) + ' • ' : '') + esc(formatPeriodLabel(a.Period_Name)) + '</div>' +
          '</div>' +
          '</div>' +
          '<div class="wizard-header-actions" style="display:flex;gap:8px;flex-wrap:wrap;">' +
          '<button type="button" class="pill-btn pill-btn-blue" onclick="APP.wizard.assessment=null;navigateTo(\'tasks\')">← Ganti Tugas</button>' +
          '<button type="button" class="btn btn-blue-solid" style="padding:8px 14px;" onclick="saveWizardDraftNow(true)">Simpan Draft</button>' +
          '</div></div>';

        var bodyHtml = '';
        if (w.stepIndex === 0) bodyHtml = renderWizardStepTask();
        else if (w.stepIndex >= 1 && w.stepIndex <= 5) bodyHtml = renderWizardStepCategory(w.stepIndex - 1);
        else if (w.stepIndex === 6) bodyHtml = renderWizardStepReview(preview);
        else bodyHtml = renderWizardStepSubmit(preview);

        document.getElementById('pageContent').innerHTML =
          '<div class="forms-showcase-wrap" style="padding-bottom:26px;">' +
          headerBar + revisionBanner + stepperHtml + bodyHtml +
          '</div>';
      }

      function renderWizardStepTask() {
        var a = APP.wizard.assessment;
        return '<div class="forms-table-card">' +
          '<div class="fancy-card-header"><div class="fancy-card-title">' + UI_ICONS.clipboard + '<span>Tahap 1: Informasi Tugas Penilaian</span></div></div>' +
          '<div class="card-body">' +
          '<div class="task-meta-grid" style="margin-bottom:12px;">' +
          '<div class="task-meta-item"><span>Nama Penilai</span><b>' + esc(a.Auditor_Name) + '</b></div>' +
          '<div class="task-meta-item"><span>Form Penilaian</span><b>' + esc(a.Form_Name) + ' (' + esc(a.Version_Label) + ')</b></div>' +
          '<div class="task-meta-item"><span>Area &amp; Lokasi</span><b>' + esc(a.Area_Name) + (a.Location ? ' (' + esc(a.Location) + ')' : '') + '</b></div>' +
          '<div class="task-meta-item"><span>Periode Audit</span><b>' + esc(formatPeriodLabel(a.Period_Name)) + '</b></div>' +
          '</div>' +
          '<div class="form-group"><label class="form-label">Tanggal Pelaksanaan Audit</label><input type="date" class="form-control" value="' + esc(a.Assessment_Date) + '" onchange="APP.wizard.assessment.Assessment_Date=this.value;APP.wizard.dirty=true;"></div>' +
          '<div class="forms-info-strip" style="margin-top:12px;">Alur penilaian: Isi nilai 1–4 pada seluruh pertanyaan di setiap kategori 5S, lalu unggah foto dokumentasi sebelum melanjutkan ke pilar berikutnya.</div>' +
          '<div class="wizard-nav-actions" style="justify-content:flex-end;">' +
          '<button type="button" class="btn btn-blue-solid" onclick="wizardGoToStep(1)">Mulai Penilaian Seiri →</button>' +
          '</div>' +
          '</div></div>';
      }

      function renderWizardStepCategory(catIdx) {
        var w = APP.wizard;
        var cat = w.categories[catIdx];
        var catTh = (typeof FIVE_S_THEMES !== 'undefined' && FIVE_S_THEMES[cat.Category_ID]) || { folder: '#2563EB', grad: 'linear-gradient(135deg,#1D4ED8,#2563EB)', softBg: '#EFF6FF', border: '#BFDBFE', icon: UI_ICONS.clipboard };
        var qs = w.questions.filter(function (q) { return q.Category_ID === cat.Category_ID; })
          .sort(function (a, b) { return Number(a.Sort_Order) - Number(b.Sort_Order); });
        var rule = w.docRules.filter(function (r) { return r.Category_ID === cat.Category_ID; })[0] || {
          Is_Required: false, Min_Photos: 0, Max_Photos: 5, Allowed_Formats: 'jpg,jpeg,png,webp', Max_File_Size_MB: 5, Caption_Required: false, Is_Active: true
        };
        var evs = w.evidence.filter(function (e) { return e.Category_ID === cat.Category_ID; });

        var answeredCount = qs.filter(function (q) {
          var a = w.answers[q.Question_ID];
          return a && a.Score >= 1 && a.Score <= 4;
        }).length;

        var subTabs = '<div class="builder-cat-tabs" style="margin:-16px -16px 14px -16px;">' +
          '<button type="button" class="builder-cat-pill ' + (w.subStep === 'questions' ? 'active' : '') + '" style="' + (w.subStep === 'questions' ? 'background:' + catTh.grad + ';' : '') + 'flex:1;justify-content:center;" onclick="APP.wizard.subStep=\'questions\';renderWizard()">' +
          'A. Pertanyaan (' + answeredCount + '/' + qs.length + ')</button>' +
          '<button type="button" class="builder-cat-pill ' + (w.subStep === 'docs' ? 'active' : '') + '" style="' + (w.subStep === 'docs' ? 'background:' + catTh.grad + ';' : '') + 'flex:1;justify-content:center;" onclick="switchToCategoryDocs(' + catIdx + ')">' +
          'B. Foto (' + evs.length + '/' + rule.Max_Photos + ')</button>' +
          '</div>';

        if (w.subStep === 'questions') {
          var qHtml = qs.map(function (q, idx) {
            var ans = w.answers[q.Question_ID] || {};
            var sc = Number(ans.Score || 0);
            var opts = [
              [1, 'Sangat Kurang'],
              [2, 'Kurang'],
              [3, 'Baik'],
              [4, 'Sangat Baik']
            ];
            return '<div class="question-card ' + (sc >= 1 ? 'answered' : 'unanswered') + '" style="border-radius:14px;' + (sc >= 1 ? 'border-left-color:' + catTh.folder + ';' : '') + '">' +
              '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">' +
              '<div style="font-weight:700;color:#0F172A;font-size:13.5px;line-height:1.4;">' + (idx + 1) + '. ' + esc(q.Question_Text) + '</div>' +
              '<span class="badge ' + (sc >= 1 ? 'badge-green' : 'badge-amber') + '" style="flex-shrink:0;">' + (sc >= 1 ? 'Nilai ' + sc : 'Wajib') + '</span>' +
              '</div>' +
              (q.Standard_Description ? '<div style="font-size:12px;color:#475569;margin-top:6px;background:' + catTh.softBg + ';border-left:3px solid ' + catTh.folder + ';padding:5px 9px;border-radius:0 6px 6px 0;">Standar: ' + esc(q.Standard_Description) + '</div>' : '') +
              '<div class="rating-grid">' +
              opts.map(function (o) {
                var sel = sc === o[0] ? ' selected-' + o[0] : '';
                return '<div class="rating-option' + sel + '" onclick="setQuestionScore(\'' + esc(q.Question_ID) + '\',' + o[0] + ')">' +
                  '<span class="score-num">' + o[0] + '</span><span class="score-lbl">' + o[1] + '</span></div>';
              }).join('') +
              '</div>' +
              '</div>';
          }).join('');

          return '<div class="forms-table-card"><div class="fancy-card-header" style="background:' + catTh.grad + ';"><div class="fancy-card-title">' + catTh.icon + '<span>Tahap ' + (catIdx + 2) + ': ' + esc(cat.Category_Name) + ' (' + esc(cat.Indonesian_Name) + ')</span></div><span class="badge" style="background:rgba(255,255,255,0.22);color:#fff;">' + answeredCount + '/' + qs.length + ' Terjawab</span></div>' +
            '<div class="card-body">' + subTabs + qHtml +
            '<div class="wizard-nav-actions">' +
            '<button type="button" class="pill-btn pill-btn-blue btn" style="padding:10px 16px;" onclick="wizardGoToStep(' + catIdx + ')">← Sebelumnya</button>' +
            '<button type="button" class="btn" style="background:' + catTh.grad + ';color:#fff;border-radius:10px;padding:10px 16px;font-weight:700;" onclick="switchToCategoryDocs(' + catIdx + ')">Lanjut ke Foto ' + esc(cat.Category_Name) + ' →</button>' +
            '</div></div></div>';
        }

        // Sub-step B: Dokumentasi Foto Kategori
        var reqBadge = rule.Is_Required
          ? '<span class="badge" style="background:#FEE2E2;color:#B91C1C;">Wajib Min ' + rule.Min_Photos + ' Foto</span>'
          : '<span class="badge" style="background:rgba(255,255,255,0.22);color:#fff;">Opsional</span>';
        var canUploadMore = evs.length < Number(rule.Max_Photos || 5);
        var acceptStr = String(rule.Allowed_Formats || 'jpg,jpeg,png,webp').split(',').map(function (f) { return '.' + f.trim(); }).join(',');

        var photoCards = evs.map(function (ev) {
          var src = w.evidenceImages[ev.Evidence_ID] || ev.Data_URI || '';
          return '<div class="photo-card">' +
            '<div class="photo-thumb-wrap" onclick="openEvidenceLightboxById(\'wizard\',\'' + esc(ev.Evidence_ID) + '\',\'' + esc(ev.Caption || ev.File_Name) + '\',\'' + esc(ev.Category_Name + ' • ' + fmtDateTime(ev.Uploaded_At)) + '\')">' +
            (src ? '<img src="' + esc(src) + '" alt="Foto">' : '<span style="font-size:12px;color:var(--gray-400);">Memuat...</span>') +
            '</div>' +
            '<div class="photo-card-body">' +
            '<input type="text" class="form-control" style="padding:6px 8px;font-size:12px;" value="' + esc(ev.Caption || '') + '" ' +
            'placeholder="' + (rule.Caption_Required ? 'Caption wajib diisi*' : 'Keterangan foto (opsional)') + '" ' +
            'onchange="updatePhotoCaptionNow(\'' + esc(ev.Evidence_ID) + '\', this.value)">' +
            '<div style="display:flex;justify-content:space-between;align-items:center;font-size:11px;color:var(--gray-500);">' +
            '<span>' + fmtNum((ev.File_Size_Bytes || 0) / 1024, 0) + ' KB</span>' +
            '<button type="button" class="pill-btn pill-btn-rose" style="padding:4px 8px;font-size:11px;" onclick="deletePhotoNow(\'' + esc(ev.Evidence_ID) + '\')">Hapus</button>' +
            '</div>' +
            '</div>' +
            '</div>';
        }).join('');

        var nextLabel = catIdx < 4 ? ('Lanjut ' + w.categories[catIdx + 1].Category_Name + ' →') : 'Review Penilaian →';

        return '<div class="forms-table-card"><div class="fancy-card-header" style="background:' + catTh.grad + ';"><div class="fancy-card-title">' + UI_ICONS.camera + '<span>Dokumentasi ' + esc(cat.Category_Name) + ' (' + esc(cat.Indonesian_Name) + ')</span></div>' +
          reqBadge + '</div>' +
          '<div class="card-body">' + subTabs +
          '<div class="forms-info-strip" style="justify-content:space-between;flex-wrap:wrap;background:' + catTh.softBg + ';border-color:' + catTh.border + ';color:#0F172A;">' +
          '<div style="font-size:12px;">Aturan: <b>' + (rule.Is_Required ? 'Wajib' : 'Opsional') + '</b> • Min <b>' + rule.Min_Photos + '</b> / Maks <b>' + rule.Max_Photos + '</b> foto • Maks <b>' + rule.Max_File_Size_MB + ' MB</b>' + (rule.Caption_Required ? ' • <b>Caption wajib</b>' : '') + '</div>' +
          '<div style="font-size:12px;">Terunggah: <b>' + evs.length + ' / ' + rule.Max_Photos + '</b></div>' +
          '</div>' +
          (canUploadMore ?
            '<div style="border:1.5px dashed ' + catTh.folder + ';border-radius:14px;padding:14px;background:' + catTh.softBg + ';text-align:center;">' +
            '<div class="form-group" style="max-width:420px;margin:0 auto 10px auto;">' +
            '<input type="text" id="newPhotoCaption" class="form-control" placeholder="' + (rule.Caption_Required ? 'Masukkan caption foto sebelum upload (wajib)*' : 'Keterangan / caption foto (opsional)') + '">' +
            '</div>' +
            '<div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">' +
            '<label class="btn" style="background:' + catTh.grad + ';color:#fff;border-radius:10px;padding:10px 14px;cursor:pointer;flex:1 1 150px;justify-content:center;">' + UI_ICONS.camera + ' Ambil Foto Kamera' +
            '<input type="file" accept="image/*" capture="environment" class="hidden" onchange="handleEvidenceFileSelect(event,\'' + esc(cat.Category_ID) + '\')">' +
            '</label>' +
            '<label class="pill-btn pill-btn-blue btn" style="padding:10px 14px;cursor:pointer;flex:1 1 150px;justify-content:center;background:#fff;">' + UI_ICONS.image + ' Pilih Galeri / File' +
            '<input type="file" accept="' + esc(acceptStr) + '" multiple class="hidden" onchange="handleEvidenceFileSelect(event,\'' + esc(cat.Category_ID) + '\')">' +
            '</label>' +
            '</div>' +
            '</div>'
            : '<div class="alert-banner alert-warning">Batas maksimal ' + rule.Max_Photos + ' foto untuk kategori ini telah tercapai. Hapus salah satu foto jika ingin mengganti.</div>') +
          '<div class="photo-grid">' + (photoCards || '<div style="grid-column:1/-1;text-align:center;padding:22px;color:#64748B;font-size:12.5px;">Belum ada foto dokumentasi untuk kategori ' + esc(cat.Category_Name) + '.</div>') + '</div>' +
          '<div class="wizard-nav-actions">' +
          '<button type="button" class="pill-btn pill-btn-blue btn" style="padding:10px 16px;" onclick="APP.wizard.subStep=\'questions\';renderWizard()">← Pertanyaan</button>' +
          '<button type="button" class="btn" style="background:' + catTh.grad + ';color:#fff;border-radius:10px;padding:10px 16px;font-weight:700;" onclick="advanceFromCategoryDocs(' + catIdx + ')">' + nextLabel + '</button>' +
          '</div>' +
          '</div></div>';
      }

      function setQuestionScore(qId, score) {
        if (!APP.wizard.answers[qId]) APP.wizard.answers[qId] = {};
        APP.wizard.answers[qId].Score = score;
        APP.wizard.dirty = true;
        renderWizard();
      }

      function switchToCategoryDocs(catIdx) {
        var w = APP.wizard;
        var cat = w.categories[catIdx];
        var qs = w.questions.filter(function (q) { return q.Category_ID === cat.Category_ID; });
        var missing = qs.filter(function (q) {
          var a = w.answers[q.Question_ID];
          return !a || a.Score < 1 || a.Score > 4;
        });
        if (missing.length > 0) {
          showToast('Harap isi seluruh ' + qs.length + ' pertanyaan kategori ' + cat.Category_Name + ' terlebih dahulu (' + missing.length + ' belum diisi).', 'warning');
          return;
        }
        w.subStep = 'docs';
        saveWizardDraftNow(false);
        renderWizard();
      }

      function advanceFromCategoryDocs(catIdx) {
        var w = APP.wizard;
        var cat = w.categories[catIdx];
        var rule = w.docRules.filter(function (r) { return r.Category_ID === cat.Category_ID; })[0] || {};
        var evs = w.evidence.filter(function (e) { return e.Category_ID === cat.Category_ID; });

        if (rule.Is_Active !== false && rule.Is_Required && evs.length < Number(rule.Min_Photos || 0)) {
          showToast('Dokumentasi ' + cat.Category_Name + ' wajib minimal ' + rule.Min_Photos + ' foto sebelum melanjutkan.', 'error');
          return;
        }
        if (rule.Caption_Required && evs.some(function (e) { return !String(e.Caption || '').trim(); })) {
          showToast('Semua foto di kategori ' + cat.Category_Name + ' wajib memiliki keterangan (caption).', 'error');
          return;
        }
        wizardGoToStep(catIdx + 2);
      }

      function wizardGoToStep(idx) {
        if (APP.wizard.dirty && idx !== 7 && !APP.wizard.savePromise) {
          saveWizardDraftNow(false);
        }
        APP.wizard.stepIndex = idx;
        APP.wizard.subStep = 'questions';
        renderWizard();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }

      function saveWizardDraftNow(explicit) {
        var w = APP.wizard;
        if (!w.assessment) return Promise.resolve();
        if (!explicit && w.savePromise) return w.savePromise;
        if (explicit) setLoading(true, 'Menyimpan draft penilaian...');
        var p = runGas('saveAssessmentDraft', APP.token, {
          Assessment_ID: w.assessment.Assessment_ID,
          Assessment_Date: w.assessment.Assessment_Date,
          Auditor_Notes: w.assessment.Auditor_Notes,
          answers: w.answers,
          explicitSave: !!explicit
        }).then(function (res) {
          w.savePromise = null;
          w.dirty = false;
          if (w.assessment) {
            w.assessment.Status = res.status;
            w.assessment.Total_Score = res.totalScore;
            w.assessment.Grade = res.grade;
          }
          if (explicit) {
            setLoading(false);
            showToast(res.message, 'success');
            renderWizard();
          }
          return res;
        }).catch(function (err) {
          w.savePromise = null;
          if (explicit) {
            setLoading(false);
            showToast(err.message, 'error');
          }
        });
        w.savePromise = p;
        return p;
      }

      function handleEvidenceFileSelect(event, categoryId) {
        var files = Array.prototype.slice.call(event.target.files || []);
        event.target.value = '';
        if (files.length === 0) return;

        var w = APP.wizard;
        var rule = w.docRules.filter(function (r) { return r.Category_ID === categoryId; })[0] || {
          Max_Photos: 5, Allowed_Formats: 'jpg,jpeg,png,webp', Max_File_Size_MB: 5, Caption_Required: false
        };
        var currentCount = w.evidence.filter(function (e) { return e.Category_ID === categoryId; }).length;
        var remaining = Number(rule.Max_Photos || 5) - currentCount;
        if (remaining <= 0) {
          showToast('Batas maksimal ' + rule.Max_Photos + ' foto telah tercapai.', 'error');
          return;
        }
        if (files.length > remaining) {
          showToast('Maksimal hanya dapat menambah ' + remaining + ' foto lagi pada kategori ini.', 'warning');
          files = files.slice(0, remaining);
        }

        var captionEl = document.getElementById('newPhotoCaption');
        var captionVal = captionEl ? captionEl.value.trim() : '';
        if (rule.Caption_Required && !captionVal) {
          showToast('Caption foto wajib diisi terlebih dahulu sebelum mengunggah.', 'warning');
          return;
        }

        var allowed = String(rule.Allowed_Formats || 'jpg,jpeg,png,webp').toLowerCase().split(',').map(function (s) { return s.trim(); });
        var maxBytes = Number(rule.Max_File_Size_MB || 5) * 1024 * 1024;

        var idx = 0;
        function uploadNext() {
          if (idx >= files.length) {
            setLoading(false);
            if (captionEl) captionEl.value = '';
            renderWizard();
            return;
          }
          var file = files[idx++];
          var ext = (file.name.split('.').pop() || '').toLowerCase();
          if (allowed.indexOf(ext) === -1) {
            showToast('File "' + file.name + '" ditolak: format .' + ext + ' tidak diizinkan.', 'error');
            uploadNext();
            return;
          }
          if (file.size > maxBytes) {
            showToast('File "' + file.name + '" melebihi ukuran maksimal ' + rule.Max_File_Size_MB + ' MB.', 'error');
            uploadNext();
            return;
          }

          setLoading(true, 'Mengunggah foto ' + idx + ' dari ' + files.length + '...');
          var reader = new FileReader();
          reader.onload = function (evLoad) {
            runGas('uploadEvidencePhoto', APP.token, {
              Assessment_ID: w.assessment.Assessment_ID,
              Category_ID: categoryId,
              File_Name: file.name,
              Mime_Type: file.type || 'image/jpeg',
              Base64_Data: evLoad.target.result,
              Caption: captionVal
            }).then(function (res) {
              w.evidence.push(res.evidence);
              w.evidenceImages[res.evidence.Evidence_ID] = res.evidence.Data_URI || evLoad.target.result;
              showToast('Foto "' + file.name + '" berhasil diunggah.', 'success');
              uploadNext();
            }).catch(function (err) {
              showToast(err.message, 'error');
              uploadNext();
            });
          };
          reader.readAsDataURL(file);
        }
        uploadNext();
      }

      function updatePhotoCaptionNow(evidenceId, caption) {
        runGas('updateEvidenceCaption', APP.token, evidenceId, caption)
          .then(function () {
            APP.wizard.evidence.forEach(function (e) {
              if (e.Evidence_ID === evidenceId) e.Caption = caption;
            });
            showToast('Caption foto disimpan.', 'success');
          })
          .catch(function (err) { showToast(err.message, 'error'); });
      }

      function deletePhotoNow(evidenceId) {
        openConfirmModal('Hapus Foto Dokumentasi', 'Foto akan dihapus dari penilaian dan Google Drive. Lanjutkan?', 'Ya, Hapus', 'btn-danger', function () {
          setLoading(true, 'Menghapus foto...');
          runGas('deleteEvidencePhoto', APP.token, evidenceId)
            .then(function () {
              setLoading(false);
              APP.wizard.evidence = APP.wizard.evidence.filter(function (e) { return e.Evidence_ID !== evidenceId; });
              delete APP.wizard.evidenceImages[evidenceId];
              showToast('Foto berhasil dihapus.', 'success');
              renderWizard();
            })
            .catch(function (err) { setLoading(false); showToast(err.message, 'error'); });
        });
      }

      function renderWizardStepReview(preview) {
        var w = APP.wizard;
        var a = w.assessment;
        var totalQ = w.questions.length;
        var answeredQ = preview.catResults.reduce(function (acc, c) { return acc + c.answeredQ; }, 0);

        var catBoxes = preview.catResults.map(function (c) {
          var evs = w.evidence.filter(function (e) { return e.Category_ID === c.Category_ID; });
          var rule = w.docRules.filter(function (r) { return r.Category_ID === c.Category_ID; })[0] || {};
          var docOk = !rule.Is_Required || evs.length >= Number(rule.Min_Photos || 0);
          var th = (typeof FIVE_S_THEMES !== 'undefined' && FIVE_S_THEMES[c.Category_ID]) || { folder: '#2563EB', softBg: '#EFF6FF', border: '#BFDBFE' };
          return '<div class="kpi-card" style="padding:12px;border-left:4px solid ' + th.folder + ' !important;background:' + th.softBg + ' !important;">' +
            '<div class="kpi-label" style="color:' + th.folder + ';">' + esc(c.Category_Name) + ' (' + esc(c.Indonesian_Name) + ')</div>' +
            '<div class="kpi-value" style="font-size:22px;">' + fmtNum(c.pct, 2) + '</div>' +
            '<div class="kpi-sub">Pertanyaan: ' + c.answeredQ + '/' + c.totalQ + ' • Foto: ' + evs.length + (docOk ? '' : ' <b style="color:var(--red-600);">(Kurang!)</b>') + '</div>' +
            '</div>';
        }).join('');

        var galleryHtml = w.categories.map(function (c) {
          var evs = w.evidence.filter(function (e) { return e.Category_ID === c.Category_ID; });
          return '<div style="margin-bottom:12px;">' +
            '<div style="font-weight:700;font-size:13px;margin-bottom:6px;">Dokumentasi ' + esc(c.Category_Name) + ' (' + evs.length + ' foto)</div>' +
            (evs.length === 0 ? '<div style="font-size:12px;color:var(--gray-400);">Tidak ada foto.</div>' :
              '<div style="display:flex;gap:8px;flex-wrap:wrap;">' + evs.map(function (ev) {
                var src = w.evidenceImages[ev.Evidence_ID] || '';
                return '<div style="width:92px;border:1px solid var(--gray-200);border-radius:8px;overflow:hidden;cursor:pointer;background:#fff;" onclick="openEvidenceLightboxById(\'wizard\',\'' + esc(ev.Evidence_ID) + '\',\'' + esc(ev.Caption || ev.File_Name) + '\',\'' + esc(c.Category_Name) + '\')">' +
                  '<img src="' + esc(src) + '" style="width:92px;height:68px;object-fit:cover;display:block;">' +
                  '<div style="font-size:10px;padding:3px 5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + esc(ev.Caption || ev.File_Name) + '</div></div>';
              }).join('') + '</div>') +
            '</div>';
        }).join('');

        return '<div class="forms-table-card"><div class="fancy-card-header"><div class="fancy-card-title">' + UI_ICONS.award + '<span>Tahap 7: Review Penilaian 5S</span></div></div>' +
          '<div class="card-body">' +
          '<div class="task-meta-grid" style="margin-bottom:14px;">' +
          '<div class="task-meta-item"><span>Penilai</span><b>' + esc(a.Auditor_Name) + '</b></div>' +
          '<div class="task-meta-item"><span>Area</span><b>' + esc(a.Area_Name) + (a.Location ? ' (' + esc(a.Location) + ')' : '') + '</b></div>' +
          '<div class="task-meta-item"><span>Periode &amp; Tanggal</span><b>' + esc(formatPeriodLabel(a.Period_Name)) + ' (' + esc(a.Assessment_Date) + ')</b></div>' +
          '<div class="task-meta-item"><span>Terjawab</span><b>' + answeredQ + ' / ' + totalQ + ' pertanyaan</b></div>' +
          '</div>' +
          '<div class="kpi-grid-3" style="margin-bottom:14px;">' +
          renderWaveKpiCard('blue', 'Nilai Akhir Sementara', fmtNum(preview.finalScore, 2), 'Skala 0 – 100', UI_ICONS.star, UI_ICONS.award) +
          renderWaveKpiCard('emerald', 'Prediksi Grade', esc(preview.grade), 'Berdasarkan rentang nilai', UI_ICONS.award, UI_ICONS.checkCircle) +
          renderWaveKpiCard('purple', 'Total Dokumentasi', w.evidence.length + ' Foto', 'Seluruh pilar 5S', UI_ICONS.image, UI_ICONS.camera) +
          '</div>' +
          '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:10px;margin-bottom:16px;">' + catBoxes + '</div>' +
          '<div class="form-group"><label class="form-label">Catatan Penilaian / Temuan Umum</label>' +
          '<textarea class="form-control" placeholder="Tuliskan catatan temuan, rekomendasi perbaikan, atau hal penting lainnya..." onchange="APP.wizard.assessment.Auditor_Notes=this.value;APP.wizard.dirty=true;">' + esc(a.Auditor_Notes || '') + '</textarea>' +
          '</div>' +
          '<div style="border-top:1px solid #E2E8F0;padding-top:14px;">' + galleryHtml + '</div>' +
          '<div class="wizard-nav-actions">' +
          '<button type="button" class="pill-btn pill-btn-blue btn" style="padding:10px 16px;" onclick="wizardGoToStep(5)">← Shitsuke</button>' +
          '<button type="button" class="btn btn-blue-solid" onclick="wizardGoToStep(7)">Lanjut ke Submit →</button>' +
          '</div>' +
          '</div></div>';
      }

      function renderWizardStepSubmit(preview) {
        var w = APP.wizard;
        var issues = [];
        preview.catResults.forEach(function (c) {
          if (c.answeredQ < c.totalQ) {
            issues.push('Kategori ' + c.Category_Name + ': masih ada ' + (c.totalQ - c.answeredQ) + ' pertanyaan belum dijawab.');
          }
          var rule = w.docRules.filter(function (r) { return r.Category_ID === c.Category_ID; })[0] || {};
          var evs = w.evidence.filter(function (e) { return e.Category_ID === c.Category_ID; });
          if (rule.Is_Active !== false && rule.Is_Required && evs.length < Number(rule.Min_Photos || 0)) {
            issues.push('Dokumentasi ' + c.Category_Name + ': wajib minimal ' + rule.Min_Photos + ' foto (baru ' + evs.length + ').');
          }
          if (rule.Caption_Required && evs.some(function (e) { return !String(e.Caption || '').trim(); })) {
            issues.push('Dokumentasi ' + c.Category_Name + ': terdapat foto yang belum memiliki caption.');
          }
        });

        var statusBanner = issues.length > 0
          ? '<div class="alert-banner alert-danger"><div><b>Belum Siap Submit:</b><ul style="margin:6px 0 0 18px;">' + issues.map(function (i) { return '<li>' + esc(i) + '</li>'; }).join('') + '</ul></div></div>'
          : '<div class="alert-banner alert-success"><b>Seluruh Persyaratan Terpenuhi!</b> Semua pertanyaan aktif dan dokumentasi kategori 5S sudah lengkap. Penilaian siap dikirim ke Super Admin untuk diverifikasi.</div>';

        return '<div class="forms-table-card"><div class="fancy-card-header"><div class="fancy-card-title">' + UI_ICONS.checkCircle + '<span>Tahap 8: Konfirmasi &amp; Submit Penilaian</span></div></div>' +
          '<div class="card-body">' + statusBanner +
          '<p style="font-size:13.5px;color:#334155;margin-bottom:18px;line-height:1.55;">Setelah dikirim, status penilaian akan berubah menjadi <b>Menunggu Verifikasi</b> dan skor akhir akan dihitung ulang secara resmi di server. Anda tidak dapat mengubah data kecuali Super Admin meminta revisi.</p>' +
          '<div class="wizard-nav-actions">' +
          '<button type="button" class="pill-btn pill-btn-blue btn" style="padding:10px 16px;" onclick="wizardGoToStep(6)">← Kembali ke Review</button>' +
          '<button type="button" class="btn btn-danger btn-lg" style="border-radius:10px;padding:11px 18px;" ' + (issues.length > 0 ? 'disabled' : '') + ' onclick="confirmFinalSubmitAssessment()">Submit Penilaian Sekarang</button>' +
          '</div>' +
          '</div></div>';
      }

      function showSubmitSuccessCheckmark(title, subtitle, durationMs) {
        var old = document.getElementById('submitSuccessOverlay');
        if (old && old.parentNode) old.parentNode.removeChild(old);

        var el = document.createElement('div');
        el.id = 'submitSuccessOverlay';
        el.className = 'submit-success-overlay';
        el.innerHTML =
          '<div class="submit-success-card">' +
          '<div class="submit-check-wrap">' +
          '<div class="submit-check-ring"></div>' +
          '<span class="submit-sparkle s1"></span><span class="submit-sparkle s2"></span>' +
          '<span class="submit-sparkle s3"></span><span class="submit-sparkle s4"></span>' +
          '<span class="submit-sparkle s5"></span>' +
          '<svg class="submit-check-svg" viewBox="0 0 56 56">' +
          '<circle class="submit-check-circle" cx="28" cy="28" r="24"/>' +
          '<polyline class="submit-check-mark" points="17 29 25 37 40 20"/>' +
          '</svg>' +
          '</div>' +
          '<div class="submit-success-title">' + esc(title || 'Penilaian Selesai!') + '</div>' +
          '<div class="submit-success-sub">' + esc(subtitle || 'Data berhasil diproses.') + '</div>' +
          '</div>';
        var host = document.getElementById('audit5sRoot') || document.body;
        host.appendChild(el);

        var closed = false;
        function dismissOverlay() {
          if (closed) return;
          closed = true;
          el.classList.add('closing');
          setTimeout(function () {
            if (el.parentNode) el.parentNode.removeChild(el);
          }, 240);
        }
        el.onclick = dismissOverlay;
        setTimeout(dismissOverlay, Number(durationMs || 1150));
      }

      function confirmFinalSubmitAssessment() {
        openConfirmModal('Konfirmasi Submit Penilaian 5S', 'Apakah Anda yakin seluruh nilai dan foto dokumentasi sudah benar? Penilaian akan dikirim ke Super Admin untuk verifikasi.', 'Ya, Kirim Penilaian', 'btn-danger', function () {
          var w = APP.wizard;
          if (!w.assessment || w.submitting) return;
          w.submitting = true;
          setLoading(true, 'Menghitung skor akhir dan mengirim penilaian...');
          Promise.resolve(w.savePromise).catch(function () { }).then(function () {
            return runGas('submitAssessment', APP.token, {
              Assessment_ID: w.assessment.Assessment_ID,
              Assessment_Date: w.assessment.Assessment_Date,
              Auditor_Notes: w.assessment.Auditor_Notes,
              answers: w.answers
            });
          }).then(function (res) {
            setLoading(false);
            w.submitting = false;
            APP.wizard.assessment = null;
            APP.pageData.auditorDash = null;
            APP.pageData.auditorHistory = null;
            APP.pageData.assessments = null;
            navigateTo('dashboard');
            showSubmitSuccessCheckmark('Penilaian Selesai!', 'Nilai Akhir: ' + res.totalScore + ' (' + res.grade + ')', 1350);
          }).catch(function (err) {
            setLoading(false);
            w.submitting = false;
            showToast(err.message, 'error');
          });
        });
      }

      /* ============================================================================
       * SUPER ADMIN: FORM & DYNAMIC QUESTION MANAGEMENT
       * ============================================================================ */
      function loadFormsPage() {
        var hasCached = !!APP.pageData.forms;
        if (hasCached) {
          renderFormsPage();
          if (isPageCacheFresh('forms')) return;
        } else {
          renderPageSkeleton('table');
        }
        runGas('getForms', APP.token)
          .then(function (res) {
            APP.pageData.forms = res.forms || [];
            markPageCacheFresh('forms');
            if (APP.currentPage === 'forms') renderFormsPage();
          })
          .catch(function (err) {
            if (!hasCached) showToast(err.message, 'error');
          });
      }

      var FORMS_UI = { search: '', status: '', page: 1 };
      function gotoFormsPage(p) { FORMS_UI.page = p; renderFormsPage(); }

      function renderFormsPage() {
        var list = (APP.pageData.forms || []).filter(function (f) {
          if (FORMS_UI.status && f.Status !== FORMS_UI.status) return false;
          if (FORMS_UI.search) {
            var q = FORMS_UI.search.toLowerCase();
            if ((String(f.Form_Name || '') + ' ' + String(f.Description || '') + ' ' + String(f.Version_Label || '')).toLowerCase().indexOf(q) === -1) return false;
          }
          return true;
        });
        var pg = paginateArray(list, FORMS_UI.page, 8);

        var icEye = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
        var icPencil = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>';
        var icCopy = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
        var icPower = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M18.36 6.64a9 9 0 1 1-12.73 0"/><line x1="12" y1="2" x2="12" y2="12"/></svg>';
        var icArchive = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="21 8 21 21 3 21 3 8"/><rect x="1" y="3" width="22" height="5"/><line x1="10" y1="12" x2="14" y2="12"/></svg>';
        var icTrash = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>';
        var icChk = '<svg width="13" height="13" viewBox="0 0 24 24" fill="#16A34A"><circle cx="12" cy="12" r="10"/><polyline points="8 12 11 15 16 9" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/></svg>';
        var icDraft = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="10"/><polyline points="12 7 12 12 15 14"/></svg>';

        var rows = pg.items.map(function (f) {
          var stHtml = f.Status === 'Published'
            ? '<span class="status-pill-soft active">' + icChk + ' Published</span>'
            : (f.Status === 'Draft'
              ? '<span class="status-pill-soft draft">' + icDraft + ' Draft</span>'
              : '<span class="status-pill-soft inactive">' + esc(f.Status) + '</span>');
          var actSub = '<div style="margin-top:5px;"><span class="badge ' + (f.Is_Active ? 'badge-blue' : 'badge-gray') + '" style="font-size:10.5px;">' + (f.Is_Active ? 'Aktif Digunakan' : 'Nonaktif') + '</span></div>';

          return '<tr>' +
            '<td><div style="display:flex;align-items:flex-start;gap:12px;">' +
            '<div class="form-doc-icon">' + UI_ICONS.fileDoc + '</div>' +
            '<div style="min-width:0;">' +
            '<div style="font-weight:700;font-size:14px;color:#0F172A;">' + esc(f.Form_Name) + '</div>' +
            '<div style="font-size:12px;color:#64748B;margin-top:3px;max-width:360px;line-height:1.45;">' + esc(f.Description || 'Belum ada deskripsi form.') + '</div>' +
            '</div>' +
            '</div></td>' +
            '<td><span style="display:inline-block;padding:4px 11px;border-radius:999px;background:#EFF6FF;color:#1D4ED8;border:1px solid #BFDBFE;font-size:12px;font-weight:800;">' + esc(f.Version_Label) + '</span></td>' +
            '<td style="white-space:nowrap;">' +
            '<div style="font-weight:800;font-size:13.5px;color:#0F172A;">' + f.Active_Questions + ' aktif</div>' +
            '<div style="font-size:11.5px;color:#64748B;">dari ' + f.Total_Questions + ' total</div>' +
            '</td>' +
            '<td style="white-space:nowrap;">' + stHtml + actSub + '</td>' +
            '<td>' +
            '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;width:100%;">' +
            '<button type="button" class="pill-btn" style="background:linear-gradient(135deg,#1565C0,#1E88E5);color:#FFFFFF;border-color:#1565C0;box-shadow:0 2px 6px rgba(21,101,192,0.22);" onclick="openFormBuilder(\'' + esc(f.Form_ID) + '\')">' + UI_ICONS.clipboard.replace('viewBox', 'width="13" height="13" viewBox') + ' Kelola Pertanyaan</button>' +
            '<button type="button" class="pill-btn pill-btn-blue" onclick="openFormPreviewModal(\'' + esc(f.Form_ID) + '\')">' + icEye + ' Preview</button>' +
            '<button type="button" class="pill-btn pill-btn-blue" onclick="openFormModal(\'' + esc(f.Form_ID) + '\')">' + icPencil + ' Edit</button>' +
            '<button type="button" class="pill-btn pill-btn-blue" onclick="cloneFormNow(\'' + esc(f.Form_ID) + '\')">' + icCopy + ' Gandakan</button>' +
            (f.Status !== 'Published' ? '<button type="button" class="pill-btn pill-btn-green" onclick="publishFormNow(\'' + esc(f.Form_ID) + '\')">' + icChk + ' Publikasikan</button>' : '') +
            '<button type="button" class="pill-btn ' + (f.Is_Active ? 'pill-btn-amber' : 'pill-btn-green') + '" onclick="toggleFormActiveNow(\'' + esc(f.Form_ID) + '\')">' + icPower + ' ' + (f.Is_Active ? 'Nonaktifkan' : 'Aktifkan') + '</button>' +
            (f.Status !== 'Archived' ? '<button type="button" class="pill-btn pill-btn-rose" onclick="archiveFormNow(\'' + esc(f.Form_ID) + '\')">' + icArchive + ' Arsipkan</button>' : '') +
            '<button type="button" class="pill-btn pill-btn-rose" onclick="deleteFormNow(\'' + esc(f.Form_ID) + '\')">' + icTrash + ' Hapus</button>' +
            '</div>' +
            '</td>' +
            '</tr>';
        }).join('');

        document.getElementById('pageContent').innerHTML =
          '<div class="forms-showcase-wrap" style="padding-bottom:34px;">' +
          '<div class="blue-filter-card">' +
          '<div class="bfc-field" style="flex:1.6;">' +
          '<div class="bfc-icon">' + MENU_ICONS.forms.replace('viewBox', 'width="17" height="17" viewBox') + '</div>' +
          '<div class="bfc-input-wrap"><label class="bfc-label">Cari Form Penilaian</label>' +
          '<input type="text" class="bfc-control" value="' + esc(FORMS_UI.search) + '" placeholder="Cari nama form atau deskripsi..." oninput="FORMS_UI.search=this.value;FORMS_UI.page=1;renderFormsPage()"></div>' +
          '</div>' +
          '<div class="bfc-divider"></div>' +
          '<div class="bfc-field">' +
          '<div class="bfc-icon" style="background:#EFF6FF;color:#1D4ED8;box-shadow:none;border:1px solid #BFDBFE;">' + UI_ICONS.checkCircle.replace('viewBox', 'width="17" height="17" viewBox') + '</div>' +
          '<div class="bfc-input-wrap"><label class="bfc-label">Status Form</label>' +
          '<select class="bfc-control" onchange="FORMS_UI.status=this.value;FORMS_UI.page=1;renderFormsPage()">' +
          '<option value="">Semua Status</option>' +
          '<option value="Published" ' + (FORMS_UI.status === 'Published' ? 'selected' : '') + '>Published</option>' +
          '<option value="Draft" ' + (FORMS_UI.status === 'Draft' ? 'selected' : '') + '>Draft</option>' +
          '<option value="Archived" ' + (FORMS_UI.status === 'Archived' ? 'selected' : '') + '>Archived</option>' +
          '</select></div>' +
          '</div>' +
          '<button type="button" class="btn btn-blue-solid" onclick="openFormModal()">+ Buat Form Penilaian Baru</button>' +
          '</div>' +
          '<div class="forms-info-strip">' +
          '<svg width="18" height="18" viewBox="0 0 24 24" fill="#2563EB" style="flex-shrink:0;"><circle cx="12" cy="12" r="10"/><line x1="12" y1="11" x2="12" y2="16" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="7.5" r="1.2" fill="#fff"/></svg>' +
          '<span>Pertanyaan diambil secara dinamis dari Google Spreadsheet dengan sistem versi &amp; snapshot historis.</span>' +
          '</div>' +
          '<div class="forms-table-card"><div class="table-wrap"><table class="forms-blue-table"><thead><tr>' +
          '<th>' + UI_ICONS.fileDoc.replace('viewBox', 'width="14" height="14" style="vertical-align:-2px;margin-right:5px;" viewBox') + 'Nama &amp; Deskripsi Form</th>' +
          '<th>Versi Aktif</th>' +
          '<th>' + UI_ICONS.clipboard.replace('viewBox', 'width="14" height="14" style="vertical-align:-2px;margin-right:5px;" viewBox') + 'Pertanyaan</th>' +
          '<th>' + UI_ICONS.checkCircle.replace('viewBox', 'width="14" height="14" style="vertical-align:-2px;margin-right:5px;" viewBox') + 'Status</th>' +
          '<th>Aksi</th>' +
          '</tr></thead><tbody>' +
          (rows || '<tr><td colspan="5" style="text-align:center;padding:34px;color:#64748B;">Belum ada form penilaian sesuai filter. Klik "+ Buat Form Penilaian Baru" untuk memulai.</td></tr>') +
          '</tbody></table></div>' + renderPaginationFooter(pg, 'gotoFormsPage') + '</div>' +
          '</div>';
      }

      function openFormModal(formId) {
        var f = formId ? (APP.pageData.forms || []).filter(function (x) { return x.Form_ID === formId; })[0] : null;
        openModal(f ? 'Edit Form Penilaian' : 'Buat Form Penilaian Baru',
          '<div class="form-group"><label class="form-label">Nama Form *</label><input id="frmName" class="form-control" value="' + esc(f ? f.Form_Name : '') + '" placeholder="Contoh: Form Audit 5S Area Produksi"></div>' +
          '<div class="form-group"><label class="form-label">Deskripsi</label><textarea id="frmDesc" class="form-control" placeholder="Deskripsi cakupan penilaian...">' + esc(f ? f.Description : '') + '</textarea></div>',
          '<button class="btn btn-outline" onclick="closeModal()">Batal</button>' +
          '<button class="btn btn-primary" onclick="submitFormMeta(\'' + esc(formId || '') + '\')">Simpan Form</button>'
        );
      }

      function submitFormMeta(formId) {
        var name = document.getElementById('frmName').value.trim();
        var desc = document.getElementById('frmDesc').value.trim();
        if (!name) { showToast('Nama form wajib diisi.', 'warning'); return; }
        setLoading(true, 'Menyimpan form...');
        runGas('saveForm', APP.token, { Form_ID: formId, Form_Name: name, Description: desc })
          .then(function (res) {
            setLoading(false); closeModal();
            APP.pageData.forms = res.forms;
            showToast('Form berhasil disimpan.', 'success');
            renderFormsPage();
          })
          .catch(function (err) { setLoading(false); showToast(err.message, 'error'); });
      }

      function toggleFormActiveNow(formId) {
        setLoading(true, 'Mengubah status form...');
        runGas('toggleFormActive', APP.token, formId).then(function (res) {
          setLoading(false); APP.pageData.forms = res.forms; showToast('Status form diperbarui.', 'success'); renderFormsPage();
        }).catch(function (err) { setLoading(false); showToast(err.message, 'error'); });
      }

      function cloneFormNow(formId) {
        setLoading(true, 'Menggandakan form...');
        runGas('cloneForm', APP.token, formId).then(function (res) {
          setLoading(false); APP.pageData.forms = res.forms; showToast('Form berhasil digandakan.', 'success'); renderFormsPage();
        }).catch(function (err) { setLoading(false); showToast(err.message, 'error'); });
      }

      function publishFormNow(formId) {
        openConfirmModal('Publikasikan Form Penilaian', 'Form akan dikunci snapshotnya untuk versi aktif saat ini agar siap dipakai pada jadwal audit. Lanjutkan?', 'Ya, Publikasikan', 'btn-success', function () {
          setLoading(true, 'Mempublikasikan form...');
          runGas('publishForm', APP.token, formId, 'Dipublikasikan dari Manajemen Form').then(function (res) {
            setLoading(false); APP.pageData.forms = res.forms; showToast('Form berhasil dipublikasikan.', 'success'); renderFormsPage();
          }).catch(function (err) { setLoading(false); showToast(err.message, 'error'); });
        });
      }

      function archiveFormNow(formId) {
        openConfirmModal('Arsipkan Form', 'Form yang diarsipkan tidak dapat dipilih pada jadwal audit baru, namun data penilaian lama tetap aman.', 'Ya, Arsipkan', 'btn-danger', function () {
          setLoading(true, 'Mengarsipkan form...');
          runGas('archiveForm', APP.token, formId).then(function (res) {
            setLoading(false); APP.pageData.forms = res.forms; showToast('Form diarsipkan.', 'success'); renderFormsPage();
          }).catch(function (err) { setLoading(false); showToast(err.message, 'error'); });
        });
      }

      function deleteFormNow(formId) {
        var f = (APP.pageData.forms || []).filter(function (x) { return x.Form_ID === formId; })[0];
        var msg = 'Form "' + (f ? f.Form_Name : formId) + '" beserta seluruh versi dan pertanyaannya akan dihapus permanen dari database Spreadsheet. Tindakan ini tidak dapat dibatalkan. Lanjutkan?';
        openConfirmModal('Hapus Form Penilaian', msg, 'Ya, Hapus Permanen', 'btn-danger', function () {
          setLoading(true, 'Menghapus form dari database...');
          runGas('deleteForm', APP.token, formId).then(function (res) {
            setLoading(false);
            APP.pageData.forms = res.forms || [];
            showToast('Form penilaian berhasil dihapus dari database.', 'success');
            renderFormsPage();
          }).catch(function (err) { setLoading(false); showToast(err.message, 'error'); });
        });
      }

      function openFormPreviewModal(formId) {
        setLoading(true, 'Memuat preview form...');
        runGas('getFormDetail', APP.token, formId, null).then(function (res) {
          setLoading(false);
          var html = '<div style="margin-bottom:14px;"><b>' + esc(res.form.Form_Name) + '</b> <span class="badge badge-navy">' + esc(res.currentVersion ? res.currentVersion.Version_Label : 'v1.0') + '</span></div>';
          res.categories.forEach(function (c) {
            var qs = res.questions.filter(function (q) { return q.Category_ID === c.Category_ID && q.Is_Active; });
            html += '<div style="margin-bottom:14px;border:1px solid var(--gray-200);border-radius:8px;overflow:hidden;">' +
              '<div style="background:var(--navy-900);color:#fff;padding:8px 12px;font-weight:700;font-size:13px;">' + esc(c.Category_Name) + ' (' + esc(c.Indonesian_Name) + ') — ' + qs.length + ' Pertanyaan Aktif</div>' +
              '<div style="padding:10px 14px;">' +
              (qs.length === 0 ? '<div style="color:var(--gray-400);font-size:12px;">Belum ada pertanyaan aktif.</div>' :
                qs.map(function (q, idx) {
                  return '<div style="padding:7px 0;border-bottom:1px solid var(--gray-100);">' +
                    '<div><b>' + (idx + 1) + '.</b> ' + esc(q.Question_Text) + '</div>' +
                    (q.Standard_Description ? '<div style="font-size:11.5px;color:var(--gray-500);">Standar: ' + esc(q.Standard_Description) + '</div>' : '') +
                    '<div style="font-size:11px;color:var(--gray-500);margin-top:3px;">Pilihan Nilai: [1: Sangat Kurang] [2: Kurang] [3: Baik] [4: Sangat Baik]</div>' +
                    '</div>';
                }).join('')) +
              '</div></div>';
          });
          openModal('Preview Instrumen Audit 5S', html, '<button class="btn btn-primary" onclick="closeModal()">Tutup Preview</button>', 'modal-lg');
        }).catch(function (err) { setLoading(false); showToast(err.message, 'error'); });
      }

      var FIVE_S_THEMES = {
        'CAT-SEIRI': { folder: '#2563EB', grad: 'linear-gradient(135deg,#1D4ED8,#2563EB)', softBg: '#EFF6FF', border: '#BFDBFE', card: 'dc-blue', icon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="8" rx="2"/><rect x="3" y="13" width="8" height="8" rx="2"/><rect x="13" y="13" width="8" height="8" rx="2"/></svg>' },
        'CAT-SEITON': { folder: '#16A34A', grad: 'linear-gradient(135deg,#15803D,#16A34A)', softBg: '#F0FDF4', border: '#BBF7D0', card: 'dc-green', icon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="3" y="4" width="18" height="16" rx="2"/><line x1="3" y1="10" x2="21" y2="10"/><line x1="3" y1="15" x2="21" y2="15"/><line x1="9" y1="4" x2="9" y2="20"/></svg>' },
        'CAT-SEISO': { folder: '#F97316', grad: 'linear-gradient(135deg,#EA580C,#F97316)', softBg: '#FFF7ED', border: '#FED7AA', card: 'dc-orange', icon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M19 3l2 2-9.5 9.5-2-2L19 3z"/><path d="M9.5 12.5L4 18l3 3 5.5-5.5"/></svg>' },
        'CAT-SEIKETSU': { folder: '#7C3AED', grad: 'linear-gradient(135deg,#6D28D9,#7C3AED)', softBg: '#F5F3FF', border: '#DDD6FE', card: 'dc-purple', icon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2L4 5v6.09c0 5.05 3.41 9.76 8 10.91 4.59-1.15 8-5.86 8-10.91V5l-8-3zm-1 14l-4-4 1.41-1.41L11 13.17l4.59-4.58L17 10l-6 6z"/></svg>' },
        'CAT-SHITSUKE': { folder: '#0D9488', grad: 'linear-gradient(135deg,#0F766E,#0D9488)', softBg: '#F0FDFA', border: '#99F6E4', card: 'dc-teal', icon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>' }
      };

      var BUILDER_STATE = { detail: null, activeCatId: 'CAT-SEIRI' };
      function openFormBuilder(formId, versionId) {
        setLoading(true, 'Membuka editor pertanyaan...');
        runGas('getFormDetail', APP.token, formId, versionId || null)
          .then(function (res) {
            setLoading(false);
            BUILDER_STATE.detail = res;
            renderFormBuilder();
          })
          .catch(function (err) { setLoading(false); showToast(err.message, 'error'); });
      }

      function renderFormBuilder() {
        var d = BUILDER_STATE.detail;
        var f = d.form;
        var ver = d.currentVersion;
        var cats = d.categories;
        var activeCat = cats.filter(function (c) { return c.Category_ID === BUILDER_STATE.activeCatId; })[0] || cats[0];
        var activeTheme = FIVE_S_THEMES[activeCat.Category_ID] || FIVE_S_THEMES['CAT-SEIRI'];

        var icPencil = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>';
        var icTrash = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>';
        var icPower = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M18.36 6.64a9 9 0 1 1-12.73 0"/><line x1="12" y1="2" x2="12" y2="12"/></svg>';
        var icChk = '<svg width="13" height="13" viewBox="0 0 24 24" fill="#16A34A"><circle cx="12" cy="12" r="10"/><polyline points="8 12 11 15 16 9" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/></svg>';

        var catTabs = '<div class="builder-cat-tabs">' + cats.map(function (c) {
          var th = FIVE_S_THEMES[c.Category_ID] || FIVE_S_THEMES['CAT-SEIRI'];
          var cnt = d.questions.filter(function (q) { return q.Category_ID === c.Category_ID && q.Is_Active; }).length;
          var isAct = c.Category_ID === activeCat.Category_ID;
          var btnStyle = isAct
            ? 'background:' + th.grad + ';'
            : 'border-color:' + th.border + ';background:#FFFFFF;color:#1E293B;';
          var cntStyle = isAct
            ? 'background:rgba(255,255,255,0.24);color:#FFFFFF;'
            : 'background:' + th.softBg + ';color:' + th.folder + ';border:1px solid ' + th.border + ';';
          var icCol = isAct ? '#FFFFFF' : th.folder;
          return '<button type="button" class="builder-cat-pill ' + (isAct ? 'active' : '') + '" style="' + btnStyle + '" onclick="BUILDER_STATE.activeCatId=\'' + esc(c.Category_ID) + '\';renderFormBuilder()">' +
            '<span style="color:' + icCol + ';display:inline-flex;align-items:center;">' + th.icon + '</span>' +
            '<span>' + esc(c.Category_Name) + ' (' + esc(c.Indonesian_Name) + ')</span>' +
            '<span class="builder-cat-count" style="' + cntStyle + '">' + cnt + '</span>' +
            '</button>';
        }).join('') + '</div>';

        var catQs = d.questions.filter(function (q) { return q.Category_ID === activeCat.Category_ID; })
          .sort(function (a, b) { return a.Sort_Order - b.Sort_Order; });

        var qRows = catQs.map(function (q, idx) {
          return '<tr>' +
            '<td style="width:72px;text-align:center;">' +
            '<span style="display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:9px;background:' + activeTheme.softBg + ';color:' + activeTheme.folder + ';border:1px solid ' + activeTheme.border + ';font-weight:800;font-size:13px;">' + (idx + 1) + '</span>' +
            '</td>' +
            '<td>' +
            '<div style="font-weight:700;color:#0F172A;font-size:13.5px;">' + esc(q.Question_Text) + '</div>' +
            (q.Standard_Description ? '<div style="font-size:12px;color:#475569;margin-top:4px;background:#F8FBFF;border-left:3px solid ' + activeTheme.folder + ';padding:4px 9px;border-radius:0 6px 6px 0;"><b>Standar:</b> ' + esc(q.Standard_Description) + '</div>' : '') +
            (q.Used_In_Assessment ? '<div style="margin-top:5px;"><span class="badge badge-blue" style="font-size:10.5px;">Terlindungi Soft Delete &amp; Versioning</span></div>' : '') +
            '</td>' +
            '<td style="white-space:nowrap;">' +
            (q.Is_Active
              ? '<span class="status-pill-soft active">' + icChk + ' Aktif</span>'
              : '<span class="status-pill-soft inactive">Nonaktif</span>') +
            '</td>' +
            '<td style="white-space:nowrap;">' +
            '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">' +
            '<button type="button" class="pill-btn pill-btn-blue" style="padding:5px 9px;" ' + (idx === 0 ? 'disabled' : '') + ' title="Naikkan Urutan" onclick="reorderQuestionNow(\'' + esc(q.Question_ID) + '\',\'up\')">↑</button>' +
            '<button type="button" class="pill-btn pill-btn-blue" style="padding:5px 9px;" ' + (idx === catQs.length - 1 ? 'disabled' : '') + ' title="Turunkan Urutan" onclick="reorderQuestionNow(\'' + esc(q.Question_ID) + '\',\'down\')">↓</button>' +
            '<button type="button" class="pill-btn pill-btn-blue" onclick="openQuestionModal(\'' + esc(q.Question_ID) + '\')">' + icPencil + ' Edit</button>' +
            '<button type="button" class="pill-btn ' + (q.Is_Active ? 'pill-btn-amber' : 'pill-btn-green') + '" onclick="toggleQuestionActiveNow(\'' + esc(q.Question_ID) + '\')">' + icPower + ' ' + (q.Is_Active ? 'Nonaktifkan' : 'Aktifkan') + '</button>' +
            '<button type="button" class="pill-btn pill-btn-rose" onclick="deleteQuestionNow(\'' + esc(q.Question_ID) + '\')">' + icTrash + ' Hapus</button>' +
            '</div>' +
            '</td>' +
            '</tr>';
        }).join('');

        var verOptions = (d.versions || []).map(function (v) {
          return '<option value="' + esc(v.Version_ID) + '" ' + (ver && v.Version_ID === ver.Version_ID ? 'selected' : '') + '>' + esc(v.Version_Label) + ' (' + esc(v.Status) + ')</option>';
        }).join('');

        var totalActiveAll = d.questions.filter(function (q) { return q.Is_Active; }).length;
        var formStBadge = f.Status === 'Published'
          ? '<span class="status-pill-soft active">' + icChk + ' Published</span>'
          : '<span class="status-pill-soft draft">Draft</span>';

        var emptyHtml = '<tr><td colspan="4" style="padding:36px 20px;text-align:center;">' +
          '<div style="display:inline-flex;flex-direction:column;align-items:center;gap:10px;max-width:440px;">' +
          '<div style="width:54px;height:54px;border-radius:16px;background:' + activeTheme.grad + ';color:#FFFFFF;display:flex;align-items:center;justify-content:center;box-shadow:0 8px 18px rgba(15,55,130,0.18);">' +
          activeTheme.icon.replace('width="18" height="18"', 'width="26" height="26"') +
          '</div>' +
          '<div style="font-weight:800;font-size:15px;color:#0F172A;">Belum ada pertanyaan pada kategori ' + esc(activeCat.Category_Name) + ' (' + esc(activeCat.Indonesian_Name) + ')</div>' +
          '<div style="font-size:12.5px;color:#64748B;">Tambahkan poin pemeriksaan untuk pilar <b>' + esc(activeCat.Category_Name) + '</b> agar siap digunakan oleh penilai saat audit 5S.</div>' +
          '<button type="button" class="btn" style="background:' + activeTheme.grad + ';color:#FFFFFF;border-radius:10px;padding:9px 18px;font-weight:700;margin-top:4px;box-shadow:0 6px 14px rgba(15,55,130,0.2);" onclick="openQuestionModal()">+ Tambah Pertanyaan ' + esc(activeCat.Category_Name) + '</button>' +
          '</div>' +
          '</td></tr>';

        document.getElementById('pageContent').innerHTML =
          '<div class="forms-showcase-wrap" style="padding-bottom:34px;">' +
          '<div class="blue-filter-card" style="justify-content:space-between;">' +
          '<div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;flex:1;min-width:260px;">' +
          '<button type="button" class="pill-btn pill-btn-blue" onclick="loadFormsPage()">← Kembali</button>' +
          '<div class="form-doc-icon">' + UI_ICONS.fileDoc + '</div>' +
          '<div style="min-width:0;">' +
          '<div style="font-weight:800;font-size:15.5px;color:#0B214E;">' + esc(f.Form_Name) + '</div>' +
          '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:4px;">' +
          '<select class="chart-filter-select" style="flex:0 0 auto;min-width:130px;padding:4px 10px;" onchange="openFormBuilder(\'' + esc(f.Form_ID) + '\', this.value)">' + verOptions + '</select>' +
          formStBadge +
          '</div>' +
          '</div>' +
          '</div>' +
          '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">' +
          '<button type="button" class="btn" style="background:' + activeTheme.grad + ';color:#FFFFFF;border-radius:10px;padding:10px 16px;font-weight:700;box-shadow:0 4px 12px rgba(15,55,130,0.2);" onclick="openQuestionModal()">+ Tambah Pertanyaan ' + esc(activeCat.Category_Name) + '</button>' +
          (f.Status !== 'Published' ? '<button type="button" class="btn" style="background:linear-gradient(135deg,#059669,#16A34A);color:#FFFFFF;border-radius:10px;padding:10px 16px;font-weight:700;box-shadow:0 4px 12px rgba(22,163,74,0.25);" onclick="publishFormFromBuilder()">' + UI_ICONS.checkCircle.replace('viewBox', 'width="15" height="15" viewBox') + ' Publikasikan Form</button>' : '') +
          '</div>' +
          '</div>' +
          '<div class="forms-info-strip">' +
          '<span style="color:' + activeTheme.folder + ';display:inline-flex;align-items:center;">' + activeTheme.icon + '</span>' +
          '<span>Kategori aktif: <b>' + esc(activeCat.Category_Name) + ' (' + esc(activeCat.Indonesian_Name) + ')</b> • Total <b>' + totalActiveAll + '</b> pertanyaan aktif di seluruh 5 pilar 5S.</span>' +
          '</div>' +
          '<div class="forms-table-card">' +
          catTabs +
          '<div class="table-wrap"><table class="forms-blue-table"><thead><tr>' +
          '<th style="width:80px;text-align:center;">Urutan</th>' +
          '<th>' + UI_ICONS.clipboard.replace('viewBox', 'width="14" height="14" style="vertical-align:-2px;margin-right:5px;" viewBox') + 'Teks Pertanyaan &amp; Standar Pemeriksaan</th>' +
          '<th>Status</th>' +
          '<th>Aksi</th>' +
          '</tr></thead><tbody>' +
          (qRows || emptyHtml) +
          '</tbody></table></div>' +
          '<div class="table-footer" style="background:#FFFFFF;">' +
          '<div style="color:#475569;font-size:12.5px;">Menampilkan <b>' + catQs.length + '</b> pertanyaan pada kategori <b>' + esc(activeCat.Category_Name) + '</b></div>' +
          '<div style="font-size:12px;color:#64748B;font-weight:600;">Total Aktif Form: ' + totalActiveAll + ' pertanyaan</div>' +
          '</div>' +
          '</div>' +
          '</div>';
      }

      function openQuestionModal(qId) {
        var d = BUILDER_STATE.detail;
        var q = qId ? d.questions.filter(function (x) { return x.Question_ID === qId; })[0] : null;
        var catId = q ? q.Category_ID : BUILDER_STATE.activeCatId;

        openModal(q ? 'Edit Pertanyaan 5S' : 'Tambah Pertanyaan 5S',
          '<div class="form-group"><label class="form-label">Kategori 5S</label><select id="qCatId" class="form-control">' +
          d.categories.map(function (c) { return '<option value="' + esc(c.Category_ID) + '" ' + (c.Category_ID === catId ? 'selected' : '') + '>' + esc(c.Category_Name) + ' (' + esc(c.Indonesian_Name) + ')</option>'; }).join('') +
          '</select></div>' +
          '<div class="form-group"><label class="form-label">Teks Pertanyaan *</label><textarea id="qText" class="form-control" placeholder="Masukkan poin pemeriksaan audit 5S...">' + esc(q ? q.Question_Text : '') + '</textarea></div>' +
          '<div class="form-group"><label class="form-label">Deskripsi / Standar Pemeriksaan</label><textarea id="qStd" class="form-control" placeholder="Penjelasan standar kondisi ideal untuk memudahkan penilai...">' + esc(q ? q.Standard_Description : '') + '</textarea></div>' +
          '<div class="form-group"><label class="form-label">Status Pertanyaan</label><select id="qActive" class="form-control">' +
          '<option value="true" ' + (!q || q.Is_Active ? 'selected' : '') + '>Aktif</option>' +
          '<option value="false" ' + (q && !q.Is_Active ? 'selected' : '') + '>Nonaktif</option>' +
          '</select></div>',
          '<button class="btn btn-outline" onclick="closeModal()">Batal</button>' +
          '<button class="btn btn-primary" onclick="submitQuestionModal(\'' + esc(qId || '') + '\')">Simpan Pertanyaan</button>'
        );
      }

      function submitQuestionModal(qId) {
        var text = document.getElementById('qText').value.trim();
        if (!text) { showToast('Teks pertanyaan wajib diisi.', 'warning'); return; }
        var selectedCat = document.getElementById('qCatId').value;
        setLoading(true, 'Menyimpan pertanyaan...');
        runGas('saveQuestion', APP.token, {
          Form_ID: BUILDER_STATE.detail.form.Form_ID,
          Question_ID: qId,
          Category_ID: selectedCat,
          Question_Text: text,
          Standard_Description: document.getElementById('qStd').value.trim(),
          Is_Active: document.getElementById('qActive').value === 'true'
        }).then(function (res) {
          setLoading(false); closeModal();
          BUILDER_STATE.detail = res;
          BUILDER_STATE.activeCatId = selectedCat;
          showToast('Pertanyaan disimpan.' + (res.forkedVersion ? ' Versi baru ' + res.forkedVersion + ' dibuat otomatis.' : ''), 'success');
          renderFormBuilder();
        }).catch(function (err) { setLoading(false); showToast(err.message, 'error'); });
      }

      function toggleQuestionActiveNow(qId) {
        setLoading(true, 'Mengubah status pertanyaan...');
        runGas('toggleQuestionActive', APP.token, BUILDER_STATE.detail.form.Form_ID, qId).then(function (res) {
          setLoading(false); BUILDER_STATE.detail = res; showToast('Status pertanyaan diperbarui.', 'success'); renderFormBuilder();
        }).catch(function (err) { setLoading(false); showToast(err.message, 'error'); });
      }

      function deleteQuestionNow(qId) {
        openConfirmModal('Hapus Pertanyaan', 'Pertanyaan akan dihapus menggunakan soft delete agar penilaian historis tetap terjaga. Lanjutkan?', 'Ya, Hapus', 'btn-danger', function () {
          setLoading(true, 'Menghapus pertanyaan...');
          runGas('deleteQuestionSoft', APP.token, BUILDER_STATE.detail.form.Form_ID, qId).then(function (res) {
            setLoading(false); BUILDER_STATE.detail = res; showToast('Pertanyaan berhasil dihapus.', 'success'); renderFormBuilder();
          }).catch(function (err) { setLoading(false); showToast(err.message, 'error'); });
        });
      }

      function reorderQuestionNow(qId, dir) {
        setLoading(true, 'Mengatur urutan...');
        runGas('reorderQuestion', APP.token, BUILDER_STATE.detail.form.Form_ID, qId, dir).then(function (res) {
          setLoading(false); BUILDER_STATE.detail = res; renderFormBuilder();
        }).catch(function (err) { setLoading(false); showToast(err.message, 'error'); });
      }

      function publishFormFromBuilder() {
        setLoading(true, 'Mempublikasikan form...');
        runGas('publishForm', APP.token, BUILDER_STATE.detail.form.Form_ID, 'Dipublikasikan setelah pembaruan pertanyaan')
          .then(function () {
            setLoading(false);
            showToast('Form berhasil dipublikasikan!', 'success');
            openFormBuilder(BUILDER_STATE.detail.form.Form_ID);
          })
          .catch(function (err) { setLoading(false); showToast(err.message, 'error'); });
      }

      /* ============================================================================
       * SUPER ADMIN: PENGATURAN DOKUMENTASI 5S
       * ============================================================================ */
      function loadDocSettingsPage() {
        var hasCached = !!APP.pageData.docRules;
        if (hasCached) {
          renderDocSettingsPage();
          if (isPageCacheFresh('docRules')) return;
        } else {
          renderPageSkeleton('table');
        }
        runGas('getDocumentationSettings', APP.token)
          .then(function (res) {
            APP.pageData.docRules = res.rules || [];
            markPageCacheFresh('docRules');
            if (APP.currentPage === 'doc-settings') renderDocSettingsPage();
          })
          .catch(function (err) {
            if (!hasCached) showToast(err.message, 'error');
          });
      }

      function renderDocSettingsPage() {
        var rules = APP.pageData.docRules || [];
        var catStyles = FIVE_S_THEMES;

        var rows = rules.map(function (r, idx) {
          var st = catStyles[r.Category_ID] || catStyles['CAT-SEIRI'];
          return '<tr>' +
            '<td><div style="display:flex;align-items:center;gap:10px;">' +
            '<svg width="24" height="24" viewBox="0 0 24 24" fill="' + st.folder + '" style="flex-shrink:0;"><path d="M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2z"/></svg>' +
            '<div><b style="color:#0F172A;">' + esc(r.Category_Name) + '</b><div style="font-size:11.5px;color:#64748B;">' + esc(r.Indonesian_Name) + '</div></div>' +
            '</div></td>' +
            '<td><select class="form-control" style="border-radius:8px;padding:7px 10px;" onchange="APP.pageData.docRules[' + idx + '].Is_Required=(this.value===\'true\');if(!APP.pageData.docRules[' + idx + '].Is_Required)APP.pageData.docRules[' + idx + '].Min_Photos=0;renderDocSettingsPage()">' +
            '<option value="true" ' + (r.Is_Required ? 'selected' : '') + '>Wajib</option>' +
            '<option value="false" ' + (!r.Is_Required ? 'selected' : '') + '>Opsional</option>' +
            '</select></td>' +
            '<td><input type="number" min="0" max="20" class="form-control" style="width:76px;border-radius:8px;padding:7px 10px;" value="' + r.Min_Photos + '" ' + (!r.Is_Required ? 'disabled' : '') + ' onchange="APP.pageData.docRules[' + idx + '].Min_Photos=Number(this.value);renderDocSettingsPage()"></td>' +
            '<td><input type="number" min="1" max="30" class="form-control" style="width:76px;border-radius:8px;padding:7px 10px;" value="' + r.Max_Photos + '" onchange="APP.pageData.docRules[' + idx + '].Max_Photos=Number(this.value);renderDocSettingsPage()"></td>' +
            '<td><input type="text" class="form-control" style="min-width:155px;border-radius:8px;padding:7px 10px;" value="' + esc(r.Allowed_Formats) + '" onchange="APP.pageData.docRules[' + idx + '].Allowed_Formats=this.value"></td>' +
            '<td><input type="number" step="0.5" min="0.5" max="25" class="form-control" style="width:76px;border-radius:8px;padding:7px 10px;" value="' + r.Max_File_Size_MB + '" onchange="APP.pageData.docRules[' + idx + '].Max_File_Size_MB=Number(this.value)"></td>' +
            '<td><select class="form-control" style="border-radius:8px;padding:7px 10px;" onchange="APP.pageData.docRules[' + idx + '].Caption_Required=(this.value===\'true\')">' +
            '<option value="false" ' + (!r.Caption_Required ? 'selected' : '') + '>Opsional</option>' +
            '<option value="true" ' + (r.Caption_Required ? 'selected' : '') + '>Wajib</option>' +
            '</select></td>' +
            '<td><select class="form-control" style="border-radius:8px;padding:7px 10px;" onchange="APP.pageData.docRules[' + idx + '].Is_Active=(this.value===\'true\')">' +
            '<option value="true" ' + (r.Is_Active ? 'selected' : '') + '>Aktif</option>' +
            '<option value="false" ' + (!r.Is_Active ? 'selected' : '') + '>Nonaktif</option>' +
            '</select></td>' +
            '</tr>';
        }).join('');

        var previewCards = rules.map(function (r) {
          var st = catStyles[r.Category_ID] || catStyles['CAT-SEIRI'];
          return '<div class="doc-preview-card ' + st.card + '">' +
            '<div class="doc-preview-icon">' + st.icon + '</div>' +
            '<div style="min-width:0;">' +
            '<div style="font-weight:700;font-size:13.5px;color:#0F172A;">' + esc(r.Category_Name) + ' (' + esc(r.Indonesian_Name) + ')</div>' +
            '<div style="font-weight:700;font-size:12.5px;color:' + (r.Is_Required ? '#DC2626' : '#1E293B') + ';margin-top:2px;">' + (r.Is_Required ? 'Wajib (' + r.Min_Photos + ' - ' + r.Max_Photos + ' Foto)' : 'Opsional (Maks ' + r.Max_Photos + ')') + '</div>' +
            '<div style="font-size:11px;color:#64748B;margin-top:3px;line-height:1.35;">Format: ' + esc(String(r.Allowed_Formats).toUpperCase()) + ' • Maks ' + r.Max_File_Size_MB + ' MB • Caption: ' + (r.Caption_Required ? 'Wajib' : 'Opsional') + '</div>' +
            '</div>' +
            '</div>';
        }).join('');

        var thIconGrid = '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" style="vertical-align:-2px;margin-right:4px;"><rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="8" rx="1.5"/><rect x="3" y="13" width="8" height="8" rx="1.5"/><rect x="13" y="13" width="8" height="8" rx="1.5"/></svg>';
        var thIconCam = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" style="vertical-align:-2px;margin-right:4px;"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>';

        document.getElementById('pageContent').innerHTML =
          '<div class="forms-showcase-wrap" style="padding-bottom:34px;">' +
          '<div class="forms-table-card" style="margin-bottom:16px;">' +
          '<div class="card-header" style="background:#FFFFFF;padding:14px 18px;">' +
          '<div class="card-title"><span style="width:30px;height:30px;border-radius:8px;background:linear-gradient(135deg,#2563EB,#1D4ED8);color:#fff;display:inline-flex;align-items:center;justify-content:center;">' + MENU_ICONS.settings.replace('viewBox', 'width="16" height="16" viewBox') + '</span><span>Aturan Dokumentasi per Kategori 5S</span></div>' +
          '<button class="btn btn-blue-solid" onclick="saveDocSettingsNow()">' +
          '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg> Simpan Pengaturan Dokumentasi</button>' +
          '</div>' +
          '<div class="table-wrap"><table class="forms-blue-table"><thead><tr>' +
          '<th>' + thIconGrid + 'Kategori</th>' +
          '<th>Kewajiban</th>' +
          '<th>' + thIconCam + 'Min Foto</th>' +
          '<th>' + thIconCam + 'Maks Foto</th>' +
          '<th>Format Diizinkan</th>' +
          '<th>Maks MB</th>' +
          '<th>Caption</th>' +
          '<th>Status</th>' +
          '</tr></thead><tbody>' + rows + '</tbody></table></div>' +
          '</div>' +
          '<div class="forms-table-card">' +
          '<div class="card-header" style="background:#FFFFFF;padding:12px 18px;">' +
          '<div class="card-title"><span style="color:#2563EB;">' + UI_ICONS.image + '</span><span>Preview Tampilan Aturan bagi Penilai</span></div>' +
          '</div>' +
          '<div class="card-body"><div class="doc-preview-grid">' + previewCards + '</div></div>' +
          '</div>' +
          '</div>';
      }

      function saveDocSettingsNow() {
        setLoading(true, 'Menyimpan pengaturan dokumentasi...');
        runGas('saveDocumentationSettings', APP.token, APP.pageData.docRules)
          .then(function (res) {
            setLoading(false);
            APP.pageData.docRules = res.rules;
            APP.docSettings = res.rules;
            showToast('Pengaturan dokumentasi 5S berhasil disimpan.', 'success');
            renderDocSettingsPage();
          })
          .catch(function (err) { setLoading(false); showToast(err.message, 'error'); });
      }

      /* ============================================================================
       * SUPER ADMIN: AREAS
       * ============================================================================ */
      var AREA_UI = { search: '', page: 1 };
      function loadAreasPage() {
        if (!APP.pageData.areas && Array.isArray(APP.areas) && APP.areas.length) {
          APP.pageData.areas = APP.areas;
        }
        var hasCached = !!APP.pageData.areas;
        if (hasCached) {
          renderAreasPage();
          if (isPageCacheFresh('areas')) return;
        } else {
          renderPageSkeleton('table');
        }
        runGas('getAreas', APP.token).then(function (res) {
          APP.pageData.areas = res.areas || [];
          APP.areas = APP.pageData.areas;
          markPageCacheFresh('areas');
          if (APP.currentPage === 'areas') renderAreasPage();
        }).catch(function (err) {
          if (!hasCached) showToast(err.message, 'error');
        });
      }

      function renderAreasPage() {
        var list = (APP.pageData.areas || []).filter(function (a) {
          if (AREA_UI.search) {
            var q = AREA_UI.search.toLowerCase();
            if ((a.Area_Name + ' ' + a.Location + ' ' + a.PIC_Area).toLowerCase().indexOf(q) === -1) return false;
          }
          return true;
        });
        var pg = paginateArray(list, AREA_UI.page, 10);
        var icSearch = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>';
        var icPencil = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>';
        var icBan = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/></svg>';
        var icChk = '<svg width="14" height="14" viewBox="0 0 24 24" fill="#16A34A"><circle cx="12" cy="12" r="10"/><polyline points="8 12 11 15 16 9" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/></svg>';

        var rows = pg.items.map(function (a) {
          var isAct = a.Status === 'Active';
          return '<tr>' +
            '<td><b style="color:#0F172A;">' + esc(a.Area_Name) + '</b></td>' +
            '<td>' + (a.Department_Name ? '<span class="code-pill-soft">' + esc(a.Department_Name) + '</span>' : '<span style="color:#94A3B8;">-</span>') + '</td>' +
            '<td style="color:#475569;">' + esc(a.Location || '-') + '</td>' +
            '<td>' + esc(a.PIC_Area || '-') + '</td>' +
            '<td><span class="status-pill-soft ' + (isAct ? 'active' : 'inactive') + '">' + (isAct ? icChk : '') + ' ' + esc(a.Status) + '</span></td>' +
            '<td style="white-space:nowrap;">' +
            '<div style="display:flex;gap:7px;">' +
            '<button class="pill-btn pill-btn-blue" onclick="openAreaModal(\'' + esc(a.Area_ID) + '\')">' + icPencil + ' Edit</button>' +
            '<button class="pill-btn ' + (isAct ? 'pill-btn-rose' : 'pill-btn-green') + '" onclick="toggleAreaStatusNow(\'' + esc(a.Area_ID) + '\')">' + icBan + ' ' + (isAct ? 'Nonaktifkan' : 'Aktifkan') + '</button>' +
            '</div>' +
            '</td>' +
            '</tr>';
        }).join('');

        document.getElementById('pageContent').innerHTML =
          '<div class="forms-showcase-wrap" style="padding-bottom:34px;">' +
          '<div class="blue-filter-card">' +
          '<div class="bfc-field" style="flex:1.6;">' +
          '<div class="bfc-icon">' + icSearch + '</div>' +
          '<div class="bfc-input-wrap"><label class="bfc-label">Cari Area</label>' +
          '<input type="text" class="bfc-control" value="' + esc(AREA_UI.search) + '" placeholder="Cari nama area, departemen, lokasi, PIC..." oninput="AREA_UI.search=this.value;AREA_UI.page=1;renderAreasPage()"></div>' +
          '</div>' +
          '<button class="btn btn-blue-solid" onclick="openAreaModal()">+ Tambah Area</button>' +
          '</div>' +
          '<div class="forms-table-card"><div class="table-wrap"><table class="forms-blue-table"><thead><tr>' +
          '<th>Nama Area</th><th>Departemen</th><th>Lokasi</th><th>PIC Area</th><th>Status</th><th>Aksi</th>' +
          '</tr></thead><tbody>' +
          (rows || '<tr><td colspan="6" style="text-align:center;padding:28px;color:#64748B;">Belum ada data area.</td></tr>') +
          '</tbody></table></div>' + renderPaginationFooter(pg, 'gotoAreaPage') + '</div>' +
          '</div>';
      }
      function gotoAreaPage(p) { AREA_UI.page = p; renderAreasPage(); }

      function openAreaModal(areaId) {
        var a = areaId ? (APP.pageData.areas || []).filter(function (x) { return x.Area_ID === areaId; })[0] : null;
        openModal(a ? 'Edit Area Kerja' : 'Tambah Area Kerja',
          '<div class="form-row">' +
          '<div class="form-group"><label class="form-label">Nama Area *</label><input id="arName" class="form-control" value="' + esc(a ? a.Area_Name : '') + '" placeholder="Contoh: TCF 1"></div>' +
          '<div class="form-group"><label class="form-label">Departemen</label><input id="arDept" class="form-control" value="' + esc(a ? (a.Department_Name || '') : '') + '" placeholder="Contoh: Production / Quality / GA-EHS"></div>' +
          '</div>' +
          '<div class="form-row">' +
          '<div class="form-group"><label class="form-label">Lokasi</label><input id="arLoc" class="form-control" value="' + esc(a ? a.Location : '') + '" placeholder="Contoh: Gedung TCF 1"></div>' +
          '<div class="form-group"><label class="form-label">PIC Area</label><input id="arPic" class="form-control" value="' + esc(a ? a.PIC_Area : '') + '" placeholder="Nama penanggung jawab area"></div>' +
          '</div>' +
          '<div class="form-group"><label class="form-label">Status</label><select id="arStatus" class="form-control">' +
          '<option value="Active" ' + (!a || a.Status === 'Active' ? 'selected' : '') + '>Active</option>' +
          '<option value="Inactive" ' + (a && a.Status === 'Inactive' ? 'selected' : '') + '>Inactive</option>' +
          '</select></div>' +
          '<div class="form-group"><label class="form-label">Deskripsi</label><textarea id="arDesc" class="form-control">' + esc(a ? a.Description : '') + '</textarea></div>',
          '<button class="btn btn-outline" onclick="closeModal()">Batal</button>' +
          '<button class="btn btn-primary" onclick="submitAreaModal(\'' + esc(areaId || '') + '\')">Simpan Area</button>'
        );
      }

      function submitAreaModal(areaId) {
        var name = document.getElementById('arName').value.trim();
        if (!name) { showToast('Nama area wajib diisi.', 'warning'); return; }
        setLoading(true, 'Menyimpan area...');
        runGas('saveArea', APP.token, {
          Area_ID: areaId,
          Area_Name: name,
          Department_Name: document.getElementById('arDept').value.trim(),
          Location: document.getElementById('arLoc').value.trim(),
          PIC_Area: document.getElementById('arPic').value.trim(),
          Description: document.getElementById('arDesc').value.trim(),
          Status: document.getElementById('arStatus').value
        }).then(function (res) {
          setLoading(false); closeModal();
          APP.pageData.areas = res.areas; APP.areas = res.areas;
          showToast('Area berhasil disimpan.', 'success'); renderAreasPage();
        }).catch(function (err) { setLoading(false); showToast(err.message, 'error'); });
      }

      function toggleAreaStatusNow(areaId) {
        setLoading(true, 'Memperbarui status area...');
        runGas('toggleAreaStatus', APP.token, areaId).then(function (res) {
          setLoading(false); APP.pageData.areas = res.areas; APP.areas = res.areas;
          showToast('Status area diperbarui.', 'success'); renderAreasPage();
        }).catch(function (err) { setLoading(false); showToast(err.message, 'error'); });
      }

      /* ============================================================================
       * SUPER ADMIN: MANAJEMEN PENILAI & PENGGUNA
       * ============================================================================ */
      var USER_UI = { search: '', role: '', page: 1 };
      function loadUsersPage() {
        if (!isPrimarySuperAdmin()) {
          showToast('Akses ditolak: menu Manajemen Penilai hanya untuk Super Admin Utama.', 'warning');
          navigateTo('dashboard');
          return;
        }
        var hasCached = !!APP.pageData.users;
        if (hasCached) {
          renderUsersPage();
          if (isPageCacheFresh('users')) return;
        } else {
          renderPageSkeleton('table');
        }
        runGas('getUsers', APP.token).then(function (res) {
          APP.pageData.users = res.users || [];
          markPageCacheFresh('users');
          if (APP.currentPage === 'users') renderUsersPage();
        }).catch(function (err) {
          if (!hasCached) showToast(err.message, 'error');
        });
      }

      function renderUsersPage() {
        var list = (APP.pageData.users || []).filter(function (u) {
          if (USER_UI.role && u.Role !== USER_UI.role) return false;
          if (USER_UI.search) {
            var q = USER_UI.search.toLowerCase();
            if ((u.Name + ' ' + u.Username + ' ' + u.Email + ' ' + ((u.Assigned_Area_Names || []).join(' '))).toLowerCase().indexOf(q) === -1) return false;
          }
          return true;
        });
        var pg = paginateArray(list, USER_UI.page, 10);
        var icPencil = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>';
        var icRefresh = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>';
        var icHist = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/></svg>';
        var icBan = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/></svg>';
        var icChk = '<svg width="14" height="14" viewBox="0 0 24 24" fill="#16A34A"><circle cx="12" cy="12" r="10"/><polyline points="8 12 11 15 16 9" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/></svg>';

        var rows = pg.items.map(function (u) {
          var isAct = u.Status === 'Active';
          var isAdminRole = u.Role === 'Super Admin';
          var isDeptRole = u.Role === 'Dept Head';
          var isPrimaryAdmin = !!u.Is_Primary_Super_Admin;
          var uAvSrc = getAvatarSrcFromUser(u);
          var avatarBg = isAdminRole ? '#0B2559' : (isDeptRole ? '#0F766E' : '#2563EB');
          var avatarBadge = '<div class="avatar-circle" style="width:38px;height:38px;background:' + avatarBg + ';font-size:13px;border:2px solid ' + (isPrimaryAdmin ? '#FBBF24' : '#DBEAFE') + ';">' +
            (uAvSrc ? '<img src="' + esc(uAvSrc) + '" alt="Avatar">' : getDefaultAvatarSvg()) + '</div>';
          var roleBadgeStyle = isPrimaryAdmin
            ? 'background:linear-gradient(135deg,#0B2559,#1E3A8A);color:#FEF3C7;border:1px solid #F59E0B;'
            : (isAdminRole ? 'background:#0B2559;color:#FFFFFF;' : (isDeptRole ? 'background:#CCFBF1;color:#0F766E;border:1px solid #5EEAD4;' : 'background:#E0EDFF;color:#1D4ED8;'));
          var roleBadgeText = isPrimaryAdmin ? '★ Super Admin Utama' : (isDeptRole ? 'Dept Head (Verifikator)' : esc(u.Role));
          var subMeta = [u.Job_Title, u.Department_Name].filter(Boolean).join(' • ');

          return '<tr>' +
            '<td><div style="display:flex;align-items:center;gap:11px;">' + avatarBadge +
            '<div><b style="color:#0F172A;">' + esc(u.Name) + '</b><div style="font-size:11.5px;color:#64748B;">(@' + esc(u.Username) + (u.Email ? ' • ' + esc(u.Email) : '') + ')</div>' +
            (subMeta ? '<div style="font-size:11px;color:#0F766E;font-weight:600;margin-top:1px;">' + esc(subMeta) + '</div>' : '') + '</div>' +
            '</div></td>' +
            '<td><span class="badge" style="padding:6px 14px;font-size:12px;' + roleBadgeStyle + '">' + roleBadgeText + '</span></td>' +
            '<td><div style="font-weight:500;color:#0F172A;font-size:12.5px;">' + (u.Assigned_Area_Names && u.Assigned_Area_Names.length ? esc(u.Assigned_Area_Names.join(', ')) : '<span style="color:#64748B;">Belum ada area ditugaskan</span>') + '</div></td>' +
            '<td style="white-space:nowrap;"><div style="display:inline-flex;align-items:center;gap:7px;"><span style="color:#2563EB;">' + UI_ICONS.clipboard.replace('viewBox', 'width="16" height="16" viewBox') + '</span><b>' + u.Assessment_Total + ' tugas</b> <span style="color:#64748B;">(' + u.Assessment_Approved + ' selesai)</span></div></td>' +
            '<td><span class="status-pill-soft ' + (isAct ? 'active' : 'inactive') + '">' + (isAct ? icChk : '') + ' ' + esc(u.Status) + '</span></td>' +
            '<td style="white-space:nowrap;">' +
            '<div style="display:flex;gap:6px;flex-wrap:wrap;">' +
            '<button class="pill-btn pill-btn-blue" onclick="openUserModal(\'' + esc(u.User_ID) + '\')">' + icPencil + ' Edit</button>' +
            '<button class="pill-btn pill-btn-blue" onclick="openResetPassModal(\'' + esc(u.User_ID) + '\')">' + icRefresh + ' Reset Pass</button>' +
            '<button class="pill-btn pill-btn-rose" onclick="openAuditorHistoryModal(\'' + esc(u.User_ID) + '\',\'' + esc(u.Name) + '\')">' + icHist + ' Riwayat</button>' +
            (u.User_ID !== APP.user.User_ID && !isPrimaryAdmin ? '<button class="pill-btn ' + (isAct ? 'pill-btn-rose' : 'pill-btn-green') + '" onclick="toggleUserStatusNow(\'' + esc(u.User_ID) + '\')">' + icBan + ' ' + (isAct ? 'Nonaktifkan' : 'Aktifkan') + '</button>' : '') +
            '</div>' +
            '</td>' +
            '</tr>';
        }).join('');

        document.getElementById('pageContent').innerHTML =
          '<div class="forms-showcase-wrap" style="padding-bottom:34px;">' +
          '<div class="blue-filter-card">' +
          '<div class="bfc-field" style="flex:1.6;">' +
          '<div class="bfc-icon">' + MENU_ICONS.users.replace('viewBox', 'width="17" height="17" viewBox') + '</div>' +
          '<div class="bfc-input-wrap"><label class="bfc-label">Cari Penilai / Pengguna</label>' +
          '<input type="text" class="bfc-control" value="' + esc(USER_UI.search) + '" placeholder="Cari nama, username, email, departemen..." oninput="USER_UI.search=this.value;USER_UI.page=1;renderUsersPage()"></div>' +
          '</div>' +
          '<div class="bfc-divider"></div>' +
          '<div class="bfc-field">' +
          '<div class="bfc-icon" style="background:#EFF6FF;color:#1D4ED8;box-shadow:none;border:1px solid #BFDBFE;">' + MENU_ICONS.verify.replace('viewBox', 'width="17" height="17" viewBox') + '</div>' +
          '<div class="bfc-input-wrap"><label class="bfc-label">Role</label>' +
          '<select class="bfc-control" onchange="USER_UI.role=this.value;USER_UI.page=1;renderUsersPage()">' +
          '<option value="">Semua Role</option>' +
          '<option value="Penilai" ' + (USER_UI.role === 'Penilai' ? 'selected' : '') + '>Penilai</option>' +
          '<option value="Dept Head" ' + (USER_UI.role === 'Dept Head' ? 'selected' : '') + '>Dept Head (Verifikator)</option>' +
          '<option value="Super Admin" ' + (USER_UI.role === 'Super Admin' ? 'selected' : '') + '>Super Admin</option>' +
          '</select></div>' +
          '</div>' +
          '<button class="btn btn-blue-solid" onclick="openUserModal()">+ Tambah Akun</button>' +
          '</div>' +
          '<div class="forms-table-card"><div class="table-wrap"><table class="forms-blue-table"><thead><tr>' +
          '<th>Nama &amp; Username</th><th>Role</th><th>Area Tanggung Jawab</th><th>Audit</th><th>Status</th><th>Aksi</th>' +
          '</tr></thead><tbody>' +
          (rows || '<tr><td colspan="6" style="text-align:center;padding:28px;color:#64748B;">Belum ada data pengguna.</td></tr>') +
          '</tbody></table></div>' + renderPaginationFooter(pg, 'gotoUserPage') + '</div>' +
          '</div>';
      }
      function gotoUserPage(p) { USER_UI.page = p; renderUsersPage(); }

      var USER_MODAL_PENDING_AVATAR = null;

      function handleUserModalAvatarSelect(e) {
        var file = e.target.files[0];
        e.target.value = '';
        if (!file) return;
        readAvatarImageCompressed(file, function (imgData) {
          USER_MODAL_PENDING_AVATAR = imgData;
          var wrap = document.getElementById('uAvatarPreviewWrap');
          if (wrap) wrap.innerHTML = '<img src="' + esc(imgData.Base64_Data) + '" alt="Preview Foto Profil">';
          var st = document.getElementById('uAvatarStatus');
          if (st) st.innerHTML = '<span style="color:#15803D;font-weight:700;">Foto baru dipilih (' + esc(imgData.File_Name) + ') — siap disimpan ke Authorized GDrive</span>';
        });
      }

      function openUserModal(userId) {
        USER_MODAL_PENDING_AVATAR = null;
        var u = userId ? (APP.pageData.users || []).filter(function (x) { return x.User_ID === userId; })[0] : null;
        var existingAvSrc = getAvatarSrcFromUser(u);
        var assigned = (u && u.Assigned_Area_IDs) || [];
        var areaCheckboxes = APP.areas.map(function (a) {
          var checked = assigned.indexOf(a.Area_ID) !== -1 ? 'checked' : '';
          return '<label style="display:flex;align-items:center;gap:6px;font-size:12.5px;padding:4px 0;cursor:pointer;">' +
            '<input type="checkbox" class="usr-area-cb" value="' + esc(a.Area_ID) + '" ' + checked + '> ' + esc(a.Area_Name) + '</label>';
        }).join('') || '<div style="font-size:12px;color:var(--gray-400);">Belum ada data area.</div>';

        var photoStatusText = u && u.Avatar_URL && u.Avatar_URL.indexOf('gdrive://') === 0
          ? '<span style="color:#15803D;font-weight:600;">Foto tersimpan di Authorized GDrive</span> • Klik gambar / kamera untuk mengganti'
          : 'Klik gambar atau ikon kamera untuk menambahkan foto profil (Authorized GDrive)';

        openModal(u ? 'Edit Data Penilai / Pengguna' : 'Tambah Akun Penilai Baru',
          '<div class="form-group">' +
          renderProfilePhotoPickerHtml({
            size: 72,
            src: existingAvSrc,
            inputId: 'uAvatarFile',
            previewId: 'uAvatarPreviewWrap',
            statusId: 'uAvatarStatus',
            title: 'Foto Profil Penilai / Pengguna',
            subtitleHtml: photoStatusText,
            btnText: existingAvSrc ? 'Ganti Foto' : 'Tambah Foto',
            onChange: 'handleUserModalAvatarSelect(event)'
          }) +
          '</div>' +
          '<div class="form-row">' +
          '<div class="form-group"><label class="form-label">Nama Lengkap *</label><input id="uName" class="form-control" value="' + esc(u ? u.Name : '') + '"></div>' +
          '<div class="form-group"><label class="form-label">Username *</label><input id="uUsername" class="form-control" value="' + esc(u ? u.Username : '') + '"></div>' +
          '</div>' +
          '<div class="form-row">' +
          '<div class="form-group"><label class="form-label">' + (u ? 'Password Baru (kosongkan jika tetap)' : 'Password *') + '</label><input type="password" id="uPassword" class="form-control" placeholder="Minimal 6 karakter"></div>' +
          '<div class="form-group"><label class="form-label">Role</label><select id="uRole" class="form-control"' + (u && u.Is_Primary_Super_Admin ? ' disabled' : '') + '>' +
          '<option value="Penilai" ' + (!u || u.Role === 'Penilai' ? 'selected' : '') + '>Penilai / Auditor</option>' +
          '<option value="Dept Head" ' + (u && u.Role === 'Dept Head' ? 'selected' : '') + '>Dept Head (Verifikator)</option>' +
          '<option value="Super Admin" ' + (u && u.Role === 'Super Admin' ? 'selected' : '') + '>Super Admin</option>' +
          '</select></div>' +
          '</div>' +
          '<div class="form-row">' +
          '<div class="form-group"><label class="form-label">Jabatan</label><input id="uJobTitle" class="form-control" value="' + esc(u ? (u.Job_Title || '') : '') + '" placeholder="Contoh: Dept Head Production / Auditor 5S"></div>' +
          '<div class="form-group"><label class="form-label">Departemen</label><input id="uDeptName" class="form-control" value="' + esc(u ? (u.Department_Name || '') : '') + '" placeholder="Contoh: Production, Quality, GA-EHS"></div>' +
          '</div>' +
          '<div class="form-row">' +
          '<div class="form-group"><label class="form-label">Email</label><input type="email" id="uEmail" class="form-control" value="' + esc(u ? u.Email : '') + '"></div>' +
          '<div class="form-group"><label class="form-label">Status Akun</label><select id="uStatus" class="form-control"' + (u && u.Is_Primary_Super_Admin ? ' disabled' : '') + '>' +
          '<option value="Active" ' + (!u || u.Status === 'Active' ? 'selected' : '') + '>Active</option>' +
          '<option value="Inactive" ' + (u && u.Status === 'Inactive' ? 'selected' : '') + '>Inactive</option>' +
          '</select></div>' +
          '</div>' +
          (u && u.Is_Primary_Super_Admin ? '<div style="font-size:11.5px;color:#B45309;background:#FEF3C7;border:1px solid #FDE68A;border-radius:8px;padding:7px 11px;margin-bottom:12px;">Role dan status <b>Super Admin Utama</b> dikunci untuk menjaga akses utama.</div>' : '') +
          '<div class="form-group"><label class="form-label">Area Tugas / Wilayah Tanggung Jawab (wajib untuk Dept Head)</label><div style="max-height:140px;overflow-y:auto;border:1px solid var(--gray-200);border-radius:6px;padding:8px 12px;">' + areaCheckboxes + '</div></div>',
          '<button class="btn btn-outline" onclick="closeModal()">Batal</button>' +
          '<button class="btn btn-primary" onclick="submitUserModal(\'' + esc(userId || '') + '\')">Simpan Pengguna</button>'
        );
      }

      function submitUserModal(userId) {
        var areas = Array.prototype.slice.call(document.querySelectorAll('.usr-area-cb:checked')).map(function (c) { return c.value; });
        setLoading(true, USER_MODAL_PENDING_AVATAR ? 'Menyimpan data & mengunggah foto profil ke GDrive...' : 'Menyimpan data pengguna...');
        runGas('saveUser', APP.token, {
          User_ID: userId,
          Name: document.getElementById('uName').value.trim(),
          Username: document.getElementById('uUsername').value.trim(),
          Password: document.getElementById('uPassword').value,
          Role: document.getElementById('uRole').value,
          Job_Title: document.getElementById('uJobTitle').value.trim(),
          Department_Name: document.getElementById('uDeptName').value.trim(),
          Assigned_Area_IDs: areas,
          Email: document.getElementById('uEmail').value.trim(),
          Status: document.getElementById('uStatus').value,
          Avatar_File: USER_MODAL_PENDING_AVATAR
        }).then(function (res) {
          setLoading(false); closeModal();
          USER_MODAL_PENDING_AVATAR = null;
          APP.pageData.users = res.users;
          var me = (res.users || []).filter(function (x) { return x.User_ID === APP.user.User_ID; })[0];
          if (me) {
            APP.user = me;
            renderShellChrome();
          }
          showToast('Data pengguna berhasil disimpan.', 'success'); renderUsersPage();
        }).catch(function (err) { setLoading(false); showToast(err.message, 'error'); });
      }

      function openResetPassModal(userId) {
        openModal('Reset Password Pengguna',
          '<div class="form-group"><label class="form-label">Password Baru *</label><input type="password" id="rpNewPass" class="form-control" placeholder="Minimal 6 karakter"></div>',
          '<button class="btn btn-outline" onclick="closeModal()">Batal</button>' +
          '<button class="btn btn-danger" onclick="submitResetPass(\'' + esc(userId) + '\')">Reset Password</button>',
          'modal-sm'
        );
      }

      function submitResetPass(userId) {
        var p = document.getElementById('rpNewPass').value;
        setLoading(true, 'Mereset password...');
        runGas('resetUserPassword', APP.token, userId, p).then(function (res) {
          setLoading(false); closeModal(); showToast(res.message, 'success');
        }).catch(function (err) { setLoading(false); showToast(err.message, 'error'); });
      }

      function toggleUserStatusNow(userId) {
        setLoading(true, 'Mengubah status akun...');
        runGas('toggleUserStatus', APP.token, userId).then(function (res) {
          setLoading(false); APP.pageData.users = res.users; showToast('Status akun diperbarui.', 'success'); renderUsersPage();
        }).catch(function (err) { setLoading(false); showToast(err.message, 'error'); });
      }

      function openAuditorHistoryModal(userId, name) {
        setLoading(true, 'Memuat riwayat penilaian...');
        runGas('getAuditorHistory', APP.token, userId).then(function (res) {
          setLoading(false);
          var rows = (res.history || []).map(function (h) {
            return '<tr><td>' + esc(formatPeriodLabel(h.Period_Name)) + '</td><td>' + esc(h.Area_Name) + '</td><td>' + fmtDate(h.Assessment_Date) + '</td><td><b>' + fmtNum(h.Total_Score, 2) + '</b> ' + gradeBadge(h.Grade) + '</td><td>' + statusBadge(h.Status) + '</td></tr>';
          }).join('');
          openModal('Riwayat Penilaian: ' + name,
            '<div class="table-wrap"><table class="data-table"><thead><tr><th>Periode</th><th>Area</th><th>Tanggal</th><th>Nilai</th><th>Status</th></tr></thead><tbody>' +
            (rows || '<tr><td colspan="5" style="text-align:center;padding:20px;">Belum ada riwayat penilaian.</td></tr>') + '</tbody></table></div>',
            '<button class="btn btn-primary" onclick="closeModal()">Tutup</button>', 'modal-lg'
          );
        }).catch(function (err) { setLoading(false); showToast(err.message, 'error'); });
      }

      /* ============================================================================
       * SUPER ADMIN: JADWAL PENILAIAN
       * ============================================================================ */
      var SCHED_UI = { search: '', page: 1 };
      function loadSchedulesPage() {
        var canManageSched = isSuperAdmin();
        var hasAllCached = canManageSched
          ? !!(APP.pageData.schedules && APP.pageData.forms && APP.pageData.scheduleAuditors)
          : !!APP.pageData.schedules;
        if (hasAllCached) {
          renderSchedulesPage();
          if (isPageCacheFresh('schedules') && (!canManageSched || isPageCacheFresh('forms'))) return;
        } else {
          renderPageSkeleton('table');
        }
        var needForms = canManageSched && (!APP.pageData.forms || !isPageCacheFresh('forms'));
        Promise.all([
          runGas('getSchedules', APP.token, {}),
          needForms ? runGas('getForms', APP.token) : Promise.resolve({ forms: APP.pageData.forms || [] })
        ]).then(function (res) {
          APP.pageData.schedules = res[0].schedules || [];
          if (res[0].auditors) APP.pageData.scheduleAuditors = res[0].auditors;
          if (canManageSched) {
            APP.pageData.forms = res[1].forms || [];
            markPageCacheFresh('forms');
          }
          markPageCacheFresh('schedules');
          if (APP.currentPage === 'schedules') renderSchedulesPage();
        }).catch(function (err) {
          if (!hasAllCached) showToast(err.message, 'error');
        });
      }

      function statusPillWithIcon(status) {
        var icChk = '<svg width="13" height="13" viewBox="0 0 24 24" fill="#16A34A"><circle cx="12" cy="12" r="10"/><polyline points="8 12 11 15 16 9" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/></svg>';
        var icClk = '<svg width="13" height="13" viewBox="0 0 24 24" fill="#2563EB"><circle cx="12" cy="12" r="10"/><polyline points="12 7 12 12 15 14" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/></svg>';
        var icWait = '<svg width="13" height="13" viewBox="0 0 24 24" fill="#D97706"><circle cx="12" cy="12" r="10"/><polyline points="12 7 12 12 15 14" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/></svg>';
        var icRev = '<svg width="13" height="13" viewBox="0 0 24 24" fill="#DC2626"><circle cx="12" cy="12" r="10"/><line x1="12" y1="7" x2="12" y2="13" stroke="#fff" stroke-width="2.2"/><circle cx="12" cy="16.5" r="1" fill="#fff"/></svg>';
        if (status === 'Disetujui') return '<span class="status-pill-soft active">' + icChk + ' Disetujui</span>';
        if (status === 'Draft') return '<span class="status-pill-soft" style="background:#EFF6FF;color:#1D4ED8;border:1px solid #BFDBFE;">' + icClk + ' Draft</span>';
        if (status === 'Menunggu Verifikasi') return '<span class="status-pill-soft" style="background:#FEF3C7;color:#B45309;border:1px solid #FDE68A;">' + icWait + ' Menunggu Verifikasi</span>';
        if (status === 'Perlu Revisi') return '<span class="status-pill-soft" style="background:#FEF2F2;color:#DC2626;border:1px solid #FECACA;">' + icRev + ' Perlu Revisi</span>';
        return '<span class="status-pill-soft inactive">' + esc(status || '-') + '</span>';
      }

      function renderSchedulesPage() {
        var list = (APP.pageData.schedules || []).filter(function (s) {
          if (!SCHED_UI.search) return true;
          return (formatPeriodLabel(s.Period_Name) + ' ' + s.Area_Name + ' ' + s.Auditor_Name).toLowerCase().indexOf(SCHED_UI.search.toLowerCase()) !== -1;
        });
        var pg = paginateArray(list, SCHED_UI.page, 10);
        var icPencil = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>';
        var icTrash = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>';

        var canManageSched = isSuperAdmin();
        var rows = pg.items.map(function (s) {
          var canModify = canManageSched && s.Assessment_Status === 'Belum Dinilai';
          var actionCell = canModify
            ? '<div style="display:flex;gap:6px;">' +
              '<button class="pill-btn pill-btn-blue" onclick="openEditScheduleModal(\'' + esc(s.Schedule_ID) + '\')">' + icPencil + ' Edit</button>' +
              '<button class="pill-btn pill-btn-rose" onclick="deleteScheduleNow(\'' + esc(s.Schedule_ID) + '\')">' + icTrash + ' Hapus</button>' +
              '</div>'
            : (s.Assessment_ID && s.Assessment_Status !== 'Belum Dinilai'
              ? '<button class="pill-btn pill-btn-blue" style="background:#FFFFFF;border-color:#CBD5E1;color:#0F172A;" onclick="openAssessmentDetailModal(\'' + esc(s.Assessment_ID) + '\',' + (s.Assessment_Status === 'Menunggu Verifikasi') + ')">' + UI_ICONS.barChart.replace('viewBox', 'width="13" height="13" viewBox') + ' Lihat Hasil</button>'
              : '<span style="font-size:12px;color:#94A3B8;">Menunggu audit</span>');
          return '<tr>' +
            '<td><b style="color:#0F172A;">' + esc(formatPeriodLabel(s.Period_Name)) + '</b></td>' +
            '<td style="white-space:nowrap;color:#334155;">' + esc(s.Start_Date) + ' s/d ' + esc(s.End_Date) + '</td>' +
            '<td><b style="color:#0F172A;">' + esc(s.Area_Name) + '</b>' + (s.Department_Name ? ' <span class="code-pill-soft" style="padding:1px 7px;font-size:10.5px;">' + esc(s.Department_Name) + '</span>' : '') + (s.Location ? '<div style="font-size:11.5px;color:#64748B;">' + esc(s.Location) + '</div>' : '') + '</td>' +
            '<td style="color:#0F172A;font-weight:500;">' + esc(s.Auditor_Name) + '</td>' +
            '<td>' + esc(s.Form_Name) + ' <span class="code-pill-soft" style="padding:2px 8px;font-size:11px;">' + esc(s.Version_Label) + '</span></td>' +
            '<td>' + statusPillWithIcon(s.Assessment_Status) + '</td>' +
            '<td style="white-space:nowrap;">' + actionCell + '</td>' +
            '</tr>';
        }).join('');

        document.getElementById('pageContent').innerHTML =
          '<div class="forms-showcase-wrap" style="padding-bottom:34px;">' +
          '<div class="blue-filter-card">' +
          '<div class="bfc-field">' +
          '<div class="bfc-icon" style="border-radius:10px;">' + UI_ICONS.calendar.replace('viewBox', 'width="18" height="18" viewBox') + '</div>' +
          '<div class="bfc-input-wrap"><label class="bfc-label">Cari Jadwal</label>' +
          '<input type="text" class="bfc-control" value="' + esc(SCHED_UI.search) + '" placeholder="Cari periode, area, penilai..." oninput="SCHED_UI.search=this.value;SCHED_UI.page=1;renderSchedulesPage()"></div>' +
          '</div>' +
          (canManageSched ? '<button class="btn btn-blue-solid" onclick="openCreateScheduleModal()">+ Buat Jadwal Audit Baru</button>' : '') +
          '</div>' +
          '<div class="forms-table-card"><div class="table-wrap"><table class="forms-blue-table"><thead><tr>' +
          '<th>Periode</th><th>Tanggal Audit</th><th>Area</th><th>Penilai</th><th>Form</th><th>Status Audit</th><th>Aksi</th>' +
          '</tr></thead><tbody>' +
          (rows || '<tr><td colspan="7" style="text-align:center;padding:28px;color:#64748B;">Belum ada jadwal audit.</td></tr>') +
          '</tbody></table></div>' + renderPaginationFooter(pg, 'gotoSchedPage') + '</div>' +
          '</div>';
      }
      function gotoSchedPage(p) { SCHED_UI.page = p; renderSchedulesPage(); }

      function openCreateScheduleModal() {
        var activeForms = (APP.pageData.forms || []).filter(function (f) { return f.Is_Active && f.Status !== 'Archived'; });
        var auditorPool = (APP.pageData.scheduleAuditors && APP.pageData.scheduleAuditors.length)
          ? APP.pageData.scheduleAuditors
          : (APP.pageData.users || []);
        var activeAuditors = auditorPool.filter(function (u) { return u.Status === 'Active'; });
        var activeAreas = (APP.areas || []).filter(function (a) { return a.Status === 'Active'; });

        if (activeAreas.length === 0) { showToast('Tambahkan minimal satu Area aktif terlebih dahulu di Manajemen Area.', 'warning'); return; }
        if (activeForms.length === 0) { showToast('Tidak ada Form Penilaian aktif.', 'warning'); return; }

        var nowDt = new Date();
        var today = nowDt.getFullYear() + '-' + String(nowDt.getMonth() + 1).padStart(2, '0') + '-' + String(nowDt.getDate()).padStart(2, '0');
        openModal('Buat Jadwal Penilaian Audit 5S',
          renderPeriodSelectRowHtml('scPeriodMonth', 'scPeriodYear', nowDt.getMonth() + 1, nowDt.getFullYear()) +
          '<div class="form-row">' +
          '<div class="form-group"><label class="form-label">Tanggal Mulai *</label><input type="date" id="scStart" class="form-control" value="' + today + '"></div>' +
          '<div class="form-group"><label class="form-label">Tanggal Selesai *</label><input type="date" id="scEnd" class="form-control" value="' + today + '"></div>' +
          '</div>' +
          '<div class="form-row">' +
          '<div class="form-group"><label class="form-label">Form Penilaian *</label><select id="scForm" class="form-control">' +
          activeForms.map(function (f) { return '<option value="' + esc(f.Form_ID) + '" data-ver="' + esc(f.Active_Version_ID) + '">' + esc(f.Form_Name) + ' (' + esc(f.Version_Label) + ' - ' + f.Active_Questions + ' soal)</option>'; }).join('') +
          '</select></div>' +
          '<div class="form-group"><label class="form-label">Penilai / Auditor *</label><select id="scAuditor" class="form-control">' +
          activeAuditors.map(function (u) { return '<option value="' + esc(u.User_ID) + '">' + esc(u.Name) + ' (' + esc(u.Role) + ')</option>'; }).join('') +
          '</select></div>' +
          '</div>' +
          '<div class="form-group"><label class="form-label">Pilih Area (dapat memilih lebih dari satu) *</label><div id="scAreaCheckList" style="max-height:155px;overflow-y:auto;border:1px solid var(--gray-200);border-radius:6px;padding:8px 12px;"></div></div>' +
          '<div class="form-group"><label class="form-label">Catatan Jadwal</label><textarea id="scNotes" class="form-control" style="min-height:60px;"></textarea></div>',
          '<button class="btn btn-outline" onclick="closeModal()">Batal</button>' +
          '<button class="btn btn-primary" onclick="submitCreateSchedule()">Buat Jadwal &amp; Tugas</button>'
        );
        renderScheduleAreaOptions();
      }

      function renderScheduleAreaOptions() {
        var areas = (APP.areas || []).filter(function (a) { return a.Status === 'Active'; });
        var box = document.getElementById('scAreaCheckList');
        if (!box) return;
        if (areas.length === 0) {
          box.innerHTML = '<div style="font-size:12px;color:var(--red-600);">Belum ada area aktif. Tambahkan di Manajemen Area.</div>';
          return;
        }
        box.innerHTML = areas.map(function (a) {
          return '<label style="display:flex;align-items:center;gap:6px;font-size:12.5px;padding:4px 0;cursor:pointer;">' +
            '<input type="checkbox" class="sc-area-cb" value="' + esc(a.Area_ID) + '" checked> <b>' + esc(a.Area_Name) + '</b> <span style="color:var(--gray-500);">(' + esc(a.Location || '-') + ')</span></label>';
        }).join('');
      }

      function submitCreateSchedule() {
        var formSel = document.getElementById('scForm');
        var verId = formSel.options[formSel.selectedIndex] ? formSel.options[formSel.selectedIndex].getAttribute('data-ver') : '';
        var areas = Array.prototype.slice.call(document.querySelectorAll('.sc-area-cb:checked')).map(function (c) { return c.value; });
        if (areas.length === 0) { showToast('Pilih minimal satu area.', 'warning'); return; }

        var scMonth = parseInt(document.getElementById('scPeriodMonth').value, 10);
        var scYear = parseInt(document.getElementById('scPeriodYear').value, 10);
        var periodName = (ID_MONTH_NAMES[scMonth - 1] || '') + ' ' + scYear;

        setLoading(true, 'Membuat jadwal audit...');
        runGas('createSchedules', APP.token, {
          Period_Name: periodName,
          Audit_Month: scMonth,
          Audit_Year: scYear,
          Start_Date: document.getElementById('scStart').value,
          End_Date: document.getElementById('scEnd').value,
          Form_ID: formSel.value,
          Version_ID: verId,
          Area_IDs: areas,
          Auditor_ID: document.getElementById('scAuditor').value,
          Notes: document.getElementById('scNotes').value.trim()
        }).then(function (res) {
          setLoading(false); closeModal();
          APP.pageData.schedules = res.schedules;
          if (res.auditors) APP.pageData.scheduleAuditors = res.auditors;
          showToast('Jadwal penilaian berhasil dibuat.', 'success'); renderSchedulesPage();
        }).catch(function (err) { setLoading(false); showToast(err.message, 'error'); });
      }

      function openEditScheduleModal(schedId) {
        var s = (APP.pageData.schedules || []).filter(function (x) { return x.Schedule_ID === schedId; })[0];
        if (!s) return;
        var auditorPool = (APP.pageData.scheduleAuditors && APP.pageData.scheduleAuditors.length)
          ? APP.pageData.scheduleAuditors
          : (APP.pageData.users || []);
        var activeAuditors = auditorPool.filter(function (u) { return u.Status === 'Active'; });
        var parsedPeriod = parsePeriodMonthYear(s.Period_Name, s.Audit_Month, s.Audit_Year);
        openModal('Edit Jadwal Audit',
          renderPeriodSelectRowHtml('esPeriodMonth', 'esPeriodYear', parsedPeriod.month, parsedPeriod.year) +
          '<div class="form-row">' +
          '<div class="form-group"><label class="form-label">Tanggal Mulai</label><input type="date" id="esStart" class="form-control" value="' + esc(s.Start_Date) + '"></div>' +
          '<div class="form-group"><label class="form-label">Tanggal Selesai</label><input type="date" id="esEnd" class="form-control" value="' + esc(s.End_Date) + '"></div>' +
          '</div>' +
          '<div class="form-group"><label class="form-label">Penilai</label><select id="esAuditor" class="form-control">' +
          activeAuditors.map(function (u) { return '<option value="' + esc(u.User_ID) + '" ' + (u.User_ID === s.Auditor_ID ? 'selected' : '') + '>' + esc(u.Name) + '</option>'; }).join('') +
          '</select></div>' +
          '<div class="form-group"><label class="form-label">Catatan</label><textarea id="esNotes" class="form-control">' + esc(s.Notes || '') + '</textarea></div>',
          '<button class="btn btn-outline" onclick="closeModal()">Batal</button>' +
          '<button class="btn btn-primary" onclick="submitEditSchedule(\'' + esc(schedId) + '\')">Simpan Perubahan</button>'
        );
      }

      function submitEditSchedule(schedId) {
        var esMonth = parseInt(document.getElementById('esPeriodMonth').value, 10);
        var esYear = parseInt(document.getElementById('esPeriodYear').value, 10);
        var periodName = (ID_MONTH_NAMES[esMonth - 1] || '') + ' ' + esYear;
        setLoading(true, 'Menyimpan perubahan jadwal...');
        runGas('updateSchedule', APP.token, {
          Schedule_ID: schedId,
          Period_Name: periodName,
          Audit_Month: esMonth,
          Audit_Year: esYear,
          Start_Date: document.getElementById('esStart').value,
          End_Date: document.getElementById('esEnd').value,
          Auditor_ID: document.getElementById('esAuditor').value,
          Notes: document.getElementById('esNotes').value.trim()
        }).then(function (res) {
          setLoading(false); closeModal(); APP.pageData.schedules = res.schedules; if (res.auditors) APP.pageData.scheduleAuditors = res.auditors; showToast('Jadwal diperbarui.', 'success'); renderSchedulesPage();
        }).catch(function (err) { setLoading(false); showToast(err.message, 'error'); });
      }

      function deleteScheduleNow(schedId) {
        openConfirmModal('Hapus Jadwal Audit', 'Jadwal dan tugas penilaian yang belum dimulai akan dihapus permanen. Lanjutkan?', 'Ya, Hapus', 'btn-danger', function () {
          setLoading(true, 'Menghapus jadwal...');
          runGas('deleteSchedule', APP.token, schedId).then(function (res) {
            setLoading(false); APP.pageData.schedules = res.schedules; if (res.auditors) APP.pageData.scheduleAuditors = res.auditors; showToast('Jadwal dihapus.', 'success'); renderSchedulesPage();
          }).catch(function (err) { setLoading(false); showToast(err.message, 'error'); });
        });
      }

      /* ============================================================================
       * SUPER ADMIN: HASIL PENILAIAN & VERIFIKASI PENILAIAN
       * ============================================================================ */
      var RESULTS_UI = { mode: 'all', statusTab: 'Menunggu Verifikasi', search: '', dept: '', areaId: '', date: '', period: '', page: 1 };
      function loadResultsPage(mode, opts) {
        RESULTS_UI.mode = mode || 'all';
        if (mode === 'verification' && !RESULTS_UI.statusTab) RESULTS_UI.statusTab = 'Menunggu Verifikasi';
        var hasCached = !!APP.pageData.assessments;
        if (hasCached) {
          renderResultsPage();
          if (opts && opts.focusAssessmentId) {
            openAssessmentDetailModal(opts.focusAssessmentId, mode === 'verification');
          }
          if (isPageCacheFresh('assessments')) return;
        } else {
          renderPageSkeleton('table');
        }
        runGas('getAssessmentsList', APP.token, {})
          .then(function (res) {
            APP.pageData.assessments = res.assessments || [];
            if (res.scheduledPeriods) APP.pageData.scheduledPeriods = res.scheduledPeriods;
            markPageCacheFresh('assessments');
            if (APP.currentPage === 'results' || APP.currentPage === 'verification') renderResultsPage();
            if (!hasCached && opts && opts.focusAssessmentId) {
              openAssessmentDetailModal(opts.focusAssessmentId, mode === 'verification');
            }
          })
          .catch(function (err) {
            if (!hasCached) showToast(err.message, 'error');
          });
      }

      function renderResultsPage() {
        var isVer = RESULTS_UI.mode === 'verification';
        var allA = APP.pageData.assessments || [];
        var targetPeriod = (!isVer && RESULTS_UI.period) ? formatPeriodLabel(RESULTS_UI.period) : '';

        var deptSet = {};
        (APP.areas || []).forEach(function (ar) {
          if (ar.Department_Name) deptSet[String(ar.Department_Name).trim()] = true;
        });
        allA.forEach(function (a) {
          if (a.Department_Name) deptSet[String(a.Department_Name).trim()] = true;
        });
        var deptList = Object.keys(deptSet).sort();

        var list = allA.filter(function (a) {
          if (isVer && RESULTS_UI.statusTab !== 'Semua' && a.Status !== RESULTS_UI.statusTab) return false;
          if (RESULTS_UI.dept && String(a.Department_Name || '') !== String(RESULTS_UI.dept)) return false;
          if (RESULTS_UI.areaId && String(a.Area_ID) !== String(RESULTS_UI.areaId)) return false;
          if (isVer && RESULTS_UI.date && String(a.Assessment_Date || '').substring(0, 10) !== String(RESULTS_UI.date)) return false;
          if (targetPeriod && formatPeriodLabel(a.Period_Name) !== targetPeriod) return false;
          if (RESULTS_UI.search) {
            var q = RESULTS_UI.search.toLowerCase();
            if ((a.Area_Name + ' ' + (a.Department_Name || '') + ' ' + a.Auditor_Name + ' ' + formatPeriodLabel(a.Period_Name)).toLowerCase().indexOf(q) === -1) return false;
          }
          return true;
        });

        var verKpiHtml = '';
        var tabBar = '';
        if (isVer) {
          var cTot = allA.length;
          var cWait = allA.filter(function (x) { return x.Status === 'Menunggu Verifikasi'; }).length;
          var cRev = allA.filter(function (x) { return x.Status === 'Perlu Revisi'; }).length;
          var cApp = allA.filter(function (x) { return x.Status === 'Disetujui'; }).length;

          verKpiHtml = '<div class="ver-kpi-grid">' +
            renderWaveKpiCard('blue', 'Total Penilaian', cTot, 'Seluruh data audit', UI_ICONS.barChart, UI_ICONS.calendar) +
            renderWaveKpiCard('amber', 'Menunggu Verifikasi', cWait, 'Perlu diperiksa segera', UI_ICONS.exclamation, UI_ICONS.hourglass) +
            renderWaveKpiCard('emerald', 'Telah Disetujui', cApp, 'Audit terverifikasi resmi', UI_ICONS.checkCircle, UI_ICONS.award) +
            renderWaveKpiCard('red', 'Perlu Revisi', '<span style="color:#DC2626;">' + cRev + '</span>', 'Dikembalikan ke auditor', UI_ICONS.alert, UI_ICONS.alert) +
            '</div>';

          tabBar = '<div class="blue-filter-card" style="padding:8px 14px !important;gap:8px;margin-bottom:14px;">' +
            '<button class="pill-btn ' + (RESULTS_UI.statusTab === 'Menunggu Verifikasi' ? 'btn-blue-solid' : 'pill-btn-blue') + '" style="padding:7px 14px !important;" onclick="RESULTS_UI.statusTab=\'Menunggu Verifikasi\';RESULTS_UI.page=1;renderResultsPage()">Menunggu Verifikasi (' + cWait + ')</button>' +
            '<button class="pill-btn ' + (RESULTS_UI.statusTab === 'Perlu Revisi' ? 'btn-blue-solid' : 'pill-btn-rose') + '" style="padding:7px 14px !important;" onclick="RESULTS_UI.statusTab=\'Perlu Revisi\';RESULTS_UI.page=1;renderResultsPage()">Perlu Revisi (' + cRev + ')</button>' +
            '<button class="pill-btn ' + (RESULTS_UI.statusTab === 'Disetujui' ? 'btn-blue-solid' : 'pill-btn-green') + '" style="padding:7px 14px !important;" onclick="RESULTS_UI.statusTab=\'Disetujui\';RESULTS_UI.page=1;renderResultsPage()">Disetujui (' + cApp + ')</button>' +
            '<button class="pill-btn ' + (RESULTS_UI.statusTab === 'Semua' ? 'btn-blue-solid' : 'pill-btn-blue') + '" style="padding:7px 14px !important;" onclick="RESULTS_UI.statusTab=\'Semua\';RESULTS_UI.page=1;renderResultsPage()">Semua (' + cTot + ')</button>' +
            '</div>';
        }

        var icSearch = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>';
        var pg = paginateArray(list, RESULTS_UI.page, 10);
        var startNo = pg.startNum ? (pg.startNum - 1) : 0;
        var rows = pg.items.map(function (a, idx) {
          var isWait = a.Status === 'Menunggu Verifikasi';
          var canActionVerify = isWait && isVerifier() && String(a.Auditor_ID || '') !== String(APP.user.User_ID || '');
          if (isVer) {
            return '<tr>' +
              '<td style="text-align:center;font-weight:700;color:#64748B;">' + (startNo + idx + 1) + '</td>' +
              '<td style="white-space:nowrap;"><b style="color:#0F172A;">' + esc(a.Assessment_Date || '-') + '</b><div style="font-size:11.5px;color:#64748B;">' + esc(formatPeriodLabel(a.Period_Name)) + '</div></td>' +
              '<td>' + (a.Department_Name ? '<span class="code-pill-soft">' + esc(a.Department_Name) + '</span>' : '<span style="color:#94A3B8;">-</span>') + '</td>' +
              '<td><b style="color:#0F172A;">' + esc(a.Area_Name) + '</b>' + (a.Location ? '<div style="font-size:11.5px;color:#64748B;">' + esc(a.Location) + '</div>' : '') + '</td>' +
              '<td style="color:#0F172A;font-weight:500;">' + esc(a.Auditor_Name) + '</td>' +
              '<td style="white-space:nowrap;"><b style="font-size:14.5px;color:#0F172A;">' + fmtNum(a.Total_Score, 2) + '</b> ' + gradeBadge(a.Grade) + '</td>' +
              '<td style="white-space:nowrap;">' + statusPillWithIcon(a.Status) + '</td>' +
              '<td style="white-space:nowrap;">' +
              '<div style="display:flex;gap:6px;">' +
              '<button class="pill-btn ' + (canActionVerify ? 'pill-btn-rose' : 'pill-btn-blue') + '" style="padding:6px 10px;' + (canActionVerify ? 'background:#DC2626;color:#fff;border-color:#DC2626;' : 'background:#FFFFFF;border-color:#CBD5E1;color:#0F172A;') + '" onclick="openAssessmentDetailModal(\'' + esc(a.Assessment_ID) + '\',' + canActionVerify + ')">' +
              UI_ICONS.fileDoc.replace('viewBox', 'width="13" height="13" viewBox') + ' ' + (canActionVerify ? 'Verifikasi' : 'Detail') + '</button>' +
              '<button class="pill-btn" style="padding:6px 10px;background:linear-gradient(135deg,#0D47A1,#1976D2);color:#fff;" onclick="triggerExportAssessmentPdf(\'' + esc(a.Assessment_ID) + '\')">' +
              UI_ICONS.fileDoc.replace('viewBox', 'width="13" height="13" viewBox') + ' PDF</button>' +
              '</div>' +
              '</td>' +
              '</tr>';
          }
          return '<tr>' +
            '<td><b style="color:#0F172A;">' + esc(a.Area_Name) + '</b>' + (a.Department_Name ? ' <span class="code-pill-soft" style="padding:1px 7px;font-size:10.5px;">' + esc(a.Department_Name) + '</span>' : '') + (a.Location ? '<div style="font-size:11.5px;color:#64748B;">' + esc(a.Location) + '</div>' : '') + '</td>' +
            '<td><b style="color:#0F172A;">' + esc(formatPeriodLabel(a.Period_Name)) + '</b><div style="font-size:11.5px;color:#64748B;">' + esc(a.Assessment_Date || '-') + '</div></td>' +
            '<td style="color:#0F172A;font-weight:500;">' + esc(a.Auditor_Name) + '</td>' +
            '<td><b style="font-size:14.5px;color:#0F172A;">' + fmtNum(a.Total_Score, 2) + '</b> ' + gradeBadge(a.Grade) + '</td>' +
            '<td style="white-space:nowrap;"><div style="display:inline-flex;align-items:center;gap:6px;"><span style="color:#2563EB;">' + UI_ICONS.image + '</span><span>' + a.Evidence_Count + ' foto</span></div></td>' +
            '<td>' + statusPillWithIcon(a.Status) + '</td>' +
            '<td style="white-space:nowrap;">' +
            '<div style="display:flex;gap:6px;">' +
            '<button class="pill-btn ' + (canActionVerify ? 'pill-btn-rose' : 'pill-btn-blue') + '" style="' + (canActionVerify ? 'background:#DC2626;color:#fff;border-color:#DC2626;' : 'background:#FFFFFF;border-color:#CBD5E1;color:#0F172A;') + '" onclick="openAssessmentDetailModal(\'' + esc(a.Assessment_ID) + '\',' + canActionVerify + ')">' +
            UI_ICONS.fileDoc.replace('viewBox', 'width="13" height="13" viewBox') + ' ' + (canActionVerify ? 'Tinjau &amp; Verifikasi' : 'Detail') + '</button>' +
            '<button class="pill-btn" style="background:linear-gradient(135deg,#0D47A1,#1976D2);color:#fff;" onclick="triggerExportAssessmentPdf(\'' + esc(a.Assessment_ID) + '\')">' +
            UI_ICONS.fileDoc.replace('viewBox', 'width="13" height="13" viewBox') + ' PDF</button>' +
            '</div>' +
            '</td>' +
            '</tr>';
        }).join('');

        var resAreaList = APP.areas || [];
        var resPeriodList = getScheduledPeriodOptions();
        var hasResFilter = !!(RESULTS_UI.search || RESULTS_UI.dept || RESULTS_UI.areaId || RESULTS_UI.date || RESULTS_UI.period);

        var filterBarHtml = '<div class="blue-filter-card">' +
          '<div class="bfc-field" style="flex:1.3;min-width:190px;">' +
          '<div class="bfc-icon">' + icSearch + '</div>' +
          '<div class="bfc-input-wrap"><label class="bfc-label">Cari Penilaian</label>' +
          '<input type="text" class="bfc-control" value="' + esc(RESULTS_UI.search) + '" placeholder="Cari nama area, auditor..." oninput="RESULTS_UI.search=this.value;RESULTS_UI.page=1;renderResultsPage()"></div>' +
          '</div>' +
          (deptList.length > 0 ? '<div class="bfc-field" style="flex:0.95;min-width:150px;">' +
            '<div class="bfc-icon" style="background:#EFF6FF;color:#1D4ED8;box-shadow:none;border:1px solid #BFDBFE;">' + UI_ICONS.dept + '</div>' +
            '<div class="bfc-input-wrap"><label class="bfc-label">Departemen</label>' +
            '<select class="bfc-control" onchange="RESULTS_UI.dept=this.value;RESULTS_UI.page=1;renderResultsPage()">' +
            '<option value="">Semua Departemen</option>' + deptList.map(function (dn) { return '<option value="' + esc(dn) + '" ' + (RESULTS_UI.dept === dn ? 'selected' : '') + '>' + esc(dn) + '</option>'; }).join('') +
            '</select></div>' +
            '</div>' : '') +
          '<div class="bfc-field" style="flex:0.95;min-width:155px;">' +
          '<div class="bfc-icon" style="background:#EFF6FF;color:#1D4ED8;box-shadow:none;border:1px solid #BFDBFE;">' + UI_ICONS.area + '</div>' +
          '<div class="bfc-input-wrap"><label class="bfc-label">Area</label>' +
          '<select class="bfc-control" onchange="RESULTS_UI.areaId=this.value;RESULTS_UI.page=1;renderResultsPage()">' +
          '<option value="">Semua Area</option>' + resAreaList.map(function (ar) { return '<option value="' + esc(ar.Area_ID) + '" ' + (String(RESULTS_UI.areaId) === String(ar.Area_ID) ? 'selected' : '') + '>' + esc(ar.Area_Name) + '</option>'; }).join('') +
          '</select></div>' +
          '</div>' +
          (isVer
            ? '<div class="bfc-field" style="flex:0.9;min-width:155px;">' +
              '<div class="bfc-icon" style="background:#EFF6FF;color:#1D4ED8;box-shadow:none;border:1px solid #BFDBFE;">' + UI_ICONS.calendar + '</div>' +
              '<div class="bfc-input-wrap"><label class="bfc-label">Tanggal</label>' +
              '<input type="date" class="bfc-control" value="' + esc(RESULTS_UI.date || '') + '" onchange="RESULTS_UI.date=this.value;RESULTS_UI.page=1;renderResultsPage()"></div>' +
              '</div>'
            : '<div class="bfc-field" style="flex:0.95;min-width:155px;">' +
              '<div class="bfc-icon" style="background:#EFF6FF;color:#1D4ED8;box-shadow:none;border:1px solid #BFDBFE;">' + UI_ICONS.calendar + '</div>' +
              '<div class="bfc-input-wrap"><label class="bfc-label">Periode</label>' +
              '<select class="bfc-control" onchange="RESULTS_UI.period=this.value;RESULTS_UI.page=1;renderResultsPage()">' +
              '<option value="">Semua Periode</option>' + resPeriodList.map(function (p) { return '<option value="' + esc(p) + '" ' + (targetPeriod === p ? 'selected' : '') + '>' + esc(p) + '</option>'; }).join('') +
              '</select></div>' +
              '</div>') +
          (hasResFilter ? '<button type="button" class="pill-btn pill-btn-blue" style="padding:8px 14px;" onclick="RESULTS_UI.search=\'\';RESULTS_UI.dept=\'\';RESULTS_UI.areaId=\'\';RESULTS_UI.date=\'\';RESULTS_UI.period=\'\';RESULTS_UI.page=1;renderResultsPage()">Reset</button>' : '') +
          '</div>';

        var tableHead = isVer
          ? '<tr><th style="width:46px;text-align:center;">No</th><th>Tanggal Penilaian</th><th>Departemen</th><th>Nama Area</th><th>Nama Auditor</th><th>Nilai Akhir</th><th>Status</th><th>Aksi</th></tr>'
          : '<tr><th>Area</th><th>Periode &amp; Tanggal</th><th>Penilai</th><th>Nilai &amp; Grade</th><th>Dokumentasi</th><th>Status</th><th>Aksi</th></tr>';
        var colSpan = isVer ? 8 : 7;

        document.getElementById('pageContent').innerHTML =
          '<div class="forms-showcase-wrap" style="padding-bottom:34px;">' +
          verKpiHtml +
          tabBar +
          filterBarHtml +
          '<div class="forms-table-card"><div class="table-wrap"><table class="forms-blue-table"><thead>' + tableHead + '</thead><tbody>' +
          (rows || '<tr><td colspan="' + colSpan + '" style="text-align:center;padding:28px;color:#64748B;">Tidak ada data penilaian pada filter ini.</td></tr>') +
          '</tbody></table></div>' + renderPaginationFooter(pg, 'gotoResultsPage') + '</div>' +
          '</div>';
      }
      function gotoResultsPage(p) { RESULTS_UI.page = p; renderResultsPage(); }

      function loadAssessmentDetailImagesAsync(assessmentId) {
        if (!APP.detailImagesCache) APP.detailImagesCache = {};
        var cachedImg = APP.detailImagesCache[assessmentId];
        if (cachedImg && (!LIVE_STATE.syncVersion || cachedImg.version === LIVE_STATE.syncVersion)) {
          APP.pageData.detailImages = cachedImg.images;
          applyDetailImageMapToModal(cachedImg.images);
          return;
        }
        runGas('getEvidenceImages', APP.token, assessmentId)
          .then(function (res) {
            var imgMap = (res && res.images) || {};
            APP.detailImagesCache[assessmentId] = { version: LIVE_STATE.syncVersion || '', images: imgMap };
            APP.pageData.detailImages = imgMap;
            applyDetailImageMapToModal(imgMap);
          })
          .catch(function () {
            applyDetailImageMapToModal({});
          });
      }

      function applyDetailImageMapToModal(imgMap) {
        var slots = document.querySelectorAll('.detail-ev-slot[data-ev-id]');
        Array.prototype.forEach.call(slots, function (slot) {
          var evId = slot.getAttribute('data-ev-id');
          var src = (imgMap && imgMap[evId]) || '';
          if (src) {
            slot.innerHTML = '<img src="' + esc(src) + '" style="width:130px;height:90px;object-fit:cover;display:block;">';
          } else {
            slot.innerHTML = '<span style="font-size:11px;color:var(--gray-400);">No Preview</span>';
          }
        });
      }

      function renderAssessmentDetailModalContent(d, allowVerify, imgMap) {
        APP.pageData.detailImages = imgMap || {};
        var a = d.assessment;
        var isOwnAudit = String(a.Auditor_ID || '') === String(APP.user.User_ID || '');
        var canVerify = allowVerify && isVerifier() && a.Status === 'Menunggu Verifikasi' && !isOwnAudit;
        var verifierTitle = isDeptHead() ? 'Tindakan Verifikasi Dept Head' : 'Tindakan Verifikasi Super Admin';

        var catCards = d.categories.map(function (c) {
          var r = (d.categoryResults || []).filter(function (x) { return x.Category_ID === c.Category_ID; })[0] || {};
          return '<div class="kpi-card" style="padding:10px 12px;">' +
            '<div class="kpi-label">' + esc(c.Category_Name) + ' (' + esc(c.Indonesian_Name) + ')</div>' +
            '<div class="kpi-value" style="font-size:20px;">' + fmtNum(r.Category_Percentage, 2) + '</div>' +
            '<div class="kpi-sub">Skor: ' + (r.Actual_Score || 0) + '/' + (r.Max_Score || 0) + '</div>' +
            '</div>';
        }).join('');

        var detailSections = d.categories.map(function (c) {
          var qs = d.details.filter(function (q) { return q.Category_ID === c.Category_ID; });
          var evs = d.evidence.filter(function (e) { return e.Category_ID === c.Category_ID; });
          var qRows = qs.map(function (q, i) {
            var scBadgeCls = q.Score >= 4 ? 'badge-green' : (q.Score === 3 ? 'badge-blue' : (q.Score === 2 ? 'badge-amber' : 'badge-red'));
            return '<div style="padding:10px 12px;border-bottom:1px solid var(--gray-100);display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;">' +
              '<div style="flex:1;min-width:200px;font-size:13px;"><b>' + (i + 1) + '.</b> ' + esc(q.Question_Text) + '</div>' +
              '<span class="badge ' + scBadgeCls + '">' + esc(scoreLabel(q.Score)) + '</span>' +
              '</div>';
          }).join('');
          var photos = evs.map(function (ev) {
            var src = imgMap ? (imgMap[ev.Evidence_ID] || '') : '';
            var mediaHtml = imgMap
              ? (src ? '<img src="' + esc(src) + '" style="width:130px;height:90px;object-fit:cover;display:block;">' : '<div style="height:90px;display:flex;align-items:center;justify-content:center;font-size:11px;color:var(--gray-400);">No Preview</div>')
              : '<div class="detail-ev-slot" data-ev-id="' + esc(ev.Evidence_ID) + '" style="width:130px;height:90px;display:flex;align-items:center;justify-content:center;background:#F8FAFC;font-size:11px;color:#64748B;">Memuat foto...</div>';
            return '<div style="width:130px;border:1px solid var(--gray-200);border-radius:6px;overflow:hidden;cursor:pointer;" onclick="openEvidenceLightboxById(\'detail\',\'' + esc(ev.Evidence_ID) + '\',\'' + esc(ev.Caption || ev.File_Name) + '\',\'' + esc(c.Category_Name + ' - ' + fmtDateTime(ev.Uploaded_At)) + '\')">' +
              mediaHtml +
              '<div style="padding:5px;font-size:11px;">' + esc(ev.Caption || ev.File_Name) + '</div></div>';
          }).join('');

          return '<div style="margin-top:14px;border:1px solid var(--gray-200);border-radius:8px;overflow:hidden;">' +
            '<div style="background:var(--navy-900);color:#fff;padding:7px 12px;font-weight:700;font-size:13px;">' + esc(c.Category_Name) + ' (' + esc(c.Indonesian_Name) + ')</div>' +
            '<div>' + (qRows || '<div style="padding:12px;color:var(--gray-400);font-size:12px;">Tidak ada detail jawaban.</div>') + '</div>' +
            '<div style="padding:10px 12px;background:var(--gray-50);">' +
            '<div style="font-size:12px;font-weight:700;margin-bottom:6px;">Dokumentasi Foto ' + esc(c.Category_Name) + ' (' + evs.length + '):</div>' +
            '<div style="display:flex;gap:10px;flex-wrap:wrap;">' + (photos || '<span style="font-size:12px;color:var(--gray-400);">Tidak ada foto.</span>') + '</div>' +
            '</div>' +
            '</div>';
        }).join('');

        var verHistHtml = (d.verificationHistory || []).map(function (v) {
          return '<div style="font-size:12px;padding:6px 0;border-bottom:1px solid var(--gray-100);">' +
            '<b>' + esc(v.Action) + '</b> oleh <b>' + esc(v.Verified_By_Name) + '</b> (' + fmtDateTime(v.Verified_At) + ') — ' + esc(v.Notes_Or_Reason) +
            '</div>';
        }).join('');

        var verifyBox = canVerify ?
          '<div style="margin-top:16px;padding:14px;border:1.5px solid var(--navy-900);border-radius:8px;background:#F8FAFC;">' +
          '<div style="font-weight:700;font-size:13.5px;margin-bottom:8px;">' + esc(verifierTitle) + '</div>' +
          '<div class="form-group"><label class="form-label">Catatan Persetujuan / Alasan Revisi (wajib jika meminta revisi)</label>' +
          '<textarea id="verifyReasonInput" class="form-control" style="min-height:66px;" placeholder="Tuliskan catatan verifikasi atau alasan revisi secara spesifik..."></textarea></div>' +
          '<div style="display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap;">' +
          '<button class="btn btn-danger" onclick="submitVerificationAction(\'' + esc(a.Assessment_ID) + '\',\'revision\')">Kembalikan untuk Revisi</button>' +
          '<button class="btn btn-success" onclick="submitVerificationAction(\'' + esc(a.Assessment_ID) + '\',\'approve\')">Setujui Penilaian</button>' +
          '</div>' +
          '</div>' : '';

        var bodyHtml =
          '<div class="form-row" style="margin-bottom:12px;font-size:13px;">' +
          '<div><b>Area:</b> ' + esc(a.Area_Name) + (a.Department_Name ? ' <span class="code-pill-soft" style="padding:1px 7px;font-size:11px;">' + esc(a.Department_Name) + '</span>' : '') + '<br><b>Lokasi / PIC:</b> ' + esc(a.Location || '-') + ' / ' + esc(a.PIC_Area || '-') + '</div>' +
          '<div><b>Penilai:</b> ' + esc(a.Auditor_Name) + '<br><b>Periode / Tanggal:</b> ' + esc(formatPeriodLabel(a.Period_Name)) + ' (' + esc(a.Assessment_Date || '-') + ')' + (a.Submitted_At ? '<br><b>Waktu Submit:</b> ' + esc(fmtDateTime(a.Submitted_At)) : '') + '</div>' +
          '</div>' +
          '<div class="kpi-grid-3" style="margin-bottom:12px;">' +
          '<div class="kpi-card accent-blue"><div class="kpi-label">Nilai Akhir</div><div class="kpi-value">' + fmtNum(a.Total_Score, 2) + '</div></div>' +
          '<div class="kpi-card"><div class="kpi-label">Grade</div><div class="kpi-value" style="font-size:20px;">' + gradeBadge(a.Grade) + '</div></div>' +
          '<div class="kpi-card"><div class="kpi-label">Status</div><div style="margin-top:6px;">' + statusBadge(a.Status) + '</div></div>' +
          '</div>' +
          '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px;margin-bottom:14px;">' + catCards + '</div>' +
          '<div style="padding:10px 12px;background:var(--gray-50);border-radius:8px;border:1px solid var(--gray-200);margin-bottom:12px;">' +
          '<b>Catatan Penilai:</b> ' + esc(a.Auditor_Notes || 'Tidak ada catatan.') +
          '</div>' +
          detailSections +
          (verHistHtml ? '<div style="margin-top:14px;"><b>Riwayat Verifikasi &amp; Revisi:</b>' + verHistHtml + '</div>' : '') +
          verifyBox;

        openModal('Detail Hasil Audit 5S — ' + a.Area_Name, bodyHtml,
          '<button class="btn btn-outline" onclick="triggerExportAssessmentPdf(\'' + esc(a.Assessment_ID) + '\')">Export PDF</button>' +
          '<button class="btn btn-primary" onclick="closeModal()">Tutup</button>', 'modal-lg'
        );
      }

      function openAssessmentDetailModal(assessmentId, allowVerify) {
        if (!APP.detailCache) APP.detailCache = {};
        if (!APP.detailImagesCache) APP.detailImagesCache = {};

        var cachedDetail = APP.detailCache[assessmentId];
        var cachedImg = APP.detailImagesCache[assessmentId];
        var detailFresh = cachedDetail && (!LIVE_STATE.syncVersion || cachedDetail.version === LIVE_STATE.syncVersion);
        var imgFresh = cachedImg && (!LIVE_STATE.syncVersion || cachedImg.version === LIVE_STATE.syncVersion);

        if (detailFresh) {
          renderAssessmentDetailModalContent(cachedDetail.data, allowVerify, imgFresh ? cachedImg.images : null);
          if (!imgFresh && (cachedDetail.data.evidence || []).length > 0) {
            loadAssessmentDetailImagesAsync(assessmentId);
          }
          return;
        }

        setLoading(true, 'Memuat detail hasil penilaian...');
        runGas('getAssessmentDetail', APP.token, assessmentId)
          .then(function (d) {
            setLoading(false);
            APP.detailCache[assessmentId] = { version: LIVE_STATE.syncVersion || '', data: d };
            renderAssessmentDetailModalContent(d, allowVerify, imgFresh ? cachedImg.images : null);
            if (!imgFresh && (d.evidence || []).length > 0) {
              loadAssessmentDetailImagesAsync(assessmentId);
            }
          })
          .catch(function (err) { setLoading(false); showToast(err.message, 'error'); });
      }

      function submitVerificationAction(assessmentId, action) {
        var reason = document.getElementById('verifyReasonInput').value.trim();
        if (action === 'revision' && !reason) {
          showToast('Alasan revisi wajib diisi sebelum mengirim permintaan revisi.', 'warning');
          return;
        }
        var msg = action === 'approve'
          ? 'Setujui hasil audit 5S ini? Status akan berubah menjadi Disetujui.'
          : 'Kirim permintaan revisi ke penilai? Penilai akan dapat memperbaiki dan mengirim ulang.';
        openConfirmModal(action === 'approve' ? 'Setujui Penilaian' : 'Minta Revisi Penilaian', msg,
          action === 'approve' ? 'Ya, Setujui' : 'Ya, Minta Revisi',
          action === 'approve' ? 'btn-success' : 'btn-danger',
          function () {
            setLoading(true, 'Memproses verifikasi...');
            runGas('verifyAssessment', APP.token, {
              Assessment_ID: assessmentId,
              Action: action,
              Notes_Or_Reason: reason
            }).then(function (res) {
              setLoading(false); closeModal();
              showToast(res.message, 'success');
              if (typeof showSubmitSuccessCheckmark === 'function') {
                showSubmitSuccessCheckmark(action === 'approve' ? 'Penilaian Disetujui' : 'Permintaan Revisi Terkirim');
              }
              APP.notifications = (APP.notifications || []).filter(function (n) { return n.assessmentId !== assessmentId; });
              APP.pageData.dhDash = null;
              APP.pageData.saDash = null;
              APP.pageData.assessments = null;
              APP.pageData.reports = null;
              APP.pageData.logs = null;
              if (APP.pageVersions) {
                delete APP.pageVersions.dhDash;
                delete APP.pageVersions.saDash;
                delete APP.pageVersions.assessments;
                delete APP.pageVersions.reports;
                delete APP.pageVersions.logs;
              }
              if (APP.detailCache) delete APP.detailCache[assessmentId];
              renderNotifications();
              renderSidebarMenu();
              if (APP.currentPage === 'dashboard' && isDeptHead()) {
                loadDeptHeadDashboard();
              } else if (APP.currentPage === 'dashboard' && isSuperAdmin()) {
                loadSuperAdminDashboard();
              } else {
                loadResultsPage(RESULTS_UI.mode);
              }
            }).catch(function (err) { setLoading(false); showToast(err.message, 'error'); });
          }
        );
      }

      function getClientPdfSig(assessmentId) {
        var detailItem = APP.detailCache && APP.detailCache[assessmentId] && APP.detailCache[assessmentId].data && APP.detailCache[assessmentId].data.assessment;
        var pools = (APP.pageData.assessments || []).concat(APP.pageData.results || []).concat(APP.pageData.auditorHistory || []).concat((APP.pageData.auditorDash && APP.pageData.auditorDash.tasks) || []);
        var item = pools.filter(function (x) { return x.Assessment_ID === assessmentId; })[0] || detailItem;
        var sig = item ? [item.Status, item.Total_Score, item.Updated_At || item.Verified_At || item.Submitted_At, item.Evidence_Count].join('|') : 'raw';
        return 'A:' + assessmentId + ':' + sig + ':' + (APP.settings.COMPANY_NAME || '') + ':' + (APP.settings.COMPANY_LOGO_URL || '').length;
      }

      function triggerExportAssessmentPdf(assessmentId) {
        if (!APP.pdfCache) APP.pdfCache = {};
        var cKey = getClientPdfSig(assessmentId);
        if (APP.pdfCache[cKey]) {
          var c = APP.pdfCache[cKey];
          downloadBase64File(c.fileName, c.mimeType, c.base64);
          showToast('Laporan PDF siap (dari cache).', 'success');
          return;
        }
        setLoading(true, 'Menyiapkan laporan PDF...');
        runGas('exportAssessmentPdf', APP.token, assessmentId)
          .then(function (res) {
            setLoading(false);
            APP.pdfCache[cKey] = res;
            downloadBase64File(res.fileName, res.mimeType, res.base64);
            showToast('Laporan PDF berhasil diunduh.', 'success');
          })
          .catch(function (err) { setLoading(false); showToast(err.message, 'error'); });
      }

      /* ============================================================================
       * SUPER ADMIN: LAPORAN DAN REKAP + EXPORT EXCEL & PDF
       * ============================================================================ */
      var REPORT_FILTERS = { year: '', month: '', period: '', department: '', areaId: '', auditorId: '', status: '' };
      function loadReportsPage() {
        var rptKey = 'reports:' + JSON.stringify(REPORT_FILTERS);
        var hasCached = !!(APP.pageData.reports && APP.pageData.reportsFilterKey === rptKey);
        if (hasCached) {
          renderReportsPage();
          if (isPageCacheFresh('reports')) return;
        } else {
          renderPageSkeleton('dashboard');
        }
        runGas('getReportsData', APP.token, REPORT_FILTERS)
          .then(function (res) {
            APP.pageData.reports = res.analytics;
            APP.pageData.reportsFilterKey = rptKey;
            markPageCacheFresh('reports');
            if (APP.currentPage === 'reports') renderReportsPage();
          })
          .catch(function (err) {
            if (!hasCached) showToast(err.message, 'error');
          });
      }

      function renderReportsPage() {
        var an = APP.pageData.reports;
        var k = an.kpis;
        var fo = an.filterOptions || {};
        var months = [
          [1, 'Januari'], [2, 'Februari'], [3, 'Maret'], [4, 'April'], [5, 'Mei'], [6, 'Juni'],
          [7, 'Juli'], [8, 'Agustus'], [9, 'September'], [10, 'Oktober'], [11, 'November'], [12, 'Desember']
        ];

        var filterHtml = '<div class="forms-table-card" style="margin-bottom:18px;">' +
          '<div class="fancy-card-header">' +
          '<div class="fancy-card-title">' + UI_ICONS.barChart + '<span>Filter Laporan &amp; Ekspor Dokumen</span></div>' +
          '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">' +
          '<button type="button" class="pill-btn" style="background:rgba(255,255,255,0.16);color:#FFFFFF;border-color:rgba(255,255,255,0.35);" onclick="REPORT_FILTERS={year:\'\',month:\'\',period:\'\',department:\'\',areaId:\'\',auditorId:\'\',status:\'\'};loadReportsPage()">Reset Filter</button>' +
          '<button type="button" class="btn" style="background:linear-gradient(135deg,#059669,#16A34A);color:#FFFFFF;border-radius:10px;padding:7px 13px;font-weight:700;" onclick="triggerExportExcel()">' + UI_ICONS.fileDoc.replace('viewBox', 'width="14" height="14" viewBox') + ' Export Excel</button>' +
          '<button type="button" class="btn" style="background:linear-gradient(135deg,#DC2626,#EF4444);color:#FFFFFF;border-radius:10px;padding:7px 13px;font-weight:700;" onclick="triggerExportSummaryPdf()">' + UI_ICONS.fileDoc.replace('viewBox', 'width="14" height="14" viewBox') + ' Export PDF Rekap</button>' +
          '</div>' +
          '</div>' +
          '<div class="card-body" style="padding:14px 16px;">' +
          '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:10px;">' +
          '<div class="filter-item" style="min-width:0;"><label>Tahun</label><select class="form-control" onchange="REPORT_FILTERS.year=this.value;loadReportsPage()">' +
          '<option value="">Semua Tahun</option>' + (fo.years || []).map(function (y) { return '<option value="' + esc(y) + '" ' + (String(REPORT_FILTERS.year) === String(y) ? 'selected' : '') + '>' + esc(y) + '</option>'; }).join('') +
          '</select></div>' +
          '<div class="filter-item" style="min-width:0;"><label>Bulan</label><select class="form-control" onchange="REPORT_FILTERS.month=this.value;loadReportsPage()">' +
          '<option value="">Semua Bulan</option>' + months.map(function (m) { return '<option value="' + m[0] + '" ' + (String(REPORT_FILTERS.month) === String(m[0]) ? 'selected' : '') + '>' + m[1] + '</option>'; }).join('') +
          '</select></div>' +
          '<div class="filter-item" style="min-width:0;"><label>Periode</label><select class="form-control" onchange="REPORT_FILTERS.period=this.value;loadReportsPage()">' +
          '<option value="">Semua Periode</option>' + (fo.periods || []).map(function (p) { return '<option value="' + esc(p) + '" ' + (REPORT_FILTERS.period === p ? 'selected' : '') + '>' + esc(p) + '</option>'; }).join('') +
          '</select></div>' +
          ((fo.departments || []).length > 0 ? '<div class="filter-item" style="min-width:0;"><label>Departemen</label><select class="form-control" onchange="REPORT_FILTERS.department=this.value;loadReportsPage()">' +
          '<option value="">Semua Departemen</option>' + (fo.departments || []).map(function (d) { return '<option value="' + esc(d) + '" ' + (REPORT_FILTERS.department === d ? 'selected' : '') + '>' + esc(d) + '</option>'; }).join('') +
          '</select></div>' : '') +
          '<div class="filter-item" style="min-width:0;"><label>Area</label><select class="form-control" onchange="REPORT_FILTERS.areaId=this.value;loadReportsPage()">' +
          '<option value="">Semua Area</option>' + APP.areas.map(function (a) { return '<option value="' + esc(a.Area_ID) + '" ' + (REPORT_FILTERS.areaId === a.Area_ID ? 'selected' : '') + '>' + esc(a.Area_Name) + '</option>'; }).join('') +
          '</select></div>' +
          '<div class="filter-item" style="min-width:0;"><label>Penilai</label><select class="form-control" onchange="REPORT_FILTERS.auditorId=this.value;loadReportsPage()">' +
          '<option value="">Semua Penilai</option>' + (fo.auditors || []).map(function (u) { return '<option value="' + esc(u.User_ID) + '" ' + (REPORT_FILTERS.auditorId === u.User_ID ? 'selected' : '') + '>' + esc(u.Name) + '</option>'; }).join('') +
          '</select></div>' +
          '<div class="filter-item" style="min-width:0;"><label>Status</label><select class="form-control" onchange="REPORT_FILTERS.status=this.value;loadReportsPage()">' +
          '<option value="">Semua Status</option>' + ['Belum Dinilai', 'Draft', 'Menunggu Verifikasi', 'Disetujui', 'Perlu Revisi'].map(function (s) { return '<option value="' + s + '" ' + (REPORT_FILTERS.status === s ? 'selected' : '') + '>' + s + '</option>'; }).join('') +
          '</select></div>' +
          '</div>' +
          '</div>' +
          '</div>';

        var areaRows = (an.areaRecap || []).map(function (a, i) {
          var scCol = a.Avg_Score >= 90 ? '#059669' : (a.Avg_Score >= 80 ? '#1D4ED8' : (a.Avg_Score >= 70 ? '#D97706' : '#DC2626'));
          return '<tr><td style="text-align:center;"><span class="rank-num ' + (i < 3 ? 'top' : '') + '">' + (i + 1) + '</span></td>' +
            '<td><b>' + esc(a.Area_Name) + '</b>' + (a.Location ? '<div style="font-size:11px;color:#64748B;">' + esc(a.Location) + '</div>' : '') + '</td>' +
            '<td style="text-align:center;">' + a.Audit_Count + '</td>' +
            '<td style="text-align:center;">' + fmtNum(a.Seiri, 1) + '</td><td style="text-align:center;">' + fmtNum(a.Seiton, 1) + '</td><td style="text-align:center;">' + fmtNum(a.Seiso, 1) + '</td><td style="text-align:center;">' + fmtNum(a.Seiketsu, 1) + '</td><td style="text-align:center;">' + fmtNum(a.Shitsuke, 1) + '</td>' +
            '<td style="text-align:center;font-weight:800;color:' + scCol + ';">' + fmtNum(a.Avg_Score, 2) + '</td><td>' + gradeBadge(a.Grade) + '</td></tr>';
        }).join('');

        var periodRows = (an.periodComparison || []).map(function (p) {
          return '<tr><td><b>' + esc(p.Period_Name) + '</b></td><td style="text-align:center;">' + p.Audit_Count + '</td><td style="text-align:right;font-weight:800;color:#1D4ED8;">' + fmtNum(p.Avg_Score, 2) + '</td></tr>';
        }).join('');

        document.getElementById('pageContent').innerHTML =
          '<div class="forms-showcase-wrap" style="padding-bottom:34px;">' +
          filterHtml +
          '<div class="kpi-grid">' +
          renderWaveKpiCard('blue', 'Total Audit', k.totalAudits, 'Sesuai filter aktif', UI_ICONS.clipboard, UI_ICONS.calendar) +
          renderWaveKpiCard('emerald', 'Penyelesaian Audit', fmtNum(k.completionRate, 1) + '%', k.completedAudits + ' disetujui', UI_ICONS.checkCircle, UI_ICONS.award) +
          renderWaveKpiCard('cyan', 'Rata-rata Nilai 5S', fmtNum(k.avgScore, 2), 'Skala 0 – 100', UI_ICONS.star, UI_ICONS.trendUp) +
          renderWaveKpiCard('red', 'Area < ' + k.improvementThreshold, '<span style="color:#DC2626;">' + k.areasNeedImprovement + '</span>', 'Perlu improvement', UI_ICONS.alert, UI_ICONS.alert) +
          '</div>' +
          '<div class="grid-2">' +
          renderFancyCard('Tren Nilai Bulanan', UI_ICONS.trendUp, renderLineChartSvg(an.monthlyTrend, 'reportsMonth'), 'blue') +
          renderFancyCard('Perbandingan Antarperiode & Kategori', UI_ICONS.pie,
            renderCategoryProgressBars(an.categoryComparison, true) +
            '<div class="dash-grid-table-wrap" style="margin-top:12px;"><table class="dash-grid-table"><thead><tr><th>Periode</th><th style="text-align:center;">Audit</th><th style="text-align:right;">Rata-rata</th></tr></thead><tbody>' +
            (periodRows || '<tr><td colspan="3" style="text-align:center;padding:14px;">Belum ada data periode.</td></tr>') + '</tbody></table></div>', 'indigo') +
          '</div>' +
          '<div class="forms-table-card">' +
          '<div class="fancy-card-header"><div class="fancy-card-title">' + UI_ICONS.award + '<span>Ranking &amp; Rekap Nilai per Area (Tertinggi → Terendah)</span></div></div>' +
          '<div class="table-wrap"><table class="forms-blue-table"><thead><tr><th style="text-align:center;">Rank</th><th>Area</th><th style="text-align:center;">Audit</th><th style="text-align:center;">Seiri</th><th style="text-align:center;">Seiton</th><th style="text-align:center;">Seiso</th><th style="text-align:center;">Seiketsu</th><th style="text-align:center;">Shitsuke</th><th style="text-align:center;">Rata-rata</th><th>Grade</th></tr></thead><tbody>' +
          (areaRows || '<tr><td colspan="10" style="text-align:center;padding:24px;">Tidak ada data.</td></tr>') + '</tbody></table></div>' +
          '</div>' +
          '</div>';
      }

      function triggerExportExcel() {
        setLoading(true, 'Membuat file Excel rekap 5S...');
        runGas('exportReportsExcel', APP.token, REPORT_FILTERS)
          .then(function (res) {
            setLoading(false);
            downloadBase64File(res.fileName, res.mimeType, res.base64);
            showToast('File Excel berhasil diunduh.', 'success');
          })
          .catch(function (err) { setLoading(false); showToast(err.message, 'error'); });
      }

      function triggerExportSummaryPdf() {
        if (!APP.pdfCache) APP.pdfCache = {};
        var k = (APP.pageData.reports && APP.pageData.reports.kpis) || {};
        var sKey = 'S:' + ((APP.user && APP.user.User_ID) || '') + ':' + JSON.stringify(REPORT_FILTERS) + ':' + (k.totalAudits || 0) + ':' + (k.completedAudits || 0) + ':' + (k.avgScore || 0) + ':' + (APP.settings.COMPANY_NAME || '') + ':' + (APP.settings.COMPANY_LOGO_URL || '').length;
        if (APP.pdfCache[sKey]) {
          var c = APP.pdfCache[sKey];
          downloadBase64File(c.fileName, c.mimeType, c.base64);
          showToast('Laporan PDF rekap siap (dari cache).', 'success');
          return;
        }
        setLoading(true, 'Membuat laporan rekap PDF...');
        runGas('exportSummaryPdf', APP.token, REPORT_FILTERS)
          .then(function (res) {
            setLoading(false);
            APP.pdfCache[sKey] = res;
            downloadBase64File(res.fileName, res.mimeType, res.base64);
            showToast('Laporan PDF rekap berhasil diunduh.', 'success');
          })
          .catch(function (err) { setLoading(false); showToast(err.message, 'error'); });
      }

      /* ============================================================================
       * SUPER ADMIN: ACTIVITY LOG & PENGATURAN SISTEM
       * ============================================================================ */
      var LOG_UI = { search: '', activityType: '', page: 1 };
      function loadActivityLogPage() {
        var hasCached = !!APP.pageData.logs;
        if (hasCached) {
          renderActivityLogPage();
          if (isPageCacheFresh('logs')) return;
        } else {
          renderPageSkeleton('table');
        }
        runGas('getActivityLogs', APP.token, {})
          .then(function (res) {
            APP.pageData.logs = res.logs || [];
            APP.pageData.logTypes = res.activityTypes || [];
            markPageCacheFresh('logs');
            if (APP.currentPage === 'activity-log') renderActivityLogPage();
          })
          .catch(function (err) {
            if (!hasCached) showToast(err.message, 'error');
          });
      }

      function renderActivityLogPage() {
        var list = (APP.pageData.logs || []).filter(function (l) {
          if (LOG_UI.activityType && l.Activity_Type !== LOG_UI.activityType) return false;
          if (LOG_UI.search) {
            var q = LOG_UI.search.toLowerCase();
            if ((l.User_Name + ' ' + l.Activity_Type + ' ' + l.Details).toLowerCase().indexOf(q) === -1) return false;
          }
          return true;
        });
        var pg = paginateArray(list, LOG_UI.page, 15);
        var rows = pg.items.map(function (l) {
          return '<tr>' +
            '<td style="white-space:nowrap;font-size:12px;">' + fmtDateTime(l.Timestamp) + '</td>' +
            '<td><b>' + esc(l.User_Name) + '</b><div style="font-size:11px;color:var(--gray-500);">' + esc(l.Role) + '</div></td>' +
            '<td><span class="badge badge-gray">' + esc(l.Activity_Type) + '</span></td>' +
            '<td>' + esc(l.Details) + '</td>' +
            '</tr>';
        }).join('');

        var icSearch = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>';
        document.getElementById('pageContent').innerHTML =
          '<div class="forms-showcase-wrap" style="padding-bottom:34px;">' +
          '<div class="blue-filter-card">' +
          '<div class="bfc-field" style="flex:1.6;">' +
          '<div class="bfc-icon">' + icSearch + '</div>' +
          '<div class="bfc-input-wrap"><label class="bfc-label">Cari Log</label>' +
          '<input type="text" class="bfc-control" value="' + esc(LOG_UI.search) + '" placeholder="Cari user atau detail aktivitas..." oninput="LOG_UI.search=this.value;LOG_UI.page=1;renderActivityLogPage()"></div>' +
          '</div>' +
          '<div class="bfc-divider"></div>' +
          '<div class="bfc-field">' +
          '<div class="bfc-icon" style="background:#EFF6FF;color:#1D4ED8;box-shadow:none;border:1px solid #BFDBFE;">' + MENU_ICONS.log.replace('viewBox', 'width="17" height="17" viewBox') + '</div>' +
          '<div class="bfc-input-wrap"><label class="bfc-label">Jenis Aktivitas</label>' +
          '<select class="bfc-control" onchange="LOG_UI.activityType=this.value;LOG_UI.page=1;renderActivityLogPage()">' +
          '<option value="">Semua Aktivitas</option>' + (APP.pageData.logTypes || []).map(function (t) { return '<option value="' + esc(t) + '" ' + (LOG_UI.activityType === t ? 'selected' : '') + '>' + esc(t) + '</option>'; }).join('') +
          '</select></div>' +
          '</div>' +
          '</div>' +
          '<div class="forms-table-card"><div class="table-wrap"><table class="forms-blue-table"><thead><tr>' +
          '<th>Waktu</th><th>Pengguna</th><th>Jenis Aktivitas</th><th>Detail</th>' +
          '</tr></thead><tbody>' +
          (rows || '<tr><td colspan="4" style="text-align:center;padding:24px;">Belum ada log aktivitas.</td></tr>') +
          '</tbody></table></div>' + renderPaginationFooter(pg, 'gotoLogPage') + '</div>' +
          '</div>';
      }
      function gotoLogPage(p) { LOG_UI.page = p; renderActivityLogPage(); }

      function loadSettingsPage() {
        var hasCached = !!APP.pageData.sysSettings;
        if (hasCached) {
          renderSettingsPage();
          if (isPageCacheFresh('settings')) return;
        } else {
          renderPageSkeleton('cards');
        }
        runGas('getSystemSettings', APP.token)
          .then(function (res) {
            APP.pageData.sysSettings = res.settings || {};
            APP.pageData.gradeSettings = res.grades || [];
            markPageCacheFresh('settings');
            if (APP.currentPage === 'settings') renderSettingsPage();
          })
          .catch(function (err) {
            if (!hasCached) showToast(err.message, 'error');
          });
      }

      function renderSettingsPage() {
        var st = APP.pageData.sysSettings || {};
        var grades = APP.pageData.gradeSettings || [];

        var gradeRows = grades.map(function (g, idx) {
          return '<tr>' +
            '<td><input class="form-control" value="' + esc(g.Grade_Name) + '" onchange="APP.pageData.gradeSettings[' + idx + '].Grade_Name=this.value"></td>' +
            '<td><input type="number" step="0.01" class="form-control" style="width:92px;" value="' + g.Min_Score + '" onchange="APP.pageData.gradeSettings[' + idx + '].Min_Score=Number(this.value)"></td>' +
            '<td><input type="number" step="0.01" class="form-control" style="width:92px;" value="' + g.Max_Score + '" onchange="APP.pageData.gradeSettings[' + idx + '].Max_Score=Number(this.value)"></td>' +
            '<td><input type="color" class="form-control" style="width:54px;height:36px;padding:3px;" value="' + esc(g.Color_Hex || '#1E293B') + '" onchange="APP.pageData.gradeSettings[' + idx + '].Color_Hex=this.value"></td>' +
            '<td><input class="form-control" value="' + esc(g.Description || '') + '" onchange="APP.pageData.gradeSettings[' + idx + '].Description=this.value"></td>' +
            '<td><select class="form-control" onchange="APP.pageData.gradeSettings[' + idx + '].Is_Active=(this.value===\'true\')">' +
            '<option value="true" ' + (g.Is_Active ? 'selected' : '') + '>Aktif</option><option value="false" ' + (!g.Is_Active ? 'selected' : '') + '>Nonaktif</option>' +
            '</select></td>' +
            '</tr>';
        }).join('');

        var logoSrc = String(st.COMPANY_LOGO_URL || '').trim();
        var defaultLogoSvg = '<svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true">' +
          '<rect width="64" height="64" rx="32" fill="#DBEAFE"/>' +
          '<rect x="16" y="18" width="32" height="28" rx="4" fill="#1D4ED8"/>' +
          '<path d="M22 46V26h20v20" fill="#2563EB"/>' +
          '<rect x="26" y="28" width="4" height="4" rx="1" fill="#FFFFFF"/><rect x="34" y="28" width="4" height="4" rx="1" fill="#FFFFFF"/>' +
          '<rect x="26" y="36" width="4" height="4" rx="1" fill="#FFFFFF"/><rect x="34" y="36" width="4" height="4" rx="1" fill="#FFFFFF"/>' +
          '</svg>';

        document.getElementById('pageContent').innerHTML =
          '<div class="forms-showcase-wrap" style="padding-bottom:34px;">' +
          '<div class="grid-2">' +
          '<div class="forms-table-card"><div class="fancy-card-header"><div class="fancy-card-title">' + MENU_ICONS.settings.replace('viewBox', 'width="17" height="17" viewBox') + '<span>Identitas Perusahaan &amp; Sistem</span></div></div>' +
          '<div class="card-body">' +
          '<div class="form-group">' +
          '<div class="avatar-upload-card">' +
          '<div style="display:flex;align-items:center;gap:14px;min-width:0;flex:1;">' +
          '<label for="stLogoFile" class="avatar-picker-wrap" title="Pilih atau ganti logo perusahaan">' +
          '<div id="stLogoCirclePreview" class="avatar-picker-frame" style="width:72px;height:72px;background:#FFFFFF;">' +
          (logoSrc ? '<img src="' + esc(logoSrc) + '" alt="Logo Perusahaan" style="object-fit:contain;padding:4px;">' : defaultLogoSvg) +
          '</div>' +
          '<span class="avatar-cam-badge">' + UI_ICONS.camera.replace('width="16" height="16"', 'width="14" height="14"') + '</span>' +
          '</label>' +
          '<div style="min-width:0;">' +
          '<div style="font-weight:700;font-size:13.5px;color:#0F172A;">Logo Perusahaan</div>' +
          '<div id="stLogoStatus" style="font-size:12px;color:#64748B;margin-top:2px;">' + (logoSrc ? '<span style="color:#15803D;font-weight:600;">Logo terpasang</span> • Klik kamera untuk mengganti' : 'Klik gambar atau ikon kamera (Maks 120 KB)') + '</div>' +
          '</div>' +
          '</div>' +
          '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">' +
          '<label for="stLogoFile" class="avatar-cam-btn">' + UI_ICONS.camera + '<span>' + (logoSrc ? 'Ganti Logo' : 'Pilih Logo') + '</span></label>' +
          (logoSrc ? '<button type="button" class="pill-btn pill-btn-rose" onclick="clearSettingsLogo()">Hapus</button>' : '') +
          '</div>' +
          '<input type="file" id="stLogoFile" accept="image/*" style="display:none;" onchange="handleLogoUpload(event)">' +
          '<input type="hidden" id="stLogo" value="' + esc(logoSrc) + '">' +
          '</div>' +
          '</div>' +
          '<div class="form-group"><label class="form-label">Judul Aplikasi</label><input id="stAppTitle" class="form-control" value="' + esc(st.APP_TITLE || '') + '"></div>' +
          '<div class="form-group"><label class="form-label">Nama Perusahaan</label><input id="stCompany" class="form-control" value="' + esc(st.COMPANY_NAME || '') + '"></div>' +
          '<div class="form-group"><label class="form-label">Nama Developer (Teks Footer)</label><input id="stDeveloper" class="form-control" value="' + esc(st.DEVELOPER_NAME || 'GA-EHS Purwakarta') + '" placeholder="Contoh: GA-EHS Purwakarta"></div>' +
          '<div class="form-row">' +
          '<div class="form-group"><label class="form-label">Timeout Sesi (Menit)</label><input type="number" id="stTimeout" class="form-control" value="' + esc(st.SESSION_TIMEOUT_MINUTES || '480') + '"></div>' +
          '<div class="form-group"><label class="form-label">Batas Nilai Improvement</label><input type="number" id="stThreshold" class="form-control" value="' + esc(st.IMPROVEMENT_THRESHOLD || '80') + '"></div>' +
          '</div>' +
          '<button class="btn btn-blue-solid" onclick="saveSystemSettingsNow()">Simpan Pengaturan Sistem</button>' +
          '</div></div>' +
          '<div class="forms-table-card"><div class="fancy-card-header"><div class="fancy-card-title">' + UI_ICONS.checkCircle + '<span>Diagnostik Struktur Database &amp; Drive</span></div>' +
          '<button class="btn btn-outline btn-sm" style="background:rgba(255,255,255,0.16);color:#fff;border-color:rgba(255,255,255,0.35);" onclick="runDiagnosticsNow()">Jalankan Pemeriksaan</button></div>' +
          '<div class="card-body" id="diagResultBox"><p style="color:var(--gray-500);font-size:13px;">Klik "Jalankan Pemeriksaan" untuk memvalidasi kelengkapan 16 sheet Spreadsheet, folder Google Drive <code>5S_AUDIT_DOCUMENTATION</code>, dan konfigurasi inti.</p></div>' +
          '</div>' +
          '</div>' +
          '<div class="forms-table-card" style="margin-bottom:18px;"><div class="fancy-card-header"><div class="fancy-card-title">' + UI_ICONS.image + '<span>Pengaturan Authorized Google Drive Folders</span></div>' +
          '<button class="btn btn-outline btn-sm" style="background:#2563EB;color:#fff;border-color:#60A5FA;" onclick="saveAuthorizedGDriveNow()">Simpan Authorized GDrive</button></div>' +
          '<div class="card-body">' +
          '<div class="alert-banner alert-info" style="font-size:12.5px;">Upload dokumentasi foto &amp; foto profil hanya diizinkan masuk ke Folder Google Drive yang terotorisasi di bawah ini (bisa diisi Link Folder Google Drive atau Folder ID).</div>' +
          '<div class="form-row">' +
          '<div class="form-group"><label class="form-label">Folder Foto Profil (User Avatar)</label><input id="gdProfile" class="form-control" value="' + esc(st.GDRIVE_FOLDER_PROFILE || '') + '"></div>' +
          '<div class="form-group"><label class="form-label">Folder Dokumentasi Seiri (Ringkas)</label><input id="gdSeiri" class="form-control" value="' + esc(st.GDRIVE_FOLDER_SEIRI || '') + '"></div>' +
          '</div>' +
          '<div class="form-row">' +
          '<div class="form-group"><label class="form-label">Folder Dokumentasi Seiton (Rapi)</label><input id="gdSeiton" class="form-control" value="' + esc(st.GDRIVE_FOLDER_SEITON || '') + '"></div>' +
          '<div class="form-group"><label class="form-label">Folder Dokumentasi Seiso (Resik)</label><input id="gdSeiso" class="form-control" value="' + esc(st.GDRIVE_FOLDER_SEISO || '') + '"></div>' +
          '</div>' +
          '<div class="form-row">' +
          '<div class="form-group"><label class="form-label">Folder Dokumentasi Seiketsu (Rawat)</label><input id="gdSeiketsu" class="form-control" value="' + esc(st.GDRIVE_FOLDER_SEIKETSU || '') + '"></div>' +
          '<div class="form-group"><label class="form-label">Folder Dokumentasi Shitsuke (Rajin)</label><input id="gdShitsuke" class="form-control" value="' + esc(st.GDRIVE_FOLDER_SHITSUKE || '') + '"></div>' +
          '</div>' +
          '<div class="form-row">' +
          '<div class="form-group"><label class="form-label">Email Google Terotorisasi (Viewer Privat, pisahkan koma)</label><input id="gdEmails" class="form-control" value="' + esc(st.AUTHORIZED_GDRIVE_EMAILS || '') + '" placeholder="auditor1@company.com, admin@company.com"></div>' +
          '<div class="form-group"><label class="form-label">Mode Strict Authorized GDrive</label><select id="gdStrict" class="form-control">' +
          '<option value="TRUE" ' + (String(st.AUTHORIZED_GDRIVE_STRICT || 'TRUE').toUpperCase() !== 'FALSE' ? 'selected' : '') + '>Aktif (Tolak jika folder tidak terotorisasi)</option>' +
          '<option value="FALSE" ' + (String(st.AUTHORIZED_GDRIVE_STRICT || 'TRUE').toUpperCase() === 'FALSE' ? 'selected' : '') + '>Fallback ke folder utama jika gagal</option>' +
          '</select></div>' +
          '</div>' +
          '</div>' +
          '</div>' +
          '<div class="forms-table-card"><div class="card-header" style="background:#FFFFFF;"><div class="card-title">' + UI_ICONS.award + '<span>Pengaturan Kategori Grade Penilaian 5S</span></div>' +
          '<button class="btn btn-blue-solid" onclick="saveGradesNow()">Simpan Pengaturan Grade</button></div>' +
          '<div class="table-wrap"><table class="forms-blue-table"><thead><tr><th>Nama Grade</th><th>Min Nilai</th><th>Maks Nilai</th><th>Warna</th><th>Keterangan</th><th>Status</th></tr></thead><tbody>' + gradeRows + '</tbody></table></div>' +
          '</div>' +
          '</div>';
      }

      function syncSettingsLogoPreview(val) {
        var wrap = document.getElementById('stLogoCirclePreview');
        var st = document.getElementById('stLogoStatus');
        var v = String(val || '').trim();
        if (wrap) {
          if (v) {
            wrap.innerHTML = '<img src="' + esc(v) + '" alt="Logo Perusahaan" style="object-fit:contain;padding:4px;">';
          } else {
            wrap.innerHTML = '<svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true">' +
              '<rect width="64" height="64" rx="32" fill="#DBEAFE"/>' +
              '<rect x="16" y="18" width="32" height="28" rx="4" fill="#1D4ED8"/>' +
              '<path d="M22 46V26h20v20" fill="#2563EB"/>' +
              '<rect x="26" y="28" width="4" height="4" rx="1" fill="#FFFFFF"/><rect x="34" y="28" width="4" height="4" rx="1" fill="#FFFFFF"/>' +
              '<rect x="26" y="36" width="4" height="4" rx="1" fill="#FFFFFF"/><rect x="34" y="36" width="4" height="4" rx="1" fill="#FFFFFF"/>' +
              '</svg>';
          }
        }
        if (st) {
          st.innerHTML = v
            ? '<span style="color:#15803D;font-weight:600;">Logo siap disimpan</span> • Klik "Simpan Pengaturan Sistem"'
            : 'Klik gambar atau ikon kamera (Maks 120 KB)';
        }
      }

      function clearSettingsLogo() {
        var inp = document.getElementById('stLogo');
        if (inp) inp.value = '';
        syncSettingsLogoPreview('');
      }

      function handleLogoUpload(e) {
        var file = e.target.files[0];
        e.target.value = '';
        if (!file) return;
        var reader = new FileReader();
        reader.onload = function (ev) {
          var rawUrl = ev.target.result;
          if (rawUrl.length <= 45000) {
            document.getElementById('stLogo').value = rawUrl;
            syncSettingsLogoPreview(rawUrl);
            return;
          }
          var img = new Image();
          img.onload = function () {
            var maxDim = 200;
            var w = img.width || maxDim;
            var h = img.height || maxDim;
            if (w > maxDim || h > maxDim) {
              var r = Math.min(maxDim / w, maxDim / h);
              w = Math.max(1, Math.round(w * r));
              h = Math.max(1, Math.round(h * r));
            }
            var canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            canvas.getContext('2d').drawImage(img, 0, 0, w, h);
            var outUrl = canvas.toDataURL(file.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.85);
            if (outUrl.length > 48000) outUrl = canvas.toDataURL('image/jpeg', 0.78);
            document.getElementById('stLogo').value = outUrl;
            syncSettingsLogoPreview(outUrl);
          };
          img.onerror = function () {
            showToast('Ukuran logo terlalu besar. Pilih gambar lebih kecil.', 'warning');
          };
          img.src = rawUrl;
        };
        reader.readAsDataURL(file);
      }

      function saveSystemSettingsNow() {
        setLoading(true, 'Menyimpan pengaturan sistem...');
        runGas('saveSystemSettings', APP.token, {
          APP_TITLE: document.getElementById('stAppTitle').value.trim(),
          COMPANY_NAME: document.getElementById('stCompany').value.trim(),
          COMPANY_LOGO_URL: document.getElementById('stLogo').value.trim(),
          DEVELOPER_NAME: document.getElementById('stDeveloper').value.trim() || 'GA-EHS Purwakarta',
          SESSION_TIMEOUT_MINUTES: document.getElementById('stTimeout').value,
          IMPROVEMENT_THRESHOLD: document.getElementById('stThreshold').value
        }).then(function (res) {
          setLoading(false);
          APP.pageData.sysSettings = res.settings;
          APP.settings.APP_TITLE = res.settings.APP_TITLE;
          APP.settings.COMPANY_NAME = res.settings.COMPANY_NAME;
          APP.settings.COMPANY_LOGO_URL = res.settings.COMPANY_LOGO_URL;
          APP.settings.DEVELOPER_NAME = res.settings.DEVELOPER_NAME || 'GA-EHS Purwakarta';
          APP.settings.IMPROVEMENT_THRESHOLD = Number(res.settings.IMPROVEMENT_THRESHOLD || 80);
          renderShellChrome();
          showToast('Pengaturan sistem disimpan.', 'success');
        }).catch(function (err) { setLoading(false); showToast(err.message, 'error'); });
      }

      function saveAuthorizedGDriveNow() {
        setLoading(true, 'Menyimpan konfigurasi Authorized GDrive...');
        runGas('saveSystemSettings', APP.token, {
          GDRIVE_FOLDER_PROFILE: document.getElementById('gdProfile').value.trim(),
          GDRIVE_FOLDER_SEIRI: document.getElementById('gdSeiri').value.trim(),
          GDRIVE_FOLDER_SEITON: document.getElementById('gdSeiton').value.trim(),
          GDRIVE_FOLDER_SEISO: document.getElementById('gdSeiso').value.trim(),
          GDRIVE_FOLDER_SEIKETSU: document.getElementById('gdSeiketsu').value.trim(),
          GDRIVE_FOLDER_SHITSUKE: document.getElementById('gdShitsuke').value.trim(),
          AUTHORIZED_GDRIVE_EMAILS: document.getElementById('gdEmails').value.trim(),
          AUTHORIZED_GDRIVE_STRICT: document.getElementById('gdStrict').value
        }).then(function (res) {
          setLoading(false);
          APP.pageData.sysSettings = res.settings;
          renderSettingsPage();
          showToast('Konfigurasi Authorized Google Drive disimpan. Jalankan pemeriksaan diagnostik untuk memverifikasi akses.', 'success');
        }).catch(function (err) { setLoading(false); showToast(err.message, 'error'); });
      }

      function saveGradesNow() {
        setLoading(true, 'Menyimpan grade penilaian...');
        runGas('saveGradeSettings', APP.token, APP.pageData.gradeSettings)
          .then(function (res) {
            setLoading(false);
            APP.pageData.gradeSettings = res.grades;
            APP.grades = res.grades;
            showToast('Pengaturan grade berhasil disimpan.', 'success');
            renderSettingsPage();
          })
          .catch(function (err) { setLoading(false); showToast(err.message, 'error'); });
      }

      function runDiagnosticsNow() {
        setLoading(true, 'Memeriksa struktur database & Google Drive...');
        runGas('runSystemDiagnostics', APP.token).then(function (res) {
          setLoading(false);
          var v = res.validation;
          var c = res.configuration;
          var authList = (c.authorizedGDrive || []).map(function (g) {
            return '<div style="display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px solid var(--gray-100);">' +
              '<span>' + esc(g.label) + ' (<code>' + esc(g.folderId) + '</code>)</span>' +
              (g.authorized ? '<span class="badge badge-green">Terotorisasi (' + esc(g.folderName) + ')</span>' : '<span class="badge badge-red">Gagal Akses</span>') +
              '</div>';
          }).join('');
          var box = document.getElementById('diagResultBox');
          box.innerHTML =
            '<div class="alert-banner ' + (v.valid && c.complete ? 'alert-success' : 'alert-warning') + '">' +
            '<b>Status: ' + (v.valid && c.complete ? 'SEHAT &amp; TEROTORISASI' : 'PERLU PERHATIAN') + '</b></div>' +
            '<div style="font-size:12.5px;line-height:1.7;margin-bottom:8px;">' +
            '<div>• Sheet Valid: <b>' + v.sheets.filter(function (s) { return s.exists; }).length + ' / ' + v.totalRequiredSheets + '</b></div>' +
            '<div>• Kategori 5S: <b>' + c.categoriesCount + '</b> • Aturan Dokumentasi: <b>' + c.docSettingsCount + '</b> • Grade: <b>' + c.gradesCount + '</b></div>' +
            '</div>' +
            '<div style="font-size:12px;"><b>Status Authorized Google Drive:</b>' + authList + '</div>';
        }).catch(function (err) { setLoading(false); showToast(err.message, 'error'); });
      }

      /* ============================================================================
       * PROFIL AKUN (SEMUA ROLE)
       * ============================================================================ */
      function renderProfilePage() {
        var u = APP.user;
        var avatarSrc = getAvatarSrcFromUser(u);
        var isGdrive = u.Avatar_URL && u.Avatar_URL.indexOf('gdrive://') === 0;
        document.getElementById('pageContent').innerHTML =
          '<div class="forms-showcase-wrap" style="padding-bottom:34px;">' +
          '<div class="grid-2">' +
          '<div class="forms-table-card"><div class="fancy-card-header"><div class="fancy-card-title">' + MENU_ICONS.profile.replace('viewBox', 'width="17" height="17" viewBox') + '<span>Informasi Profil Akun</span></div></div>' +
          '<div class="card-body">' +
          '<div style="display:flex;align-items:center;gap:16px;margin-bottom:16px;padding:14px;background:#F8FBFF;border:1px solid #DBEAFE;border-radius:14px;flex-wrap:wrap;">' +
          '<label for="pfAvatarFile" class="avatar-picker-wrap" title="Klik untuk mengunggah foto profil ke Authorized GDrive">' +
          '<div class="avatar-picker-frame" style="width:78px;height:78px;">' +
          (avatarSrc ? '<img src="' + esc(avatarSrc) + '" alt="Avatar">' : getDefaultAvatarSvg()) +
          '</div>' +
          '<span class="avatar-cam-badge">' + UI_ICONS.camera.replace('width="16" height="16"', 'width="14" height="14"') + '</span>' +
          '</label>' +
          '<div style="min-width:0;flex:1;">' +
          '<div style="font-weight:800;font-size:15.5px;color:#0F172A;">' + esc(u.Name) + '</div>' +
          '<div style="font-size:12px;color:#64748B;">@' + esc(u.Username) + ' • ' + esc(u.Role) + (u.Job_Title ? ' • ' + esc(u.Job_Title) : '') + '</div>' +
          (u.Department_Name ? '<div style="font-size:11.5px;color:#0F766E;font-weight:700;margin-top:2px;">Departemen: ' + esc(u.Department_Name) + '</div>' : '') +
          '<div style="margin-top:6px;">' +
          (isGdrive
            ? '<span class="status-pill-soft active" style="padding:3px 9px;font-size:11px;">Foto tersimpan di Authorized GDrive</span>'
            : '<span style="font-size:11.5px;color:#2563EB;font-weight:600;">Klik foto atau ikon kamera untuk upload ke Authorized GDrive</span>') +
          '</div>' +
          '</div>' +
          '<input type="file" id="pfAvatarFile" accept="image/*" style="display:none;" onchange="handleAvatarUpload(event)">' +
          '<input type="hidden" id="pfAvatar" value="' + esc(u.Avatar_URL || '') + '">' +
          '</div>' +
          (isDeptHead() ? '<div style="margin-bottom:12px;padding:10px 12px;background:#F0FDFA;border:1px solid #99F6E4;border-radius:10px;font-size:12px;color:#115E59;">' +
            '<b>Wilayah Tanggung Jawab (' + (APP.areas || []).length + ' Area):</b> ' +
            ((APP.areas || []).length ? esc((APP.areas || []).map(function (ar) { return ar.Area_Name; }).join(', ')) : 'Belum ditetapkan oleh Super Admin Utama.') +
            '<div style="font-size:11px;color:#0F766E;margin-top:3px;">Role, departemen, dan area tanggung jawab hanya dapat diubah oleh Super Admin Utama.</div></div>' : '') +
          '<div class="form-group"><label class="form-label">Nama Lengkap *</label><input id="pfName" class="form-control" value="' + esc(u.Name) + '"></div>' +
          '<div class="form-group"><label class="form-label">Email</label><input id="pfEmail" type="email" class="form-control" value="' + esc(u.Email || '') + '"></div>' +
          '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">' +
          '<button type="button" class="btn btn-blue-solid" onclick="saveProfileNow()">Simpan Profil</button>' +
          '<button type="button" class="pill-btn pill-btn-rose" style="padding:9px 14px;" onclick="onMenuClick(\'logout\')">' + MENU_ICONS.logout.replace('viewBox', 'width="15" height="15" viewBox') + ' Keluar Akun</button>' +
          '</div>' +
          '</div></div>' +
          '<div class="forms-table-card"><div class="fancy-card-header"><div class="fancy-card-title">' + MENU_ICONS.verify.replace('viewBox', 'width="17" height="17" viewBox') + '<span>Ubah Password Akun</span></div></div>' +
          '<div class="card-body">' +
          '<div class="form-group"><label class="form-label">Password Saat Ini *</label><input id="cpCurrent" type="password" class="form-control"></div>' +
          '<div class="form-group"><label class="form-label">Password Baru *</label><input id="cpNew" type="password" class="form-control" placeholder="Minimal 6 karakter"></div>' +
          '<div class="form-group"><label class="form-label">Konfirmasi Password Baru *</label><input id="cpConfirm" type="password" class="form-control"></div>' +
          '<button type="button" class="btn btn-danger" style="border-radius:10px;padding:10px 18px;" onclick="changePasswordNow()">Ubah Password</button>' +
          '</div></div>' +
          '</div>' +
          '</div>';
      }

      function handleAvatarUpload(e) {
        var file = e.target.files[0];
        e.target.value = '';
        if (!file) return;
        readAvatarImageCompressed(file, function (imgData) {
          setLoading(true, 'Mengunggah foto profil ke Authorized Google Drive...');
          runGas('uploadProfilePhoto', APP.token, {
            File_Name: imgData.File_Name,
            Mime_Type: imgData.Mime_Type,
            Base64_Data: imgData.Base64_Data
          }).then(function (res) {
            setLoading(false);
            APP.user = res.user;
            renderShellChrome();
            renderProfilePage();
            showToast(res.message, 'success');
          }).catch(function (err) {
            setLoading(false);
            showToast(err.message, 'error');
          });
        });
      }

      function saveProfileNow() {
        setLoading(true, 'Menyimpan profil...');
        runGas('updateOwnProfile', APP.token, {
          Name: document.getElementById('pfName').value.trim(),
          Email: document.getElementById('pfEmail').value.trim(),
          Avatar_URL: document.getElementById('pfAvatar').value.trim()
        }).then(function (res) {
          setLoading(false);
          APP.user = res.user;
          renderShellChrome();
          showToast(res.message, 'success');
        }).catch(function (err) { setLoading(false); showToast(err.message, 'error'); });
      }

      function changePasswordNow() {
        var curr = document.getElementById('cpCurrent').value;
        var next = document.getElementById('cpNew').value;
        var conf = document.getElementById('cpConfirm').value;
        if (next !== conf) { showToast('Konfirmasi password baru tidak cocok.', 'warning'); return; }
        setLoading(true, 'Memperbarui password...');
        runGas('changeOwnPassword', APP.token, curr, next)
          .then(function (res) {
            setLoading(false);
            document.getElementById('cpCurrent').value = '';
            document.getElementById('cpNew').value = '';
            document.getElementById('cpConfirm').value = '';
            showToast(res.message, 'success');
          })
          .catch(function (err) { setLoading(false); showToast(err.message, 'error'); });
      }