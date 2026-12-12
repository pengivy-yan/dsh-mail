window.__ModuleLoader__.load({
  id: '@local/dsh-mail',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useRef, useState } = React

    const PRESETS = {
      '163': { label: '网易 163', imap: { host: 'imap.163.com', port: 993, secure: true }, smtp: { host: 'smtp.163.com', port: 465, secure: true } },
      '126': { label: '网易 126', imap: { host: 'imap.126.com', port: 993, secure: true }, smtp: { host: 'smtp.126.com', port: 465, secure: true } },
      qq: { label: 'QQ 邮箱', imap: { host: 'imap.qq.com', port: 993, secure: true }, smtp: { host: 'smtp.qq.com', port: 465, secure: true } },
      gmail: { label: 'Gmail（Google 网页登录）', imap: { host: 'imap.gmail.com', port: 993, secure: true }, smtp: { host: 'smtp.gmail.com', port: 465, secure: true } },
      outlook: { label: 'Outlook（Microsoft 网页登录）', imap: { host: 'outlook.office365.com', port: 993, secure: true }, smtp: { host: 'smtp-mail.outlook.com', port: 587, secure: false } },
      custom: { label: '自定义 IMAP / SMTP' },
    }

    const PROVIDER_NAMES = {
      '163': '网易 163', '126': '网易 126', qq: 'QQ 邮箱', gmail: 'Google', outlook: 'Outlook', custom: '自定义',
    }

    function providerName(provider) {
      return PROVIDER_NAMES[provider] || provider || '自定义'
    }

    function providerBadge(provider) {
      if (provider === '163' || provider === '126') return provider
      if (provider === 'qq') return 'QQ'
      if (provider === 'gmail') return 'G'
      if (provider === 'outlook') return 'O'
      return 'IMAP'
    }

    function accountLabel(account) {
      return account.label && account.label !== account.email ? account.label : providerName(account.provider)
    }

    function accountOptionLabel(account) {
      return account.label && account.label !== account.email ? `${account.label} · ${account.email}` : account.email
    }

    const CSS = `
.dsh-mail-root{display:flex;flex-direction:column;height:100%;min-height:0;font-size:13px;line-height:1.45;color:inherit;overflow:hidden}
.dsh-mail-root *{box-sizing:border-box}
.dsh-mail-header{display:flex;align-items:center;gap:8px;padding:8px 12px;border-bottom:1px solid rgba(127,127,127,.22);flex:none;min-height:44px}
.dsh-mail-title{font-weight:600;font-size:14px;margin-right:auto}
.dsh-mail-body{display:flex;flex:1;min-height:0}
.dsh-mail-folders{width:176px;flex:none;border-right:1px solid rgba(127,127,127,.22);overflow:auto;padding:8px 6px}
.dsh-mail-folder{padding:5px 8px;border-radius:6px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;opacity:.85}
.dsh-mail-folder:hover{background:rgba(127,127,127,.1)}
.dsh-mail-folder.active{background:rgba(127,127,127,.16);font-weight:600;opacity:1}
.dsh-mail-listpane{width:308px;flex:none;border-right:1px solid rgba(127,127,127,.22);display:flex;flex-direction:column;min-height:0}
.dsh-mail-listhead{display:flex;align-items:center;gap:8px;padding:8px 10px;border-bottom:1px solid rgba(127,127,127,.15);flex:none}
.dsh-mail-list{flex:1;overflow:auto;min-height:0}
.dsh-mail-item{padding:8px 10px;border-bottom:1px solid rgba(127,127,127,.12);cursor:pointer}
.dsh-mail-item:hover{background:rgba(127,127,127,.08)}
.dsh-mail-item.active{background:rgba(127,127,127,.15)}
.dsh-mail-item-subject{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dsh-mail-item-sub{display:flex;gap:8px;font-size:11.5px;opacity:.62;margin-top:2px}
.dsh-mail-item-sub span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dsh-mail-item-sub span:first-child{flex:1;min-width:0}
.dsh-mail-unread{width:6px;height:6px;border-radius:50%;background:var(--dsh-color-accent,#4c8dff);display:inline-block;margin-right:6px;vertical-align:middle}
.dsh-mail-reader{flex:1;min-width:0;display:flex;flex-direction:column;min-height:0}
.dsh-mail-readerhead{padding:10px 14px;border-bottom:1px solid rgba(127,127,127,.2);flex:none}
.dsh-mail-reader-subject{font-size:15px;font-weight:600;margin-bottom:4px;word-break:break-word}
.dsh-mail-meta{font-size:11.5px;opacity:.65;word-break:break-all}
.dsh-mail-readerbody{flex:1;overflow:auto;min-height:0;padding:12px 14px}
.dsh-mail-tabs{display:flex;gap:6px;padding:6px 14px;border-bottom:1px solid rgba(127,127,127,.15);flex:none}
.dsh-mail-tab{padding:3px 9px;border-radius:999px;cursor:pointer;border:1px solid transparent;font-size:12px}
.dsh-mail-tab.active{border-color:rgba(127,127,127,.35);background:rgba(127,127,127,.1)}
.dsh-mail-pre{white-space:pre-wrap;word-break:break-word;font-family:inherit;margin:0}
.dsh-mail-frame{width:100%;height:100%;min-height:420px;border:0;background:transparent}
.dsh-mail-empty{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;opacity:.7;padding:24px;text-align:center}
.dsh-mail-btn{font:inherit;font-size:12px;color:inherit;background:transparent;border:1px solid rgba(127,127,127,.32);border-radius:7px;padding:4px 10px;cursor:pointer;white-space:nowrap}
.dsh-mail-btn:hover:not(:disabled){background:rgba(127,127,127,.12)}
.dsh-mail-btn:disabled{opacity:.45;cursor:default}
.dsh-mail-btn.primary{border-color:var(--dsh-color-accent,#4c8dff);color:var(--dsh-color-accent,#4c8dff);font-weight:600}
.dsh-mail-btn.danger{color:#d9534f;border-color:rgba(217,83,79,.5)}
.dsh-mail-btn.small{padding:2px 7px;font-size:11.5px}
.dsh-mail-select{font:inherit;font-size:12px;color:inherit;background-color:transparent;border:1px solid rgba(127,127,127,.32);border-radius:7px;padding:4px 26px 4px 8px;max-width:240px;appearance:none;-webkit-appearance:none;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6' viewBox='0 0 10 6'%3E%3Cpath d='M1 1l4 4 4-4' fill='none' stroke='%238a8a8a' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");background-repeat:no-repeat;background-position:right 8px center;background-size:10px 6px}
.dsh-mail-input,.dsh-mail-textarea{font:inherit;font-size:12.5px;color:inherit;background:transparent;border:1px solid rgba(127,127,127,.32);border-radius:7px;padding:6px 8px;width:100%}
.dsh-mail-textarea{resize:vertical;min-height:120px}
.dsh-mail-error{color:#d9534f;font-size:12px;padding:6px 12px;border-bottom:1px solid rgba(217,83,79,.3);background:rgba(217,83,79,.08);flex:none}
.dsh-mail-notice{font-size:11.5px;opacity:.65}
.dsh-mail-oauthbox{border:1px solid rgba(127,127,127,.24);border-radius:8px;padding:9px 10px;margin:2px 0 10px;display:flex;flex-direction:column;gap:7px}
.dsh-mail-oauthrow{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
.dsh-mail-link{color:var(--dsh-color-accent,#4c8dff);text-decoration:underline;word-break:break-all}
.dsh-mail-subhead{font-size:11.5px;font-weight:600;opacity:.8}
.dsh-mail-modal-mask{position:fixed;inset:0;background:rgba(0,0,0,.42);display:flex;align-items:center;justify-content:center;z-index:50;padding:20px}
.dsh-mail-modal{background:var(--dsh-color-surface,#1f1f22);color:inherit;border:1px solid rgba(127,127,127,.35);border-radius:12px;width:min(560px,100%);max-height:calc(100vh - 60px);overflow:auto;padding:16px 18px;box-shadow:0 18px 60px rgba(0,0,0,.35)}
.dsh-mail-modal h3{margin:0 0 10px;font-size:15px}
.dsh-mail-modal h4{margin:16px 0 6px;font-size:12.5px;opacity:.75}
.dsh-mail-field{display:flex;flex-direction:column;gap:4px;margin-bottom:9px}
.dsh-mail-field>span{font-size:11.5px;opacity:.7}
.dsh-mail-grid2{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.dsh-mail-grid3{display:grid;grid-template-columns:1fr 90px auto;gap:8px;align-items:end}
.dsh-mail-check{display:flex;align-items:center;gap:6px;font-size:12px;margin:4px 0 10px}
.dsh-mail-actions{display:flex;gap:8px;justify-content:flex-end;margin-top:14px;flex-wrap:wrap}
.dsh-mail-readeractions{display:flex;gap:6px;margin-top:8px;flex-wrap:wrap}
.dsh-mail-translation{margin-top:14px;border-top:1px solid rgba(127,127,127,.25);padding-top:10px}
.dsh-mail-translation-head{font-size:11.5px;opacity:.65;margin-bottom:6px;word-break:break-word}
.dsh-mail-translation-pre{white-space:pre-wrap;word-break:break-word;font-family:inherit;margin:0}
.dsh-mail-readererror{margin-top:10px;color:#d9534f;font-size:12px;padding:6px 8px;border:1px solid rgba(217,83,79,.35);border-radius:7px;background:rgba(217,83,79,.07)}
.dsh-mail-accounts{display:flex;flex-direction:column;gap:6px}
.dsh-mail-account-row{display:flex;align-items:center;gap:8px;padding:6px 8px;border:1px solid rgba(127,127,127,.2);border-radius:8px}
.dsh-mail-account-row .grow{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsh-mail-account-row .grow .dsh-mail-notice{white-space:normal;margin-top:2px;font-size:11px}
.dsh-mail-recipients{display:flex;flex-direction:column;gap:6px}
.dsh-mail-attach{font-size:12px;opacity:.8;margin-top:2px}
.dsh-mail-loadmore{padding:8px;text-align:center;flex:none}
.dsh-mail-spin{padding:12px;opacity:.6;text-align:center}
.dsh-mail-accountsmodal{width:min(680px,100%);padding:0;display:flex;flex-direction:column;overflow:hidden;max-height:calc(100vh - 48px)}
.dsh-mail-am-head{display:flex;align-items:flex-start;gap:12px;padding:16px 20px 13px;border-bottom:1px solid rgba(127,127,127,.18);flex:none}
.dsh-mail-am-head h3{margin:0;font-size:15px;line-height:1.3}
.dsh-mail-am-sub{font-size:11.5px;opacity:.55;margin-top:2px}
.dsh-mail-am-close{margin-left:auto;flex:none;font:inherit;font-size:17px;line-height:1;color:inherit;background:transparent;border:0;border-radius:7px;width:28px;height:28px;cursor:pointer;opacity:.6}
.dsh-mail-am-close:hover{background:rgba(127,127,127,.12);opacity:1}
.dsh-mail-am-body{padding:14px 20px 20px;overflow:auto;min-height:0;flex:1}
.dsh-mail-accounts{display:flex;flex-direction:column;gap:8px}
.dsh-mail-account-card{display:flex;align-items:flex-start;gap:10px;padding:10px 12px;border:1px solid rgba(127,127,127,.2);border-radius:10px;background:rgba(127,127,127,.035)}
.dsh-mail-avatar{width:34px;height:34px;flex:none;border-radius:50%;display:grid;place-items:center;font-size:13px;font-weight:700;background:rgba(76,141,255,.16);color:var(--dsh-color-accent,#4c8dff);text-transform:uppercase}
.dsh-mail-account-main{flex:1;min-width:0}
.dsh-mail-account-title{display:flex;align-items:center;gap:6px;min-width:0;font-size:13px;font-weight:600}
.dsh-mail-account-title .name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsh-mail-badge{flex:none;font-size:10px;font-weight:500;opacity:.7;padding:1px 6px;border:1px solid rgba(127,127,127,.3);border-radius:999px}
.dsh-mail-account-mail{margin-top:1px;font-size:11.5px;opacity:.58;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsh-mail-account-actions{display:flex;gap:6px;flex:none;align-items:center}
.dsh-mail-testline{margin-top:4px;font-size:11px;opacity:.72;word-break:break-word}
.dsh-mail-testline.bad{color:#e06c66;opacity:1}
.dsh-mail-testline.good{color:#5aa469;opacity:1}
.dsh-mail-emptyaccounts{padding:12px;border:1px dashed rgba(127,127,127,.3);border-radius:10px;font-size:12px;opacity:.6;text-align:center}
.dsh-mail-section{margin-top:18px;padding-top:16px;border-top:1px solid rgba(127,127,127,.18)}
.dsh-mail-section-head{display:flex;align-items:center;gap:10px;margin-bottom:10px}
.dsh-mail-section-head h4{margin:0;font-size:12.5px;opacity:.85}
.dsh-mail-section-head .dsh-mail-notice{margin-left:auto}
.dsh-mail-formcard{border:1px solid rgba(127,127,127,.22);border-radius:10px;padding:13px 14px;background:rgba(127,127,127,.025)}
.dsh-mail-formcard h4{margin:0 0 8px;font-size:12.5px;opacity:.8}
.dsh-mail-formcard .dsh-mail-select{max-width:none;width:100%}
.dsh-mail-formcard .dsh-mail-input,.dsh-mail-formcard .dsh-mail-select{background-color:rgba(127,127,127,.055)}
.dsh-mail-formcard .dsh-mail-input:focus,.dsh-mail-formcard .dsh-mail-select:focus{outline:1px solid var(--dsh-color-accent,#4c8dff);outline-offset:0;border-color:transparent}
.dsh-mail-advgrid h4{margin:10px 0 4px;font-size:11.5px;opacity:.7}
.dsh-mail-providerhint{margin:-2px 0 11px;font-size:11.5px;opacity:.55}
.dsh-mail-providers{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin:2px 0 11px}
.dsh-mail-provider{display:flex;align-items:center;gap:7px;min-width:0;padding:7px 8px;border:1px solid rgba(127,127,127,.28);border-radius:8px;background:transparent;color:inherit;font:inherit;font-size:12px;text-align:left;cursor:pointer}
.dsh-mail-provider:hover{background:rgba(127,127,127,.08)}
.dsh-mail-provider.active{border-color:var(--dsw-alias-brand-primary,#4c8dff);background:rgba(76,141,255,.08);box-shadow:inset 0 0 0 1px var(--dsw-alias-brand-primary,#4c8dff)}
.dsh-mail-provider-badge{display:grid;place-items:center;flex:none;width:24px;height:24px;border-radius:7px;background:rgba(127,127,127,.14);color:var(--dsw-alias-brand-primary,#4c8dff);font-size:9.5px;font-weight:700;letter-spacing:0}
.dsh-mail-provider-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsh-mail-oauthback{display:flex;align-items:center;gap:8px;margin-bottom:8px}
.dsh-mail-oauthback .dsh-mail-oauthname{font-size:12.5px;font-weight:600;margin-right:auto}
.dsh-mail-avatar.wide{font-size:10px;letter-spacing:-.2px}
.dsh-mail-advanced{margin:8px 0 2px;border:1px solid rgba(127,127,127,.22);border-radius:9px;padding:0 11px}
.dsh-mail-advanced>summary{display:flex;align-items:center;gap:8px;padding:9px 0;font-size:12px;cursor:pointer;list-style:none;opacity:.78}
.dsh-mail-advanced>summary::-webkit-details-marker{display:none}
.dsh-mail-advanced>summary::before{content:'▸';font-size:10px;opacity:.6}
.dsh-mail-advanced[open]>summary::before{content:'▾'}
.dsh-mail-advanced>summary .dsh-mail-notice{margin-left:auto;font-size:10.5px;opacity:.55;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsh-mail-advgrid{padding:2px 0 10px}
.dsh-mail-formmsg{margin:10px 0 0;padding:7px 9px;border:1px solid rgba(127,127,127,.25);border-radius:7px;background:rgba(127,127,127,.06);font-size:12px;word-break:break-word}
.dsh-mail-formmsg.bad{color:#e06c66;border-color:rgba(217,83,79,.4);background:rgba(217,83,79,.07)}
.dsh-mail-oauthbox{margin:0;background:rgba(127,127,127,.025)}
.dsh-mail-oauthhead{display:flex;align-items:center;gap:8px}
.dsh-mail-oauthhead .dsh-mail-notice{margin-left:auto}
.dsh-mail-oauthbox h4{margin:0;font-size:12.5px;opacity:.85}
.dsh-mail-oauthconfig{border:1px solid rgba(127,127,127,.22);border-radius:8px;padding:10px;display:flex;flex-direction:column;gap:2px}
@media (max-width: 980px){.dsh-mail-folders{width:140px}.dsh-mail-listpane{width:260px}}
@media (max-width: 720px){
  .dsh-mail-accountsmodal{max-height:calc(100vh - 44px)}
  .dsh-mail-am-body{padding:12px 14px 16px}
  .dsh-mail-grid2,.dsh-mail-grid3{grid-template-columns:1fr}
  .dsh-mail-account-card{flex-wrap:wrap}
  .dsh-mail-account-actions{margin-left:44px}
}
`

    function formatDate(value) {
      const date = value ? new Date(value) : null
      if (!date || Number.isNaN(date.getTime())) return ''
      const now = new Date()
      const sameDay = date.toDateString() === now.toDateString()
      return sameDay
        ? date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
        : date.toLocaleDateString('zh-CN', { year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric', month: '2-digit', day: '2-digit' })
    }

    function displayAddress(list) {
      if (!Array.isArray(list) || list.length === 0) return '(未知)'
      const first = list[0]
      return first.name || first.address || '(未知)'
    }

    function fullAddress(list) {
      if (!Array.isArray(list)) return ''
      return list.map((item) => (item.name ? `${item.name} <${item.address}>` : item.address)).filter(Boolean).join(', ')
    }

    const FOLDER_NAMES = {
      inbox: '收件箱',
      sent: '已发送',
      drafts: '草稿',
      draft: '草稿',
      trash: '已删除',
      junk: '垃圾邮件',
      spam: '垃圾邮件',
      archive: '归档',
      'all mail': '所有邮件',
      starred: '已加星标',
      flagged: '已加星标',
      important: '重要',
      chat: '聊天',
      unread: '未读',
    }

    function folderLabel(item) {
      const name = String(item?.name || '').trim()
      const path = String(item?.path || '')
      const ascii = !name || /^[\x20-\x7e]+$/.test(name)
      if (ascii) {
        const byName = FOLDER_NAMES[name.toLowerCase()]
        if (byName) return byName
        const special = String(item?.specialUse || '').replace(/^\\/, '').toLowerCase()
        if (FOLDER_NAMES[special]) return FOLDER_NAMES[special]
        if (path === 'INBOX') return '收件箱'
      }
      return name || path
    }

    async function request(path, payload) {
      const init = payload === undefined
        ? { method: 'GET', headers: { accept: 'application/json' } }
        : {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-dsh-mail-client': '1' },
            body: JSON.stringify(payload),
          }
      let response
      try {
        response = await fetch(`/mail-api/${path}`, init)
      } catch {
        throw new Error('无法连接邮件服务：请确认 DSH 以 Web 方式运行（file:// 桌面壳暂不支持）')
      }
      const data = await response.json().catch(() => null)
      if (!data || data.ok !== true) throw new Error(data?.error?.message || `请求失败（${response.status}）`)
      return data.data
    }

    function MailIcon({ size }) {
      return h('svg', {
        viewBox: '0 0 36 36', width: size, height: size, fill: 'none', stroke: 'currentColor',
        strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      },
        h('rect', { x: 4, y: 7.5, width: 28, height: 21, rx: 3.5 }),
        h('path', { d: 'M5 9.5l13 9 13-9' }),
      )
    }

    function OAuthLogin({ oauth, onSaved, onError, onOauthChanged, only }) {
      const [flow, setFlow] = useState(null)
      const [busy, setBusy] = useState('')
      const [message, setMessage] = useState('')
      const [showConfig, setShowConfig] = useState(false)
      const [configProvider, setConfigProvider] = useState('google')
      const [clientId, setClientId] = useState('')
      const [clientSecret, setClientSecret] = useState('')

      useEffect(() => {
        if (only) setConfigProvider(only)
      }, [only])

      useEffect(() => {
        if (!flow) return undefined
        let alive = true
        const timer = setInterval(async () => {
          try {
            const data = await request('oauth/poll', { state: flow.state })
            if (!alive) return
            if (data.status === 'done') {
              clearInterval(timer)
              setFlow(null)
              setMessage(`已连接 ${data.email}，可以开始收信了。`)
              onSaved()
            } else if (data.status === 'error') {
              clearInterval(timer)
              setFlow(null)
              setMessage(data.message || '登录失败，请重试。')
            }
          } catch (error) {
            if (!alive) return
            clearInterval(timer)
            setFlow(null)
            setMessage(error.message)
            onError(error.message)
          }
        }, 1500)
        return () => { alive = false; clearInterval(timer) }
      }, [flow, onSaved, onError])

      async function start(provider) {
        const view = oauth?.[provider]
        if (!view?.configured) {
          setConfigProvider(provider)
          setShowConfig(true)
          setMessage(provider === 'google' ? '请先填写 Google OAuth 应用配置。' : '请先填写 Microsoft 应用（客户端）ID。')
          return
        }
        setBusy(provider)
        setMessage('')
        try {
          const data = await request('oauth/start', { provider })
          setFlow(data)
          const opened = window.open(data.url, '_blank', 'noopener,noreferrer')
          if (!opened) setMessage('浏览器拦截了登录窗口，请点击下方“打开登录页”。')
        } catch (error) {
          setMessage(error.message)
          onError(error.message)
        } finally {
          setBusy('')
        }
      }

      async function saveConfig() {
        setBusy('config')
        setMessage('')
        try {
          await request('oauth/config', {
            provider: configProvider,
            clientId: clientId.trim(),
            clientSecret: configProvider === 'google' ? clientSecret.trim() : undefined,
          })
          const data = await request('oauth/status')
          onOauthChanged(data.clients)
          setClientId('')
          setClientSecret('')
          setMessage(configProvider === 'google' ? 'Google OAuth 应用已保存。' : 'Microsoft 应用 ID 已保存。')
        } catch (error) {
          setMessage(error.message)
          onError(error.message)
        } finally {
          setBusy('')
        }
      }

      const view = oauth?.[configProvider] || {}
      const onlyName = only === 'microsoft' ? 'Microsoft' : only === 'google' ? 'Google' : ''
      return h('div', { className: 'dsh-mail-oauthbox' },
        h('div', { className: 'dsh-mail-oauthhead' },
          h('h4', null, onlyName ? `使用 ${onlyName} 网页登录` : '使用网页登录'),
          h('span', { className: 'dsh-mail-notice' }, '无需授权码'),
        ),
        h('div', { className: 'dsh-mail-providerhint' }, only === 'microsoft'
          ? '在浏览器完成 Microsoft 授权，插件只保存刷新令牌，不接触密码。'
          : '在浏览器完成 Google 授权，插件只保存刷新令牌，不接触密码。'),
        h('div', { className: 'dsh-mail-oauthrow' },
          !only || only === 'google'
            ? h('button', {
                className: `dsh-mail-btn ${oauth?.google?.configured ? 'primary' : ''}`,
                disabled: Boolean(busy) || Boolean(flow),
                onClick: () => start('google'),
              }, busy === 'google' ? '正在打开…' : oauth?.google?.configured ? '使用 Google 登录' : '配置并登录 Google')
            : null,
          !only || only === 'microsoft'
            ? h('button', {
                className: `dsh-mail-btn ${oauth?.microsoft?.configured ? 'primary' : ''}`,
                disabled: Boolean(busy) || Boolean(flow),
                onClick: () => start('microsoft'),
              }, busy === 'microsoft' ? '正在打开…' : oauth?.microsoft?.configured ? '使用 Microsoft 登录' : '配置并登录 Microsoft')
            : null,
          h('button', {
            className: 'dsh-mail-btn small',
            disabled: busy === 'config',
            onClick: () => setShowConfig((value) => !value),
          }, showConfig ? '收起应用配置' : '应用配置'),
        ),
        flow
          ? h('div', { className: 'dsh-mail-formmsg' },
              '请在新窗口完成登录。 ',
              h('a', { className: 'dsh-mail-link', href: flow.url, target: '_blank', rel: 'noreferrer' }, '打开登录页'),
              ' ',
              h('button', { className: 'dsh-mail-btn small', onClick: () => { setFlow(null); setMessage('已取消等待。') } }, '取消'),
            )
          : null,
        message ? h('div', { className: 'dsh-mail-formmsg' }, message) : null,
        !flow && !message && !view.configured
          ? h('div', { className: 'dsh-mail-notice' }, '尚未配置应用凭据，点击上方按钮按提示填写。')
          : null,
        showConfig
          ? h('div', { className: 'dsh-mail-oauthconfig' },
              h('label', { className: 'dsh-mail-field' },
                h('span', null, '服务商'),
                h('select', { className: 'dsh-mail-select', value: configProvider, onChange: (event) => { setConfigProvider(event.target.value); setClientId(''); setClientSecret('') } },
                  h('option', { value: 'google' }, 'Google（Gmail）'),
                  h('option', { value: 'microsoft' }, 'Microsoft（Outlook）'),
                ),
              ),
              h('div', { className: 'dsh-mail-notice' },
                configProvider === 'google'
                  ? 'Google Cloud Console → API 和服务 → 凭据 → 创建 OAuth 客户端 ID，类型选「桌面应用」。回调地址由插件自动使用本机随机端口，无需手动登记。'
                  : 'Azure Portal → 应用注册 → 支持“个人 Microsoft 账户”的应用 → 身份验证 → 添加平台「移动和桌面应用程序」，重定向 URI 填 http://localhost/oauth/callback，并允许公共客户端流。',
              ),
              h('label', { className: 'dsh-mail-field' },
                h('span', null, configProvider === 'google' ? 'Google Client ID' : 'Microsoft 应用（客户端）ID'),
                h('input', { className: 'dsh-mail-input', value: clientId, placeholder: view.configured ? `已配置 ${view.clientId}` : '', onChange: (event) => setClientId(event.target.value) }),
              ),
              configProvider === 'google'
                ? h('label', { className: 'dsh-mail-field' },
                    h('span', null, 'Google Client Secret（留空则保留已保存的密钥）'),
                    h('input', { className: 'dsh-mail-input', type: 'password', autoComplete: 'off', value: clientSecret, onChange: (event) => setClientSecret(event.target.value) }),
                  )
                : null,
              h('div', { className: 'dsh-mail-actions' },
                h('button', { className: 'dsh-mail-btn primary', disabled: Boolean(busy), onClick: saveConfig }, busy === 'config' ? '保存中…' : '保存应用配置'),
              ),
            )
          : null,
      )
    }

    function AddAccountForm({ onSaved, onError, busy, setBusy, oauth, onOauthChanged }) {
      const [provider, setProvider] = useState('163')
      const [label, setLabel] = useState('')
      const [email, setEmail] = useState('')
      const [username, setUsername] = useState('')
      const [password, setPassword] = useState('')
      const [imapHost, setImapHost] = useState(PRESETS['163'].imap.host)
      const [imapPort, setImapPort] = useState('993')
      const [imapSecure, setImapSecure] = useState(true)
      const [smtpHost, setSmtpHost] = useState(PRESETS['163'].smtp.host)
      const [smtpPort, setSmtpPort] = useState('465')
      const [smtpSecure, setSmtpSecure] = useState(true)
      const [strictTls, setStrictTls] = useState(true)
      const [message, setMessage] = useState('')

      function changeProvider(next) {
        setProvider(next)
        const preset = PRESETS[next]
        if (preset?.imap) {
          setImapHost(preset.imap.host)
          setImapPort(String(preset.imap.port))
          setImapSecure(preset.imap.secure)
          setSmtpHost(preset.smtp.host)
          setSmtpPort(String(preset.smtp.port))
          setSmtpSecure(preset.smtp.secure)
        }
        setMessage('')
      }

      function payload() {
        return {
          provider,
          label: label.trim() || email.trim(),
          email: email.trim(),
          username: username.trim() || email.trim(),
          password,
          imap: { host: imapHost.trim(), port: Number(imapPort), secure: imapSecure },
          smtp: { host: smtpHost.trim(), port: Number(smtpPort), secure: smtpSecure },
          rejectUnauthorized: strictTls,
        }
      }

      async function test() {
        setMessage('')
        setBusy('test')
        try {
          await request('accounts/test', payload())
          setMessage('连接成功，可以保存了。')
        } catch (error) {
          setMessage(error.message)
          onError(error.message)
        } finally {
          setBusy('')
        }
      }

      async function save() {
        setMessage('')
        setBusy('save')
        try {
          await request('accounts/add', payload())
          setPassword('')
          onSaved()
        } catch (error) {
          setMessage(error.message)
          onError(error.message)
        } finally {
          setBusy('')
        }
      }

      const oauthOnly = provider === 'gmail' || provider === 'outlook'
      const oauthProvider = provider === 'gmail' ? 'google' : provider === 'outlook' ? 'microsoft' : undefined
      const providerPicker = h('div', { className: 'dsh-mail-field' },
        h('span', null, '邮箱服务商'),
        h('div', { className: 'dsh-mail-providers', role: 'group', 'aria-label': '邮箱服务商' },
          Object.keys(PRESETS).map((key) => h('button', {
            type: 'button',
            key,
            className: `dsh-mail-provider ${provider === key ? 'active' : ''}`,
            onClick: () => changeProvider(key),
            'aria-pressed': provider === key,
          },
            h('span', { className: 'dsh-mail-provider-badge' }, providerBadge(key)),
            h('span', { className: 'dsh-mail-provider-name' }, providerName(key)),
          )),
        ),
      )
      const messageBad = Boolean(message) && !message.includes('成功')

      if (oauthOnly) {
        return h('div', { className: 'dsh-mail-formcard' },
          providerSelect,
          h(OAuthLogin, { oauth, onSaved, onError, onOauthChanged, only: oauthProvider }),
          h('div', { className: 'dsh-mail-providerhint', style: { margin: '8px 0 0' } }, '登录成功后会自动加入账户列表。'),
        )
      }

      return h('div', { className: 'dsh-mail-formcard' },
        providerSelect,
        h('div', { className: 'dsh-mail-providerhint' }, provider === 'custom'
          ? '填写邮箱服务商提供的 IMAP / SMTP 地址。'
          : '使用邮箱授权码登录；服务器地址已按服务商填好。'),
        h('div', { className: 'dsh-mail-grid2' },
          h('label', { className: 'dsh-mail-field' }, h('span', null, '邮箱地址'), h('input', { className: 'dsh-mail-input', value: email, placeholder: 'you@example.com', onChange: (e) => setEmail(e.target.value) })),
          h('label', { className: 'dsh-mail-field' }, h('span', null, '显示名称（可选）'), h('input', { className: 'dsh-mail-input', value: label, placeholder: '工作邮箱', onChange: (e) => setLabel(e.target.value) })),
        ),
        h('div', { className: 'dsh-mail-grid2' },
          h('label', { className: 'dsh-mail-field' }, h('span', null, '登录账号（默认同邮箱）'), h('input', { className: 'dsh-mail-input', value: username, placeholder: '通常就是邮箱地址', onChange: (e) => setUsername(e.target.value) })),
          h('label', { className: 'dsh-mail-field' }, h('span', null, '授权码 / 密码'), h('input', { className: 'dsh-mail-input', type: 'password', value: password, autoComplete: 'off', onChange: (e) => setPassword(e.target.value) })),
        ),
        h('div', { className: 'dsh-mail-notice' }, '163 / 126 / QQ 需要在网页邮箱中开启 IMAP/SMTP，并填写授权码（不是登录密码）。'),
        h('details', { className: 'dsh-mail-advanced' },
          h('summary', null,
            h('span', null, '服务器设置'),
            h('span', { className: 'dsh-mail-notice' }, `${imapHost || '未填写'}:${imapPort} · ${smtpHost || '未填写'}:${smtpPort}`),
          ),
          h('div', { className: 'dsh-mail-advgrid' },
            h('h4', null, '收件服务器（IMAP）'),
            h('div', { className: 'dsh-mail-grid3' },
              h('label', { className: 'dsh-mail-field' }, h('span', null, '服务器'), h('input', { className: 'dsh-mail-input', value: imapHost, onChange: (e) => setImapHost(e.target.value) })),
              h('label', { className: 'dsh-mail-field' }, h('span', null, '端口'), h('input', { className: 'dsh-mail-input', value: imapPort, inputMode: 'numeric', onChange: (e) => setImapPort(e.target.value) })),
              h('label', { className: 'dsh-mail-check' }, h('input', { type: 'checkbox', checked: imapSecure, onChange: (e) => setImapSecure(e.target.checked) }), 'SSL/TLS'),
            ),
            h('h4', null, '发件服务器（SMTP）'),
            h('div', { className: 'dsh-mail-grid3' },
              h('label', { className: 'dsh-mail-field' }, h('span', null, '服务器'), h('input', { className: 'dsh-mail-input', value: smtpHost, onChange: (e) => setSmtpHost(e.target.value) })),
              h('label', { className: 'dsh-mail-field' }, h('span', null, '端口'), h('input', { className: 'dsh-mail-input', value: smtpPort, inputMode: 'numeric', onChange: (e) => setSmtpPort(e.target.value) })),
              h('label', { className: 'dsh-mail-check' }, h('input', { type: 'checkbox', checked: smtpSecure, onChange: (e) => setSmtpSecure(e.target.checked) }), 'SSL/TLS'),
            ),
            h('label', { className: 'dsh-mail-check' }, h('input', { type: 'checkbox', checked: strictTls, onChange: (e) => setStrictTls(e.target.checked) }), '严格校验 TLS 证书（推荐）'),
          ),
        ),
        message ? h('div', { className: `dsh-mail-formmsg ${messageBad ? 'bad' : ''}` }, message) : null,
        h('div', { className: 'dsh-mail-actions' },
          h('button', { className: 'dsh-mail-btn', disabled: Boolean(busy), onClick: test }, busy === 'test' ? '测试中…' : '测试连接'),
          h('button', { className: 'dsh-mail-btn primary', disabled: Boolean(busy), onClick: save }, busy === 'save' ? '保存中…' : '测试并保存'),
        ),
      )
    }

    function AccountsModal({ accounts, oauth, onClose, onChanged, onError, onOauthChanged }) {
      const [busy, setBusy] = useState('')
      const [testing, setTesting] = useState('')
      const [testResult, setTestResult] = useState({})
      const [confirmId, setConfirmId] = useState('')
      const [adding, setAdding] = useState(accounts.length === 0)

      useEffect(() => {
        if (accounts.length === 0) setAdding(true)
      }, [accounts.length])

      useEffect(() => {
        const onKey = (event) => { if (event.key === 'Escape') onClose() }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [onClose])

      async function verify(id) {
        setTesting(id)
        try {
          const result = await request('accounts/verify', { id })
          setTestResult((previous) => ({
            ...previous,
            [id]: result.api
              ? 'Google API 收发可用'
              : result.imap && result.smtp
                ? '收件与发件都可用'
                : `收件${result.imap ? '正常' : '失败'}，发件${result.smtp ? '正常' : '失败'}`,
          }))
        } catch (error) {
          setTestResult((previous) => ({ ...previous, [id]: error.message }))
        } finally {
          setTesting('')
        }
      }

      async function remove(id) {
        if (confirmId !== id) { setConfirmId(id); return }
        setBusy(id)
        try {
          await request('accounts/remove', { id })
          setConfirmId('')
          onChanged()
        } catch (error) {
          onError(error.message)
        } finally {
          setBusy('')
        }
      }

      function resultClass(text) {
        if (/失败|错误|不正确|超时|拒绝/.test(text)) return 'bad'
        if (/成功|可用|正常/.test(text)) return 'good'
        return ''
      }

      return h('div', { className: 'dsh-mail-modal-mask', onMouseDown: (event) => { if (event.target === event.currentTarget) onClose() } },
        h('div', {
          className: 'dsh-mail-modal dsh-mail-accountsmodal',
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': '邮箱账户',
        },
          h('div', { className: 'dsh-mail-am-head' },
            h('div', null,
              h('h3', null, '邮箱账户'),
              h('div', { className: 'dsh-mail-am-sub' }, accounts.length > 0 ? `已添加 ${accounts.length} 个账户` : '还没有添加账户'),
            ),
            h('button', { className: 'dsh-mail-am-close', onClick: onClose, 'aria-label': '关闭', title: '关闭' }, '×'),
          ),
          h('div', { className: 'dsh-mail-am-body' },
            accounts.length > 0
              ? h('div', { className: 'dsh-mail-accounts' },
                  accounts.map((account) => h('div', { className: 'dsh-mail-account-card', key: account.id },
                    h('div', { className: `dsh-mail-avatar ${account.provider === '163' || account.provider === '126' ? 'wide' : ''}` }, providerBadge(account.provider)),
                    h('div', { className: 'dsh-mail-account-main' },
                      h('div', { className: 'dsh-mail-account-title' },
                        h('span', { className: 'name' }, accountLabel(account)),
                        h('span', { className: 'dsh-mail-badge' }, account.oauth ? '网页登录' : '授权码'),
                      ),
                      h('div', { className: 'dsh-mail-account-mail' }, account.email),
                      testResult[account.id]
                        ? h('div', { className: `dsh-mail-testline ${resultClass(testResult[account.id])}` }, testResult[account.id])
                        : null,
                    ),
                    h('div', { className: 'dsh-mail-account-actions' },
                      h('button', { className: 'dsh-mail-btn small', disabled: testing === account.id, onClick: () => verify(account.id) },
                        testing === account.id ? '测试中…' : '测试'),
                      h('button', { className: 'dsh-mail-btn small danger', disabled: busy === account.id, onClick: () => remove(account.id) },
                        busy === account.id ? '删除中…' : confirmId === account.id ? '确认删除' : '删除'),
                    ),
                  )),
                )
              : h('div', { className: 'dsh-mail-emptyaccounts' }, '还没有账户，先在下方添加一个。'),
            h('div', { className: 'dsh-mail-section' },
              h('div', { className: 'dsh-mail-section-head' },
                h('h4', null, '添加账户'),
                accounts.length > 0
                  ? h('button', { className: 'dsh-mail-btn small', onClick: () => setAdding((value) => !value) }, adding ? '收起' : '添加')
                  : null,
              ),
              adding
                ? h(AddAccountForm, { busy, setBusy, oauth, onOauthChanged, onError, onSaved: () => { onChanged(); onClose() } })
                : h('div', { className: 'dsh-mail-providerhint' }, '点「添加」选择邮箱服务商。'),
            ),
          ),
        ),
      )
    }

    function ComposeModal({ accounts, accountId, replyTo, onClose, onSent, onError }) {
      const [id, setId] = useState(accountId || accounts[0]?.id || '')
      const [to, setTo] = useState(replyTo ? replyTo.to : '')
      const [cc, setCc] = useState('')
      const [subject, setSubject] = useState(replyTo ? replyTo.subject : '')
      const [text, setText] = useState(replyTo ? replyTo.text : '')
      const [confirming, setConfirming] = useState(false)
      const [busy, setBusy] = useState(false)

      async function send() {
        if (!confirming) { setConfirming(true); return }
        setBusy(true)
        try {
          await request('send', {
            id, to, cc, subject, text, confirm: true,
            inReplyTo: replyTo?.messageId || undefined,
          })
          onSent()
          onClose()
        } catch (error) {
          onError(error.message)
          setConfirming(false)
        } finally {
          setBusy(false)
        }
      }

      const account = accounts.find((item) => item.id === id)

      return h('div', { className: 'dsh-mail-modal-mask', onMouseDown: (event) => { if (event.target === event.currentTarget) onClose() } },
        h('div', { className: 'dsh-mail-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': '写邮件' },
          h('h3', null, '写邮件'),
          h('div', { className: 'dsh-mail-field' },
            h('span', null, '发件账户'),
            h('select', { className: 'dsh-mail-select', value: id, onChange: (e) => setId(e.target.value) },
              accounts.map((item) => h('option', { key: item.id, value: item.id }, accountOptionLabel(item))),
            ),
          ),
          h('label', { className: 'dsh-mail-field' }, h('span', null, '收件人'), h('input', { className: 'dsh-mail-input', value: to, placeholder: 'a@example.com，多个用逗号分隔', onChange: (e) => setTo(e.target.value) })),
          h('label', { className: 'dsh-mail-field' }, h('span', null, '抄送（可选）'), h('input', { className: 'dsh-mail-input', value: cc, onChange: (e) => setCc(e.target.value) })),
          h('label', { className: 'dsh-mail-field' }, h('span', null, '主题'), h('input', { className: 'dsh-mail-input', value: subject, onChange: (e) => setSubject(e.target.value) })),
          h('label', { className: 'dsh-mail-field' }, h('span', null, '正文（纯文本）'), h('textarea', { className: 'dsh-mail-textarea', value: text, onChange: (e) => { setText(e.target.value); setConfirming(false) } })),
          h('div', { className: 'dsh-mail-notice' }, `将以 ${account?.email || '所选账户'} 发送。插件不会自动发送，需要你再次确认。`),
          h('div', { className: 'dsh-mail-actions' },
            h('button', { className: 'dsh-mail-btn', onClick: onClose }, '取消'),
            h('button', { className: 'dsh-mail-btn primary', disabled: busy, onClick: send },
              busy ? '发送中…' : confirming ? '确认发送' : '发送'),
          ),
        ),
      )
    }

    function Reader({ message, loading }) {
      const [tab, setTab] = useState('text')
      const [translation, setTranslation] = useState(null)
      const [translating, setTranslating] = useState(false)
      const [translateError, setTranslateError] = useState('')
      useEffect(() => {
        setTab(message?.text ? 'text' : 'html')
        setTranslation(null)
        setTranslateError('')
      }, [message])
      if (loading) return h('div', { className: 'dsh-mail-spin' }, '正在读取邮件…')
      if (!message) {
        return h('div', { className: 'dsh-mail-empty' },
          h(MailIcon, { size: 44 }),
          h('div', null, '选择一封邮件开始阅读'),
          h('div', { className: 'dsh-mail-notice' }, '远程图片与脚本不会加载。'),
        )
      }
      const canTranslate = Boolean(message.text && message.text.trim())
      const onTranslate = async () => {
        if (!canTranslate || translating) return
        if (message.text.length > 8000) {
          setTranslateError('正文超过 8000 字符，请分段翻译')
          return
        }
        setTranslating(true)
        setTranslateError('')
        try {
          setTranslation(await request('translate', { text: message.text }))
        } catch (error) {
          setTranslateError(error.message)
        } finally {
          setTranslating(false)
        }
      }
      const htmlDoc = message.html
        ? `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:"><style>html,body{margin:0;padding:0;background:transparent;color:inherit;font:13px/1.5 system-ui,sans-serif;word-break:break-word}img{max-width:100%;height:auto}a{color:#4c8dff}</style>${message.html}`
        : ''
      return h(React.Fragment, null,
        h('div', { className: 'dsh-mail-readerhead' },
          h('div', { className: 'dsh-mail-reader-subject' }, message.subject || '(无主题)'),
          h('div', { className: 'dsh-mail-meta' }, `发件人：${fullAddress(message.from) || '(未知)'}`),
          h('div', { className: 'dsh-mail-meta' }, `收件人：${fullAddress(message.to) || '(未知)'}`),
          message.cc?.length ? h('div', { className: 'dsh-mail-meta' }, `抄送：${fullAddress(message.cc)}`) : null,
          h('div', { className: 'dsh-mail-meta' }, formatDate(message.date)),
          message.attachments?.length
            ? h('div', { className: 'dsh-mail-attach' }, `附件 ${message.attachments.length} 个（仅显示信息，不下载）：`, message.attachments.map((item) => `${item.filename} (${Math.max(1, Math.round(item.size / 1024))} KB)`).join('、'))
            : null,
          h('div', { className: 'dsh-mail-readeractions' },
            h('button', {
              className: 'dsh-mail-btn small',
              disabled: translating || !canTranslate,
              title: canTranslate ? '用当前 DSH 模型在线翻译正文' : '这封邮件没有可翻译的纯文本正文',
              onClick: onTranslate,
            }, translating ? '翻译中…' : translation ? '重新翻译' : '翻译'),
            translation ? h('button', { className: 'dsh-mail-btn small', onClick: () => setTranslation(null) }, '隐藏译文') : null,
          ),
        ),
        message.html && message.text
          ? h('div', { className: 'dsh-mail-tabs' },
              h('span', { className: `dsh-mail-tab ${tab === 'text' ? 'active' : ''}`, onClick: () => setTab('text') }, '纯文本'),
              h('span', { className: `dsh-mail-tab ${tab === 'html' ? 'active' : ''}`, onClick: () => setTab('html') }, 'HTML（已隔离）'),
            )
          : null,
        h('div', { className: 'dsh-mail-readerbody' },
          tab === 'html' && htmlDoc
            ? h('iframe', { className: 'dsh-mail-frame', sandbox: '', srcDoc: htmlDoc, title: '邮件 HTML 内容' })
            : h('pre', { className: 'dsh-mail-pre' }, message.text || '（无正文）'),
          translateError ? h('div', { className: 'dsh-mail-readererror' }, translateError) : null,
          translation
            ? h('div', { className: 'dsh-mail-translation' },
                h('div', { className: 'dsh-mail-translation-head' },
                  `译文 · ${translation.target === 'en' ? 'English' : '简体中文'} · ${translation.provider}/${translation.model}`,
                  translation.truncated ? '（结果被截断，建议分段翻译）' : '',
                ),
                h('pre', { className: 'dsh-mail-translation-pre' }, translation.text),
              )
            : null,
        ),
      )
    }

    function MailPanel() {
      const [accounts, setAccounts] = useState([])
      const [accountId, setAccountId] = useState('')
      const [folders, setFolders] = useState([])
      const [folder, setFolder] = useState('INBOX')
      const [messages, setMessages] = useState([])
      const [total, setTotal] = useState(0)
      const [hasMore, setHasMore] = useState(false)
      const [selected, setSelected] = useState(null)
      const [message, setMessage] = useState(null)
      const [loadingList, setLoadingList] = useState(false)
      const [loadingMessage, setLoadingMessage] = useState(false)
      const [loadingFolders, setLoadingFolders] = useState(false)
      const [error, setError] = useState('')
      const [showAccounts, setShowAccounts] = useState(false)
      const [composing, setComposing] = useState(null)
      const [notice, setNotice] = useState('')
      const [oauth, setOauth] = useState(null)
      const requestSeq = useRef(0)

      const loadState = useCallback(async () => {
        try {
          const data = await request('state')
          setAccounts(data.accounts)
          if (data.oauth) setOauth(data.oauth)
          setAccountId((current) => {
            if (current && data.accounts.some((item) => item.id === current)) return current
            return data.accounts[0]?.id || ''
          })
        } catch (error) {
          setError(error.message)
        }
      }, [])

      useEffect(() => { loadState() }, [loadState])

      const loadFolders = useCallback(async (id) => {
        if (!id) { setFolders([]); return }
        setLoadingFolders(true)
        try {
          const data = await request('folders', { id })
          setFolders(data.folders)
          setFolder((current) => (data.folders.some((item) => item.path === current) ? current : 'INBOX'))
        } catch (error) {
          setError(error.message)
        } finally {
          setLoadingFolders(false)
        }
      }, [])

      useEffect(() => { loadFolders(accountId) }, [accountId, loadFolders])

      const loadMessages = useCallback(async (id, targetFolder, offset = 0) => {
        if (!id) return
        const seq = ++requestSeq.current
        setLoadingList(true)
        setError('')
        try {
          const data = await request('messages', { id, folder: targetFolder, offset, limit: 40 })
          if (seq !== requestSeq.current) return
          setMessages((current) => (offset === 0 ? data.messages : [...current, ...data.messages]))
          setTotal(data.total)
          setHasMore(data.hasMore)
        } catch (error) {
          if (seq === requestSeq.current) setError(error.message)
        } finally {
          if (seq === requestSeq.current) setLoadingList(false)
        }
      }, [])

      useEffect(() => {
        setMessages([])
        setTotal(0)
        setHasMore(false)
        setSelected(null)
        setMessage(null)
        if (accountId) loadMessages(accountId, folder, 0)
      }, [accountId, folder, loadMessages])

      const openMessage = useCallback(async (item) => {
        setSelected(item.uid)
        setMessage(null)
        setLoadingMessage(true)
        setError('')
        try {
          const data = await request('message', { id: accountId, folder, uid: item.uid })
          setMessage(data.message)
          setMessages((current) => current.map((row) => (row.uid === item.uid ? { ...row, seen: true } : row)))
        } catch (error) {
          setError(error.message)
        } finally {
          setLoadingMessage(false)
        }
      }, [accountId, folder])

      const account = accounts.find((item) => item.id === accountId)

      const reply = message ? {
        to: message.from?.[0]?.address || '',
        subject: /^re:/i.test(message.subject || '') ? message.subject : `Re: ${message.subject || ''}`,
        text: '',
        messageId: message.messageId,
      } : null

      return h('div', { className: 'dsh-mail-root' },
        h('style', null, CSS),
        h('div', { className: 'dsh-mail-header' },
          h('span', { className: 'dsh-mail-title' }, '邮件'),
          accounts.length > 0
            ? h('select', { className: 'dsh-mail-select', value: accountId, onChange: (e) => { setAccountId(e.target.value); setNotice('') } },
                accounts.map((item) => h('option', { key: item.id, value: item.id }, accountOptionLabel(item))),
              )
            : null,
          h('button', { className: 'dsh-mail-btn', onClick: () => { setNotice(''); loadState() } }, '刷新'),
          h('button', { className: 'dsh-mail-btn', onClick: () => setShowAccounts(true) }, '账户'),
          h('button', { className: 'dsh-mail-btn primary', disabled: accounts.length === 0, onClick: () => setComposing({ mode: 'new' }) }, '写邮件'),
        ),
        error ? h('div', { className: 'dsh-mail-error' }, `${error} `, h('button', { className: 'dsh-mail-btn small', onClick: () => setError('') }, '关闭')) : null,
        notice ? h('div', { className: 'dsh-mail-notice', style: { padding: '4px 12px' } }, notice) : null,
        accounts.length === 0
          ? h('div', { className: 'dsh-mail-empty' },
              h(MailIcon, { size: 48 }),
              h('div', null, '还没有邮箱账户'),
              h('div', { className: 'dsh-mail-notice' }, '163 / 126 / QQ 使用授权码；Gmail / Outlook 请用网页登录添加。'),
              h('button', { className: 'dsh-mail-btn primary', onClick: () => setShowAccounts(true) }, '添加邮箱账户'),
            )
          : h('div', { className: 'dsh-mail-body' },
              h('div', { className: 'dsh-mail-folders' },
                loadingFolders ? h('div', { className: 'dsh-mail-spin' }, '加载文件夹…') : null,
                folders.map((item) => h('div', {
                  key: item.path,
                  className: `dsh-mail-folder ${item.path === folder ? 'active' : ''}`,
                  title: item.path,
                  onClick: () => setFolder(item.path),
                }, folderLabel(item))),
              ),
              h('div', { className: 'dsh-mail-listpane' },
                h('div', { className: 'dsh-mail-listhead' },
                  h('span', { style: { fontWeight: 600 } }, folderLabel(folders.find((item) => item.path === folder) || { path: folder })),
                  h('span', { className: 'dsh-mail-notice', style: { marginLeft: 'auto' } }, total > 0 ? `${total} 封` : ''),
                  h('button', { className: 'dsh-mail-btn small', disabled: loadingList, onClick: () => loadMessages(accountId, folder, 0) }, '刷新'),
                ),
                loadingList && messages.length === 0
                  ? h('div', { className: 'dsh-mail-spin' }, '正在收取邮件…')
                  : messages.length === 0
                    ? h('div', { className: 'dsh-mail-spin' }, '这个文件夹暂时没有邮件')
                    : h('div', { className: 'dsh-mail-list' },
                        messages.map((item) => h('div', {
                          key: item.uid,
                          className: `dsh-mail-item ${selected === item.uid ? 'active' : ''}`,
                          onClick: () => openMessage(item),
                        },
                          h('div', { className: 'dsh-mail-item-subject' }, !item.seen ? h('span', { className: 'dsh-mail-unread' }) : null, item.subject),
                          h('div', { className: 'dsh-mail-item-sub' },
                            h('span', null, displayAddress(item.from)),
                            h('span', null, formatDate(item.date)),
                          ),
                        )),
                        hasMore
                          ? h('div', { className: 'dsh-mail-loadmore' },
                              h('button', { className: 'dsh-mail-btn', disabled: loadingList, onClick: () => loadMessages(accountId, folder, messages.length) }, loadingList ? '加载中…' : '加载更早的邮件'),
                            )
                          : null,
                      ),
              ),
              h('div', { className: 'dsh-mail-reader' },
                h(Reader, { message, loading: loadingMessage }),
                message
                  ? h('div', { className: 'dsh-mail-tabs', style: { borderTop: '1px solid rgba(127,127,127,.15)', borderBottom: 0 } },
                      h('button', { className: 'dsh-mail-btn small', onClick: () => setComposing({ mode: 'reply', reply }) }, '回复'),
                    )
                  : null,
              ),
            ),
        showAccounts
          ? h(AccountsModal, {
              accounts,
              oauth,
              onOauthChanged: (clients) => setOauth(clients),
              onClose: () => setShowAccounts(false),
              onChanged: () => { loadState(); if (accountId) loadFolders(accountId) },
              onError: setError,
            })
          : null,
        composing
          ? h(ComposeModal, {
              accounts,
              accountId,
              replyTo: composing.mode === 'reply' ? composing.reply : null,
              onClose: () => setComposing(null),
              onSent: () => setNotice('邮件已发送（服务器已确认）。'),
              onError: setError,
            })
          : null,
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist', id: 'mail', order: 10, label: '邮件',
        }, MailIcon))
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main', key: 'mail',
        }, MailPanel))
      },
    }
  },
})
